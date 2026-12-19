<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import {
  buildMarkDictionary,
  splicePlainText,
  type MarkDictionary,
} from '@/app'
import {
  editorBlockAtOffset,
  readEditorText,
  readSelectionOffsets,
  renderEditorContent,
  renderInlineDiff,
  restoreSelectionOffsets,
  type EditorSelection,
} from './editorDom'
import ElementMarkPopover from './ElementMarkPopover.vue'
import ElementCompletion from './ElementCompletion.vue'
import InlineCopilotBox from './InlineCopilotBox.vue'
import { useElementMarkHover } from '@/composables/useElementMarkHover'
import {
  useInlineReview,
  type InlineReviewPayload,
} from '@/composables/useInlineReview'
import {
  applyCompletion,
  resolveCompletion,
  type CompletionContext,
  type CompletionItem,
  type CompletionTrigger,
} from '@/app'
import type { StoryElement } from '@/types/element'
import type { ReviewSession } from '@/stores/chapterReview'
import { useUiStore } from '@/stores/ui'
import { buildInlineDiffLayout } from '@/app'
import { translatePhrase } from '@/i18n'

const props = defineProps<{
  modelValue: string
  elements?: StoryElement[]
  chapterIndex: number
  chapterTitle?: string
  documentKind?: 'chapter' | 'story-bible'
  placeholder?: string
  /** Live review for the current document, rendered inline in the prose. */
  inlineReview?: ReviewSession | null
  /** Temporarily disables editing (for example while streaming a continuation). */
  disabled?: boolean
  /** Live continuation prose appended visually after the last paragraph. */
  streamText?: string
  /** Live model reasoning shown as a muted italic line at the tail. */
  streamReasoning?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'update:selection': [start: number, end: number]
  openElement: [elementId: string]
  'inline-decide': [hunkId: string, decision: 'accepted' | 'rejected']
  'inline-decide-all': [decision: 'accepted' | 'rejected']
  'inline-dismiss': []
  'inline-open': []
  'inline-request': [payload: InlineReviewPayload]
  'inline-abort': []
}>()

const tr = translatePhrase
const root = ref<HTMLElement | null>(null)
const dictionary = ref<MarkDictionary>(buildMarkDictionary(props.elements))
const composing = ref(false)
const completionItems = ref<CompletionItem[]>([])
const completionContext = ref<CompletionContext | null>(null)
const completionIndex = ref(0)
const completionAnchor = ref<{ top: number; bottom: number; left: number; right: number } | null>(null)
const completionContainer = ref<{ top: number; bottom: number; left: number; right: number } | null>(null)
let lastValue = props.modelValue
let renderQueued = false
let lastSelection: EditorSelection | null = null
const undoStack: Array<{ text: string; selection: EditorSelection | null }> = []
const redoStack: Array<{ text: string; selection: EditorSelection | null }> = []
const HISTORY_LIMIT = 100

const inline = useInlineReview({
  root,
  busy: () => composing.value,
  chapterNumber: () => (props.documentKind === 'story-bible' ? 0 : props.chapterIndex + 1),
  chapterTitle: () => props.chapterTitle ?? '',
  onSubmit: payload => emit('inline-request', payload),
  onAbort: () => emit('inline-abort'),
})

const ui = useUiStore()

// The Ctrl+I input lives inside the prose flow: it is an island in the
// imperatively painted paragraph list, so the surrounding text wraps around it.
const inlineHost = ref<HTMLElement | null>(null)
const streamHost = ref<HTMLElement | null>(null)

const isStreamingTail = computed(() =>
  Boolean(props.disabled || props.streamText || props.streamReasoning),
)

const reasoningTail = computed(() => {
  const raw = (props.streamReasoning ?? '').replace(/\s+/g, ' ').trim()
  if (!raw) return ''
  return raw.length > 120 ? `…${raw.slice(-120)}` : raw
})

function placeStreamHost() {
  const node = root.value
  const host = streamHost.value
  if (!node || !host) return
  if (!isStreamingTail.value || props.inlineReview) {
    host.remove()
    return
  }
  node.appendChild(host)
}

function scrollToTail() {
  const node = root.value
  if (!node || !isStreamingTail.value) return
  void nextTick(() => {
    node.scrollTop = node.scrollHeight
  })
}

