import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { readEditorText, readSelectionOffsets } from '@/components/studio/editorDom'
import {
  inlineTargetAt,
  paragraphRangeAt,
  type InlineTargetKind,
  type InlineTextRange,
} from '@/services/diff/inlineRange'

export type InlineReviewRange = InlineTextRange

export interface InlineReviewContext {
  chapterTitle: string
  chapterNumber: number
  before: string
  after: string
}

export interface InlineReviewPayload {
  instruction: string
  original: string
  range: InlineReviewRange
  targetKind: InlineTargetKind
  context: InlineReviewContext
}

/**
 * Owns the Ctrl+I inline widget: rewrites the selected passage or generates at
 * the cursor, streaming the result into inline diff review.
 */
export { paragraphRangeAt }

export function useInlineReview(options: {
  root: ReturnType<typeof ref<HTMLElement | null>>
  busy: () => boolean
  onSubmit: (payload: InlineReviewPayload) => void
  onAbort?: () => void
  chapterNumber: () => number
  chapterTitle?: () => string
}) {
  const open = ref(false)
  const targetKind = ref<InlineTargetKind>('paragraph')
  const instruction = ref('')
  const range = ref<InlineReviewRange>({ start: 0, end: 0 })
  const generating = ref(false)
  const streamingPreview = ref('')
  const streamingReasoning = ref('')
  const error = ref('')
  const anchor = ref<{ top: number; bottom: number; left: number; right: number } | null>(null)
  const input = ref<HTMLTextAreaElement | null>(null)

  const target = computed(() => range.value)

  function readTarget(): { kind: InlineTargetKind; start: number; end: number } | null {
    const node = options.root.value
    if (!node) return null
    const text = readEditorText(node)
    const selection = readSelectionOffsets(node)
    if (!selection) {
      return inlineTargetAt(text, text.length, text.length)
    }
    return inlineTargetAt(text, selection.start, selection.end)
  }

  function anchorRect(): typeof anchor.value {
    const node = options.root.value
    const selection = window.getSelection()
    let box: { top: number; bottom: number; left: number; right: number } | null = null
    if (selection?.rangeCount) {
      const live = selection.getRangeAt(0)
      if (!node || node.contains(live.startContainer)) {
        const rect = live.getBoundingClientRect()
        if (rect.width || rect.height) {
          box = { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }
        } else {
          // A collapsed range has no paint box in Chromium. Measure a throwaway
          // marker at the caret, then restore the selection untouched.
          const marker = document.createElement('span')
          marker.textContent = '\u200b'
          const probe = live.cloneRange()
          probe.insertNode(marker)
          const measured = marker.getBoundingClientRect()
          if (measured.width || measured.height) {
            box = { top: measured.top, bottom: measured.bottom, left: measured.left, right: measured.right }
          }
          marker.remove()
          if (selection?.rangeCount) {
            selection.removeAllRanges()
            selection.addRange(live)
          }
        }
      }
    }
    if (!box) {
      const fallback = node?.getBoundingClientRect() ?? null
      if (fallback) box = { top: fallback.top + 24, bottom: fallback.top + 48, left: fallback.left + 32, right: fallback.left + 200 }
    }
    return box
  }

  function buildContext(text: string, area: InlineReviewRange): InlineReviewContext {
    return {
      chapterTitle: options.chapterTitle?.() ?? '',
      chapterNumber: options.chapterNumber(),
      before: text.slice(Math.max(0, area.start - 600), area.start),
      after: text.slice(area.end, area.end + 600),
    }
  }

  function openBox() {
    if (options.busy() || generating.value) return
    const next = readTarget()
    anchor.value = anchorRect()
    targetKind.value = next?.kind ?? 'cursor'
    range.value = next ? { start: next.start, end: next.end } : { start: 0, end: 0 }
    streamingPreview.value = ''
    error.value = ''
    open.value = true
    void nextTick(() => input.value?.focus())
  }

  function close() {
    if (generating.value) options.onAbort?.()
    open.value = false
    streamingPreview.value = ''
    streamingReasoning.value = ''
    error.value = ''
    generating.value = false
  }

  function appendStreamToken(token: string) {
    streamingPreview.value += token
  }

  function appendReasoningToken(token: string) {
    streamingReasoning.value += token
  }

  function resetStream() {
    streamingPreview.value = ''
    streamingReasoning.value = ''
  }

  function fail(message: string) {
    generating.value = false
    streamingPreview.value = ''
    streamingReasoning.value = ''
    error.value = message || 'Inline rewrite failed'
    open.value = true
    void nextTick(() => input.value?.focus())
  }

  function finish() {
    generating.value = false
    streamingPreview.value = ''
    streamingReasoning.value = ''
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (generating.value) options.onAbort?.()
      else close()
      return
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    }
  }

  function submit() {
    const directive = instruction.value.trim()
    if (!directive || generating.value) return
    const node = options.root.value
    if (!node) return
    const text = readEditorText(node)
    const area = range.value
    error.value = ''
    streamingPreview.value = ''
    generating.value = true
    open.value = false
    instruction.value = ''
    options.onSubmit({
      instruction: directive,
      original: text.slice(area.start, area.end),
      range: { ...area },
      targetKind: targetKind.value,
      context: buildContext(text, area),
    })
  }

  onBeforeUnmount(() => close())

  return {
    open,
    targetKind,
    instruction,
    range,
    target,
    generating,
    streamingPreview,
    streamingReasoning,
    error,
    anchor,
    input,
    openBox,
    close,
    appendStreamToken,
    appendReasoningToken,
    resetStream,
    fail,
    finish,
    submit,
    onKeydown,
    paragraphRangeAt,
  }
}