function placeInlineHost() {
  const node = root.value
  const host = inlineHost.value
  if (!node || !host) return
  if (!inlineOpen.value || props.inlineReview) {
    host.remove()
    return
  }
  const block = editorBlockAtOffset(node, inline.range.value.start)
  if (block) node.insertBefore(host, block)
  else node.append(host)
}

/** Paints plain prose and keeps the in-flow Ctrl+I host attached after the wipe. */
function paintPlain(node: HTMLElement, text: string) {
  renderEditorContent(node, text, dictionary.value)
  placeInlineHost()
  placeStreamHost()
}

const inlineBoxRef = ref<InstanceType<typeof InlineCopilotBox> | null>(null)
watch(
  () => inlineBoxRef.value?.inputRef ?? null,
  el => {
    inline.input.value = el
  },
  { immediate: true },
)

const dictionaryKey = computed(() => (props.elements ?? [])
  .map(element => `${element.id}\u0000${element.name}\u0000${(element.aliases ?? []).join('\u0001')}`)
  .join('\u0002'))

const reviewLayout = computed(() => {
  const review = props.inlineReview
  if (!review) return null
  return buildInlineDiffLayout({ base: review.base, start: review.start, end: review.end, review })
})
const pendingIds = computed(() => reviewLayout.value?.pendingIds ?? [])
const activeHunkId = ref<string | null>(null)
const activeIndex = computed(() => Math.max(0, pendingIds.value.indexOf(activeHunkId.value ?? '')))
const positionLabel = computed(() => tr('Change {n} of {m}')
  .replace('{n}', String(activeIndex.value + 1))
  .replace('{m}', String(pendingIds.value.length)))
const toolbarPos = ref<{ left: number; top: number } | null>(null)
const toolbar = ref<HTMLElement | null>(null)
let remeasureQueued = false

watch(pendingIds, ids => {
  if (!ids.length) {
    activeHunkId.value = null
    toolbarPos.value = null
    return
  }
  if (!activeHunkId.value || !ids.includes(activeHunkId.value)) activeHunkId.value = ids[0]
}, { immediate: true })

function updateToolbarPosition(remeasure = false) {
  const node = root.value
  const review = props.inlineReview
  const hunkId = activeHunkId.value
  if (!node || !review || !hunkId) {
    toolbarPos.value = null
    return
  }
  const run = node.querySelector<HTMLElement>(`[data-inline-diff-run="${hunkId}"]`)
  const block = run?.closest<HTMLElement>('.editor-paragraph') ?? null
  const surface = node.getBoundingClientRect()
  if (!run || !block) {
    toolbarPos.value = null
    return
  }
  const rect = block.getBoundingClientRect()
  if (rect.bottom < surface.top + 4 || rect.top > surface.bottom - 4) {
    toolbarPos.value = null
    return
  }
  const runRect = run.getBoundingClientRect()
  const wrapper = node.parentElement?.getBoundingClientRect() ?? surface
  const measured = toolbar.value?.offsetWidth ?? 0
  if (!remeasure && !measured && !remeasureQueued) {
    remeasureQueued = true
    void nextTick(() => {
      remeasureQueued = false
      updateToolbarPosition(true)
    })
  }
  const width = measured || 340
  const top = rect.top - wrapper.top - 22
  const center = runRect.left - wrapper.left + runRect.width / 2 - width / 2
  toolbarPos.value = {
    left: width + 16 > wrapper.width
      ? Math.max(8, (wrapper.width - width) / 2)
      : Math.max(8, Math.min(center, wrapper.width - width - 8)),
    top: top >= 8 ? top : Math.max(8, rect.bottom - wrapper.top + 4),
  }
}

function scrollHunkIntoView(hunkId: string | null) {
  const node = root.value
  if (!node || !hunkId) return
  const block = node.querySelector<HTMLElement>(`[data-inline-diff-run="${hunkId}"]`)?.closest<HTMLElement>('.editor-paragraph')
  if (!block) return
  const placement = reviewLayout.value?.placements[hunkId]
  const paragraphs = [...node.querySelectorAll<HTMLElement>('.editor-paragraph')]
  const first = placement ? paragraphs[placement.contextStart] ?? block : block
  const last = placement ? paragraphs[placement.contextEnd] ?? block : block
  const surface = node.getBoundingClientRect()
  const top = first.getBoundingClientRect().top
  const bottom = last.getBoundingClientRect().bottom
  if (top < surface.top + 8) {
    node.scrollTop += top - surface.top - 8
  } else if (bottom > surface.bottom - 8) {
    node.scrollTop += bottom - surface.bottom + 8
  }
}

function decideHunk(hunkId: string, decision: 'accepted' | 'rejected') {
  const ids = pendingIds.value
  const index = ids.indexOf(hunkId)
  const remaining = ids.filter(id => id !== hunkId)
  const next = remaining.find(id => ids.indexOf(id) > index) ?? remaining[0] ?? null
  activeHunkId.value = next
  emit('inline-decide', hunkId, decision)
  void nextTick(() => scrollHunkIntoView(next))
}

function decideEveryHunk(decision: 'accepted' | 'rejected') {
  emit('inline-decide-all', decision)
}

function rejectEveryHunk() {
  emit('inline-decide-all', 'rejected')
}

function stepHunk(delta: number) {
  const ids = pendingIds.value
  if (!ids.length) return
  const index = Math.max(0, ids.indexOf(activeHunkId.value ?? ''))
  activeHunkId.value = ids[(index + delta + ids.length) % ids.length]
  void nextTick(() => {
    scrollHunkIntoView(activeHunkId.value)
    updateToolbarPosition()
  })
}

const hover = useElementMarkHover(computed(() => props.elements))
const activeMark = hover.active

const inlineOpen = inline.open
const instruction = inline.instruction
const generating = inline.generating
const inlineError = inline.error

const waitingBox = computed(() => {
  if (!generating.value) return null
  const anchor = inline.anchor.value
  const container = root.value?.parentElement?.getBoundingClientRect() ?? null
  const left = Math.max(8, Math.min(anchor?.left ?? 24, window.innerWidth - 260))
  const containerBottom = container ? container.bottom - 12 : window.innerHeight - 12
  const top = Math.max(8, Math.min((anchor?.bottom ?? 80) + 6, containerBottom - 40))
  return { left, top }
})

watch(inlineOpen, () => placeInlineHost())

function abortWaiting() {
  emit('inline-abort')
  inline.finish()
}

function emitSelection() {
  const node = root.value
  if (!node) return
  const selection = readSelectionOffsets(node) ?? { start: 0, end: 0 }
  lastSelection = selection
  emit('update:selection', selection.start, selection.end)
}

function recordHistory(text: string, selection: EditorSelection | null) {
  const previous = undoStack[undoStack.length - 1]
  if (previous && previous.text === text) return
  undoStack.push({ text, selection })
  if (undoStack.length > HISTORY_LIMIT) undoStack.shift()
  redoStack.length = 0
}

function applyHistory(snapshot: { text: string; selection: EditorSelection | null }) {
  const node = root.value
  if (!node) return
  closeCompletion()
  emit('update:modelValue', snapshot.text)
  lastValue = snapshot.text
  paintPlain(node, snapshot.text)
  if (snapshot.selection) restoreSelectionOffsets(node, snapshot.selection)
  emitSelection()
}

function undo() {
  const snapshot = undoStack.pop()
  if (!snapshot) return
  if (root.value) {
    redoStack.push({ text: props.modelValue, selection: readSelectionOffsets(root.value) })
  }
  applyHistory(snapshot)
}

function redo() {
  const snapshot = redoStack.pop()
  if (!snapshot) return
  if (root.value) {
    undoStack.push({ text: props.modelValue, selection: readSelectionOffsets(root.value) })
  }
  applyHistory(snapshot)
}

function closeCompletion() {
  completionItems.value = []
  completionContext.value = null
  completionIndex.value = 0
  completionAnchor.value = null
}

function selectionAnchorRect(): { top: number; bottom: number; left: number; right: number } | null {
  const selection = window.getSelection()
  if (!selection || !selection.rangeCount) return null
  const range = selection.getRangeAt(0).cloneRange()
  let rect = range.getBoundingClientRect()
  if (!rect || (!rect.width && !rect.height)) {
    const rects = range.getClientRects()
    rect = rects[rects.length - 1] ?? rect
  }
  if (!rect) return null
  return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }
}

/**
 * Recomputes the popup from the live caret. Composing input bails out before
 * reading the DOM, so an IME candidate window never rebuilds the list.
 */
function refreshCompletion(trigger: CompletionTrigger = 'auto') {
  const node = root.value
  if (!node || composing.value) return
  const selection = readSelectionOffsets(node)
  if (!selection || selection.start !== selection.end) {
    closeCompletion()
    return
  }
  const result = resolveCompletion({
    text: readEditorText(node),
    caret: selection.end,
    trigger,
    composing: composing.value,
    elementList: props.elements,
    dictionary: dictionary.value,
    chapterIndex: props.chapterIndex,
  })
  if (!result.context || !result.items.length) {
    closeCompletion()
    return
  }
  const anchor = selectionAnchorRect()
  if (!anchor) {
    closeCompletion()
    return
  }
  const keepIndex = completionItems.value.length > 0
    && completionContext.value?.start === result.context.start
    && completionContext.value?.end === result.context.end
  completionContext.value = result.context
  completionItems.value = result.items
  if (!keepIndex) completionIndex.value = 0
  completionAnchor.value = anchor
  completionContainer.value = node.parentElement?.getBoundingClientRect() ?? node.getBoundingClientRect()
}

function acceptCompletion(item: CompletionItem) {
  const node = root.value
  const context = completionContext.value
  if (!node || !context) return
  const current = readEditorText(node)
  recordHistory(current, readSelectionOffsets(node))
  const next = applyCompletion(current, context, item)
  closeCompletion()
  emit('update:modelValue', next.text)
  lastValue = next.text
  paintPlain(node, next.text)
  restoreSelectionOffsets(node, { start: next.caret, end: next.caret })
  node.focus()
  emitSelection()
}

function pickCompletion(item: CompletionItem) {
  acceptCompletion(item)
}

function moveCompletion(delta: number) {
  if (!completionItems.value.length) return
  const last = completionItems.value.length - 1
  completionIndex.value = Math.max(0, Math.min(last, completionIndex.value + delta))
}

function onCompletionKeydown(event: KeyboardEvent): boolean {
  if (!completionItems.value.length) return false
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    moveCompletion(event.key === 'ArrowDown' ? 1 : -1)
    return true
  }
  if (event.key === 'Enter' || event.key === 'Tab') {
    event.preventDefault()
    acceptCompletion(completionItems.value[completionIndex.value])
    return true
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    closeCompletion()
    return true
  }
  return false
}

function paint(preserveSelection = true) {
  const node = root.value
  if (!node || composing.value) return
  const selection = preserveSelection ? readSelectionOffsets(node) : null
  if (reviewLayout.value && props.inlineReview) {
    renderInlineDiff(node, reviewLayout.value, dictionary.value)
    lastValue = props.modelValue
    toolbarPos.value = null
    placeInlineHost()
    void nextTick(updateToolbarPosition)
    return
  }
  paintPlain(node, props.modelValue)
  lastValue = props.modelValue
  if (selection) restoreSelectionOffsets(node, selection)
  emitSelection()
}

function paintFromDom() {
  const node = root.value
  if (!node || composing.value) return
  if (inlineOpen.value) return
  const text = readEditorText(node)
  const selection = readSelectionOffsets(node)
  if (text !== lastValue) recordHistory(lastValue, lastSelection)
  emit('update:modelValue', text)
  lastValue = text
  paintPlain(node, text)
  if (selection) restoreSelectionOffsets(node, selection)
  emitSelection()
}

function schedulePaint() {
  if (renderQueued) return
  closeCompletion()
  renderQueued = true
  void nextTick(() => {
    renderQueued = false
    paint()
  })
}

function onInput(event: Event) {
  const node = root.value
  if (!node) return
  const inputEvent = event as InputEvent
  if (composing.value || inputEvent.isComposing) {
    closeCompletion()
    emit('update:modelValue', readEditorText(node))
    emitSelection()
    return
  }
  paintFromDom()
  refreshCompletion()
}

function onCompositionStart() {
  composing.value = true
  closeCompletion()
}

function onCompositionEnd() {
  composing.value = false
  void nextTick(() => {
    paintFromDom()
    refreshCompletion()
  })
}

function insertPlainText(text: string) {
  const node = root.value
  if (!node) return
  closeCompletion()
  const current = readEditorText(node)
  const selection = readSelectionOffsets(node) ?? { start: current.length, end: current.length }
  recordHistory(current, selection)
  const next = splicePlainText(current, selection.start, selection.end, text)
  emit('update:modelValue', next.text)
  lastValue = next.text
  paintPlain(node, next.text)
  restoreSelectionOffsets(node, { start: next.caret, end: next.caret })
  emitSelection()
}

function onPaste(event: ClipboardEvent) {
  event.preventDefault()
  if (composing.value) return
  const text = event.clipboardData?.getData('text/plain') ?? ''
  if (text) insertPlainText(text)
}

function onBeforeInput(event: InputEvent) {
  if (composing.value) return
  if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak') {
    event.preventDefault()
    insertPlainText('\n')
    return
  }
  if (event.inputType === 'insertFromPaste' || event.inputType === 'insertFromDrop') {
    event.preventDefault()
  }
}

function openInline() {
  if (props.disabled) return
  closeCompletion()
  inline.openBox()
  emit('inline-open')
}

function onKeydown(event: KeyboardEvent) {
  if (props.disabled) return
  if (event.isComposing || composing.value) return
  if (props.inlineReview) {
    if (event.key === 'Escape') emit('inline-dismiss')
    return
  }
  const modifier = event.metaKey || event.ctrlKey
  if (modifier && !event.shiftKey && (event.key === 'i' || event.key === 'I')) {
    event.preventDefault()
    openInline()
    return
  }
  if (inlineOpen.value) return
  if (modifier && event.key === ' ') {
    event.preventDefault()
    refreshCompletion('manual')
    return
  }
  if (onCompletionKeydown(event)) return
  if (modifier && (event.key === 'z' || event.key === 'Z')) {
    event.preventDefault()
    if (event.shiftKey) redo()
    else undo()
    return
  }
  if (modifier && (event.key === 'y' || event.key === 'Y')) {
    event.preventDefault()
    redo()
    return
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    insertPlainText('\n')
  }
}

function dismissInline() {
  inline.close()
  emit('inline-dismiss')
}

function closePopoverOnScroll() {
  hover.close()
  closeCompletion()
}

function onWindowResize() {
  closePopoverOnScroll()
  updateToolbarPosition()
}

function onDocumentSelectionChange() {
  const node = root.value
  const context = completionContext.value
  if (!node || !context) return
  const selection = window.getSelection()
  if (!selection || !selection.rangeCount || !node.contains(selection.anchorNode)) {
    closeCompletion()
    return
  }
  const offsets = readSelectionOffsets(node)
  if (!offsets || offsets.start !== offsets.end || offsets.start !== context.end) closeCompletion()
}

function clearSelection() {
  const selection = window.getSelection()
  selection?.removeAllRanges()
}

const inlineReasoningTail = computed(() => {
  const raw = inline.streamingReasoning.value.replace(/\s+/g, ' ').trim()
  if (!raw) return ''
  return raw.length > 90 ? `…${raw.slice(-90)}` : raw
})

const inlinePreviewTail = computed(() => {
  const raw = inline.streamingPreview.value.trim()
  if (!raw) return ''
  return raw.length > 180 ? `…${raw.slice(-180)}` : raw
})

defineExpose({
  insertPlainText,
  openInline,
  appendInlineToken: (token: string) => inline.appendStreamToken(token),
  appendInlineReasoning: (token: string) => inline.appendReasoningToken(token),
  resetInlineStream: () => inline.resetStream(),
  finishInline: () => inline.finish(),
  failInline: (message: string) => inline.fail(message),
})

watch(
  () => props.modelValue,
  value => {
    if (value === lastValue) return
    lastValue = value
    if (composing.value) return
    schedulePaint()
  },
)

watch(() => props.chapterIndex, () => {
  if (composing.value) return
  void nextTick(() => {
    clearSelection()
    paint(false)
  })
})

watch(dictionaryKey, () => {
  dictionary.value = buildMarkDictionary(props.elements)
  if (composing.value) return
  schedulePaint()
})

onMounted(() => {
  paint(false)
  const host = document.createElement('div')
  host.className = 'inline-copilot-host'
  host.dataset.inlineHost = 'true'
  host.contentEditable = 'false'
  inlineHost.value = host
  const tailHost = document.createElement('div')
  tailHost.className = 'continue-stream-host select-none'
  tailHost.dataset.streamHost = 'true'
  tailHost.contentEditable = 'false'
  streamHost.value = tailHost
  placeStreamHost()
  scrollToTail()
  const node = root.value
  if (!node) return
  node.addEventListener('click', hover.handleClick)
  node.addEventListener('scroll', closePopoverOnScroll, true)
  node.addEventListener('blur', closeCompletion, true)
  window.addEventListener('resize', onWindowResize)
  document.addEventListener('selectionchange', onDocumentSelectionChange)
})

onBeforeUnmount(() => {
  inlineHost.value?.remove()
  inlineHost.value = null
  streamHost.value?.remove()
  streamHost.value = null
  const node = root.value
  if (node) {
    node.removeEventListener('click', hover.handleClick)
    node.removeEventListener('scroll', closePopoverOnScroll, true)
    node.removeEventListener('blur', closeCompletion, true)
  }
  window.removeEventListener('resize', onWindowResize)
  document.removeEventListener('selectionchange', onDocumentSelectionChange)
})

const containerRect = computed(() => {
  const element = root.value
  return element ? element.parentElement?.getBoundingClientRect() ?? null : null
})

watch(() => props.inlineReview, review => {
  if (review) inline.close()
  void nextTick(() => {
    paint(false)
    updateToolbarPosition()
    void nextTick(() => {
      if (review) root.value?.parentElement?.querySelector<HTMLElement>('[data-diff-accept]')?.focus()
    })
  })
})

function onScroll() {
  closePopoverOnScroll()
  updateToolbarPosition()
}

watch([activeHunkId, reviewLayout], () => {
  void nextTick(updateToolbarPosition)
})

watch(
  [isStreamingTail, () => props.streamText, () => props.streamReasoning, () => props.inlineReview],
  () => {
    placeStreamHost()
    if (isStreamingTail.value) scrollToTail()
  },
)
</script>

<template>
  <div
    class="relative flex min-h-0 flex-1 flex-col"
    :class="{ 'editor-indent': ui.autoParagraphIndent && documentKind !== 'story-bible' }"
  >
    <div
      ref="root"
      class="editor-surface min-h-0 w-full flex-1 overflow-y-auto bg-surface-1 px-4 py-4 text-base leading-[1.75] text-text-primary outline-none sm:px-8 sm:py-6"
      :class="{ 'cursor-default': disabled || Boolean(waitingBox && !inlineOpen) }"
      :contenteditable="inlineReview || disabled || (waitingBox && !inlineOpen) ? 'false' : 'true'"
      role="textbox"
      aria-multiline="true"
      data-mark-container
      :aria-label="placeholder"
      spellcheck="false"
      @input="onInput"
      @compositionstart="onCompositionStart"
      @compositionend="onCompositionEnd"
      @paste="onPaste"
      @beforeinput="onBeforeInput"
      @keydown="onKeydown"
      @keyup="emitSelection"
      @mouseup="emitSelection"
      @select="emitSelection"
      @scroll.passive="onScroll"
      @drop.prevent
    />

    <span
      v-if="!modelValue.length && !inlineOpen"
      class="editor-placeholder pointer-events-none absolute left-4 top-4 text-base leading-[1.75] text-text-muted sm:left-8 sm:top-6"
    >{{ placeholder }}</span>

    <Teleport to="body">
      <div
        v-if="waitingBox && !inlineOpen"
        class="fixed z-[200] w-[min(360px,calc(100vw-2rem))] space-y-1.5 rounded-xl border border-line bg-surface-1/95 px-3 py-2.5 shadow-ios-lg backdrop-blur-sm"
        :style="{ left: waitingBox.left + 'px', top: waitingBox.top + 'px' }"
        data-inline-waiting
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex min-w-0 items-center gap-2">
            <span class="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
            <span class="truncate text-meta font-medium text-text-secondary">
              {{ tr('Generating rewrite') }}{{ inline.streamingPreview.value.length ? ` · ${inline.streamingPreview.value.length}` : '' }}
            </span>
          </div>
          <button
            type="button"
            class="app-icon-button h-5 w-5 shrink-0"
            :aria-label="tr('Stop')"
            @click="abortWaiting"
          >
            <X :size="12" />
          </button>
        </div>
        <p v-if="inlinePreviewTail" class="max-h-24 overflow-y-auto whitespace-pre-wrap text-caption leading-relaxed text-text-primary">
          <span>{{ inlinePreviewTail }}</span><span class="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[0.15em] animate-pulse rounded-full bg-accent align-baseline" />
        </p>
        <p
          v-if="inlineReasoningTail || !inlinePreviewTail"
          class="truncate text-meta italic text-text-muted"
          data-inline-reasoning
        >
          {{ inlineReasoningTail || tr('Thinking…') }}
        </p>
      </div>
    </Teleport>

    <Teleport v-if="streamHost && isStreamingTail && !inlineReview" :to="streamHost">
      <div class="mt-2 space-y-1.5" contenteditable="false" data-continue-tail>
        <p v-if="streamText" class="whitespace-pre-wrap text-base leading-[1.75] text-text-primary">
          <span>{{ streamText }}</span><span class="ml-0.5 inline-block h-[1.1em] w-[2px] translate-y-[0.18em] animate-pulse rounded-full bg-accent align-baseline" />
        </p>
        <p
          v-if="reasoningTail || !streamText"
          class="flex items-center gap-1.5 truncate text-meta italic text-text-muted"
          data-continue-reasoning
        >
          <span class="h-2.5 w-2.5 shrink-0 animate-spin rounded-full border-[1.5px] border-text-muted/30 border-t-text-muted" />
          <span class="truncate">{{ reasoningTail || tr('Thinking…') }}</span>
        </p>
      </div>
    </Teleport>

    <Teleport v-if="inlineHost" :to="inlineHost">
      <InlineCopilotBox
        v-if="inlineOpen"
        ref="inlineBoxRef"
        :target-kind="inline.targetKind.value"
        :instruction="instruction"
        :error="inlineError"
        @update:instruction="instruction = $event"
        @submit="inline.submit()"
        @keydown="inline.onKeydown($event)"
      />
    </Teleport>

    <ElementCompletion
      v-if="completionItems.length && completionContext"
      :items="completionItems"
      :active-index="completionIndex"
      :anchor-rect="completionAnchor"
      :container-rect="completionContainer"
      @pick="pickCompletion"
      @hover="completionIndex = $event"
    />

    <div
      v-if="inlineReview && pendingIds.length && toolbarPos"
      ref="toolbar"
      class="inline-diff-toolbar"
      :style="{ left: toolbarPos.left + 'px', top: toolbarPos.top + 'px' }"
      data-inline-diff-toolbar
      @mousedown.stop
    >
      <span class="text-meta text-text-muted" data-inline-diff-position>{{ positionLabel }}</span>
      <button type="button" class="inline-diff-action" data-diff-accept @click="decideHunk(activeHunkId!, 'accepted')">
        {{ tr('Accept') }}
      </button>
      <button type="button" class="inline-diff-action" data-diff-reject @click="decideHunk(activeHunkId!, 'rejected')">
        {{ tr('Reject') }}
      </button>
      <button type="button" class="inline-diff-action" data-diff-previous @click="stepHunk(-1)">
        {{ tr('Previous') }}
      </button>
      <button type="button" class="inline-diff-action" data-diff-next @click="stepHunk(1)">
        {{ tr('Next') }}
      </button>
      <button type="button" class="inline-diff-action" data-diff-accept-all @click="decideEveryHunk('accepted')">
        {{ tr('Accept all') }}
      </button>
      <button type="button" class="inline-diff-action" data-diff-reject-all @click="rejectEveryHunk">
        {{ tr('Reject all') }}
      </button>
      <button type="button" class="inline-diff-action" data-diff-close @click="dismissInline">
        {{ tr('Cancel') }}
      </button>
    </div>

    <ElementMarkPopover
      v-if="activeMark"
      :element="activeMark.element"
      :chapter-index="chapterIndex"
      :anchor-rect="activeMark.anchorRect"
      :container-rect="activeMark.containerRect ?? containerRect"
      :aliased-text="activeMark.aliasedText"
      @hover-change="active => active ? hover.popoverEnter() : hover.popoverLeave()"
      @close="hover.close()"
      @open-element="emit('openElement', $event)"
    />
  </div>
</template>
