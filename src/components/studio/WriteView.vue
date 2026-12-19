<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Eye,
  Focus,
  ListTree,
  MessageSquareText,
  PenLine,
  Play,
  Plus,
  RefreshCw,
  Save,
  Shapes as ShapesIcon,
  Sparkles,
  Wand2,
  X,
} from 'lucide-vue-next'
import BaseDropdown from '@/components/ui/BaseDropdown.vue'
import type { DropdownItem } from '@/components/ui/dropdown'
import EnhancedEditor from './EnhancedEditor.vue'
import StudioViewHeader from './StudioViewHeader.vue'
import ElementMarkPopover from './ElementMarkPopover.vue'
import ProofreadingReview from './ProofreadingReview.vue'
import ChapterAnnotationsPanel from './ChapterAnnotationsPanel.vue'
import StoryStructureView from './StoryStructureView.vue'
import ContextCapsules from './ContextCapsules.vue'
import ElementProposalList from './ElementProposalList.vue'
import {
  useStoryProject,
  useStudioActions,
  useWorkspaceUi,
  chapterTextStats,
  formatChapterTextStats,
  elementContextCapsules,
  detectMarkdown,
  markdownToHtml,
  buildMarkDictionary,
  markPreviewHtml,
  type SelectionAction,
  type ElementStateProposal,
} from '@/app'
import { useChapterEditor } from '@/composables/useChapterEditor'
import { useChapterInlineSession } from '@/composables/useChapterInlineSession'
import { useChapterReviewCommit } from '@/composables/useChapterReviewCommit'
import { useElementMarkHover } from '@/composables/useElementMarkHover'
import { useChapterReview } from '@/stores/chapterReview'
import { useConceptStore } from '@/stores/concepts'
import { useToast } from '@/composables/useToast'
import { formatChapterLabel, translatePhrase } from '@/i18n'
import type { StudioView } from './StudioViewHeader.vue'

const props = defineProps<{ chapterId: string | null }>()
const emit = defineEmits<{
  openElement: [elementId: string]
  switchView: [view: StudioView]
}>()

const tr = translatePhrase
const projectStore = useStoryProject()
const actions = useStudioActions()
const ui = useWorkspaceUi()
const reviewStore = useChapterReview()
const conceptStore = useConceptStore()
const toast = useToast()

const project = computed(() => projectStore.activeProject)
const chapter = computed(() =>
  props.chapterId
    ? project.value?.chapters.find(item => item.id === props.chapterId) ?? null
    : null,
)

const editor = useChapterEditor(() => chapter.value)
const {
  title,
  content,
  saving,
  dirty,
  scanningConcepts,
  hasSelection,
  working,
  humanizing,
  streaming,
  continueText,
  continueReasoning,
  recapText,
  askOpen,
  askDraft,
  reviewOpen,
  flushSave,
  scanConcepts,
  syncSelectionFromOffsets,
  proposeReview,
  runSelection,
  runContinue,
  stopContinue,
  runHumanizeSelection,
  polishAll,
  applyIssueFix,
  ignoreIssue,
} = editor

const inlineReview = computed(() =>
  chapter.value ? reviewStore.reviewFor(chapter.value.id) : null,
)
const committing = useChapterReviewCommit({
  chapterId: () => chapter.value?.id ?? null,
  content,
})
const editorComponent = ref<InstanceType<typeof EnhancedEditor> | null>(null)
const viewMode = ref<'write' | 'preview'>('write')
const contextOpen = ref(false)
const applyingConcepts = ref(false)
const creatingChapter = ref(false)

watch(inlineReview, review => {
  if (review) viewMode.value = 'write'
})

const inlineSession = useChapterInlineSession({
  chapter: () => chapter.value,
  title: () => title.value,
  content: () => content.value,
  proposeReview,
  editorRef: () => editorComponent.value,
  onError: message => toast.error(message),
})

function onInlineDecide(hunkId: string, decision: 'accepted' | 'rejected') {
  committing.decide(hunkId, decision)
}

function onInlineDecideAll(decision: 'accepted' | 'rejected') {
  committing.decideAll(decision)
}

async function createChapter() {
  if (creatingChapter.value || !project.value) return
  creatingChapter.value = true
  try {
    flushSave()
    const created = await actions.createBlankChapter()
    ui.workspaceChapterId = created.id
  } catch (error: any) {
    toast.error(error?.message || 'Failed to create chapter')
  } finally {
    creatingChapter.value = false
  }
}

async function acceptConcepts(selected: ElementStateProposal[]) {
  if (!project.value || !selected.length || applyingConcepts.value) return
  applyingConcepts.value = true
  try {
    await actions.applyElementProposals(selected)
    conceptStore.removeProposals(selected)
    toast.success(`Added ${selected.length} concepts`)
  } catch (error: any) {
    toast.error(error?.message || 'Failed to add concepts')
  } finally {
    applyingConcepts.value = false
  }
}

function dismissConcepts() {
  conceptStore.dismissAll()
}

const selectionActions: Array<{ key: SelectionAction; label: string }> = [
  { key: 'deepen', label: 'Deepen' },
  { key: 'trim', label: 'Trim' },
  { key: 'show', label: 'Show' },
  { key: 'dialogue', label: 'Dialogue' },
  { key: 'fix', label: 'Fix' },
]

const headerActions = computed<DropdownItem[]>(() => [
  { heading: 'Chapter' },
  { label: 'New chapter', icon: Plus, disabled: creatingChapter.value, action: () => void createChapter() },
  { label: 'Save', icon: Save, disabled: !dirty.value || saving.value, action: () => flushSave() },
  { divider: true },
  { heading: 'View' },
  { label: 'Write', icon: PenLine, checked: viewMode.value === 'write', action: () => { viewMode.value = 'write' } },
  { label: 'Preview', icon: Eye, checked: viewMode.value === 'preview', action: () => { viewMode.value = 'preview' } },
  { label: 'Focus mode', icon: Focus, checked: ui.focusMode, action: () => { ui.focusMode = !ui.focusMode } },
])

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (!(event.metaKey || event.ctrlKey)) return
  if (event.shiftKey && event.key.toLowerCase() === 'p') {
    event.preventDefault()
    viewMode.value = viewMode.value === 'preview' ? 'write' : 'preview'
    return
  }
  if (event.shiftKey || event.altKey) return
  const key = event.key.toLowerCase()
  if (key === 's') {
    event.preventDefault()
    flushSave()
    return
  }
  if (key === 'i') {
    const target = event.target as HTMLElement | null
    if (target?.closest('input, textarea, [contenteditable="true"]')) return
    if (inlineReview.value || !editorComponent.value) return
    event.preventDefault()
    editorComponent.value.openInline()
  }
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))

const elements = computed(() => project.value?.elements)
const dictionary = computed(() => buildMarkDictionary(elements.value))
const previewRef = ref<HTMLElement | null>(null)
const previewHover = useElementMarkHover(elements)

const previewContainerRect = computed(() =>
  previewRef.value ? previewRef.value.getBoundingClientRect() : null,
)

const previewHtml = computed(() => {
  if (!content.value) return ''
  if (detectMarkdown(content.value)) return markPreviewHtml(markdownToHtml(content.value), dictionary.value)
  return markPreviewHtml(plainParagraphHtml(content.value), dictionary.value)
})

function plainParagraphHtml(text: string): string {
  return text.split('\n').map(line => {
    const escaped = line
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
    return `<p>${escaped || '<br>'}</p>`
  }).join('')
}

const issues = computed(() => chapter.value?.proofreadingIssues ?? [])
const annotations = computed(() => chapter.value?.annotations ?? [])
const annotationsOpen = ref(false)
const structureOpen = ref(false)
const chapterSource = computed(() => chapter.value?.source?.trim() ?? '')

watch(() => chapter.value?.id, () => {
  annotationsOpen.value = false
  structureOpen.value = false
})

async function removeAnnotation(id: string) {
  const currentProject = project.value
  const currentChapter = chapter.value
  if (!currentProject || !currentChapter) return
  const nextChapters = currentProject.chapters.map(item =>
    item.id === currentChapter.id
      ? { ...item, annotations: (item.annotations ?? []).filter(note => note.id !== id) }
      : item,
  )
  await projectStore.updateProject(currentProject.id, { chapters: nextChapters })
}

async function clearAnnotations() {
  const currentProject = project.value
  const currentChapter = chapter.value
  if (!currentProject || !currentChapter) return
  const nextChapters = currentProject.chapters.map(item =>
    item.id === currentChapter.id
      ? { ...item, annotations: [] }
      : item,
  )
  await projectStore.updateProject(currentProject.id, { chapters: nextChapters })
  annotationsOpen.value = false
}

function jumpToExcerpt(excerpt: string) {
  const target = excerpt.trim()
  if (!target) return
  if (viewMode.value === 'write') {
    const surface = document.querySelector<HTMLElement>('.editor-surface')
    if (surface) {
      const walker = document.createTreeWalker(surface, NodeFilter.SHOW_TEXT)
      let node = walker.nextNode()
      while (node) {
        const text = node.textContent ?? ''
        const idx = text.indexOf(target)
        if (idx !== -1) {
          const range = document.createRange()
          range.setStart(node, idx)
          range.setEnd(node, idx + target.length)
          const sel = window.getSelection()
          sel?.removeAllRanges()
          sel?.addRange(range)
          const rect = range.getBoundingClientRect()
          const hostRect = surface.getBoundingClientRect()
          surface.scrollTop += rect.top - hostRect.top - hostRect.height * 0.35
          return
        }
        node = walker.nextNode()
      }
    }
  }
}
const statLine = computed(() => formatChapterTextStats(chapterTextStats(content.value), tr))
const saveStatusText = computed(() =>
  saving.value ? tr('Saving') : dirty.value ? tr('Unsaved') : tr('Saved'),
)
const contextCount = computed(() =>
  elementContextCapsules(project.value?.elements, chapter.value?.index ?? 0, 99).items.length,
)
const badgeCount = computed(() => contextCount.value + conceptStore.proposals.length)

const selectionMenu = computed<DropdownItem[]>(() => [
  ...selectionActions.map(item => ({
    label: item.label,
    disabled: working.value,
    action: () => void runSelection(item.key),
  })),
  { divider: true },
  { label: 'De-AI', icon: Wand2, disabled: humanizing.value, action: () => void runHumanizeSelection() },
  { label: 'Ask the editor', icon: Sparkles, disabled: working.value, action: () => { askOpen.value = !askOpen.value } },
])
</script>

<template>
  <div v-if="chapter" class="flex h-full min-h-0 flex-col">
    <StudioViewHeader
      view="write"
      :meta="saveStatusText"
      :menu-items="headerActions"
      @update:view="emit('switchView', $event)"
    >
      <template #title>
        <span class="inline-flex h-6 shrink-0 items-center rounded-full bg-surface-2 px-2 text-meta font-medium tabular-nums text-text-secondary">
          {{ formatChapterLabel(chapter.index) }}
        </span>
        <input
          v-model="title"
          class="w-full min-w-0 flex-1 bg-transparent text-title font-semibold text-text-primary outline-none placeholder:text-text-muted"
          :placeholder="tr('Chapter title')"
        >
      </template>
      <template #actions>
        <button
          v-if="chapterSource"
          type="button"
          class="capsule h-8 min-h-8 gap-1 px-2.5 text-meta sm:px-3"
          :class="structureOpen ? 'bg-accent-subtle text-accent' : 'bg-surface-2'"
          :aria-expanded="structureOpen"
          :title="tr('Chapter source')"
          @click="structureOpen = !structureOpen; if (structureOpen) annotationsOpen = false"
        >
          <ListTree :size="13" />
          <span class="hidden sm:inline">{{ tr('Chapter source') }}</span>
        </button>

        <button
          v-if="annotations.length"
          type="button"
          class="capsule h-8 min-h-8 gap-1 px-2.5 text-meta sm:px-3"
          :class="annotationsOpen ? 'bg-accent-subtle text-accent' : 'bg-surface-2'"
          :aria-expanded="annotationsOpen"
          :title="tr('Annotations')"
          @click="annotationsOpen = !annotationsOpen"
        >
          <MessageSquareText :size="13" />
          <span class="hidden sm:inline">{{ tr('Annotations') }}</span>
          <span>{{ annotations.length }}</span>
        </button>

        <button
          type="button"
          class="capsule h-8 min-h-8 gap-1 px-2.5 text-meta sm:px-3"
          :class="conceptStore.proposals.length ? 'bg-accent-subtle text-accent' : 'bg-surface-2'"
          :aria-expanded="contextOpen"
          :title="tr('Context')"
          @click="contextOpen = !contextOpen"
        >
          <ShapesIcon :size="13" />
          <span class="hidden sm:inline">{{ tr('Context') }}</span>
          <span v-if="badgeCount">{{ badgeCount }}</span>
        </button>

        <button
          type="button"
          class="hidden md:inline-flex capsule h-8 min-h-8 gap-1 px-3 text-meta"
          :class="ui.focusMode ? 'bg-accent-subtle text-accent' : 'bg-surface-2'"
          :aria-pressed="ui.focusMode"
          :title="tr(ui.focusMode ? 'Exit focus writing' : 'Focus writing')"
          @click="ui.focusMode = !ui.focusMode"
        >
          <Focus :size="14" />
          <span>{{ tr('Focus') }}</span>
        </button>

        <button
          class="app-key-action h-8 min-h-8 gap-1.5 px-3 text-meta"
          :disabled="working || Boolean(inlineReview)"
          :aria-busy="streaming"
          @click="streaming ? stopContinue() : runContinue()"
        >
          <span
            v-if="streaming"
            class="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-current/30 border-t-current"
          />
          <Play v-else :size="13" />
          <span>{{ streaming ? tr('Stop') : tr('Continue writing') }}</span>
        </button>
      </template>
    </StudioViewHeader>

    <div class="relative flex min-h-0 flex-1 flex-col md:px-4 md:pb-4 md:pt-3">
      <Transition name="fade">
        <div
          v-if="contextOpen"
          class="absolute right-3 top-2 z-30 w-[min(460px,calc(100%-1.5rem))] space-y-3 rounded-ios border border-line bg-surface-1 p-3.5 shadow-ios-lg"
        >
          <div class="flex items-center justify-between gap-2">
            <p class="text-meta font-medium text-text-muted">{{ tr('In context') }} · {{ contextCount }}</p>
            <button class="app-icon-button h-7 w-7" :aria-label="tr('Close')" @click="contextOpen = false">
              <X :size="15" />
            </button>
          </div>
          <ContextCapsules
            :project="project!"
            :chapter-index="chapter.index"
            :limit="99"
            :show-label="false"
            @open="emit('openElement', $event); contextOpen = false"
          />

          <div class="border-t border-line pt-2.5">
            <div class="mb-2 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                class="capsule h-7 min-h-7 px-2.5 text-meta"
                :class="ui.autoConceptScan ? 'bg-accent-subtle text-accent' : 'bg-surface-2'"
                @click="ui.autoConceptScan = !ui.autoConceptScan"
              >
                {{ tr('Auto concept scan') }}: {{ tr(ui.autoConceptScan ? 'On' : 'Off') }}
              </button>
              <button
                type="button"
                class="capsule h-7 min-h-7 gap-1 bg-surface-2 px-2.5 text-meta"
                :disabled="scanningConcepts || !content.trim()"
                @click="void scanConcepts(true)"
              >
                <RefreshCw :size="12" :class="scanningConcepts ? 'animate-spin' : ''" />
                <span>{{ tr('Check chapter') }}</span>
              </button>
            </div>
            <ElementProposalList
              v-if="conceptStore.proposals.length"
              :proposals="conceptStore.proposals"
              :title="tr('Concept candidates')"
              :busy="applyingConcepts"
              @apply="acceptConcepts"
              @discard="dismissConcepts"
            />
          </div>
        </div>
      </Transition>

      <div v-if="recapText" class="mb-2 shrink-0 rounded-ios bg-surface-2/70 px-4 py-3">
        <div class="flex items-start justify-between gap-3">
          <p class="whitespace-pre-wrap text-caption leading-relaxed text-text-secondary">{{ recapText }}</p>
          <button class="app-icon-button shrink-0" :aria-label="tr('Hide recap')" @click="recapText = ''">
            <Eye :size="16" />
          </button>
        </div>
      </div>

      <div class="relative flex min-h-0 flex-1 gap-2">
        <div class="relative flex min-w-0 flex-1 flex-col">
          <div
            v-if="hasSelection && !inlineReview"
            class="absolute left-1/2 top-2 z-20 -translate-x-1/2"
          >
            <BaseDropdown :items="selectionMenu" :width="200">
              <template #trigger>
                <div class="capsule h-8 gap-1.5 bg-surface-1 px-3 text-meta shadow-ios-lg">
                  <span>{{ tr('Selection actions') }} ▾</span>
                </div>
              </template>
            </BaseDropdown>
          </div>

          <div v-if="askOpen" class="mb-2 flex shrink-0 items-center gap-2">
            <input
              v-model="askDraft"
              class="h-9 flex-1 rounded-full bg-surface-2 px-4 text-caption text-text-primary outline-none ring-accent/40 placeholder:text-text-muted focus:ring-2 focus:ring-inset"
              :placeholder="tr('Tell the editor what to do with the selection')"
              @keydown.enter="runSelection('custom')"
            >
            <button class="app-key-action h-9 px-4 text-caption" :disabled="working" @click="runSelection('custom')">
              {{ tr('Rewrite') }}
            </button>
          </div>

          <div v-if="viewMode === 'preview'" class="relative min-h-0 flex-1 overflow-y-auto bg-surface-1 p-4 sm:p-8">
            <div
              v-if="content"
              ref="previewRef"
              class="markdown-preview max-w-[78ch]"
              data-mark-container
              v-html="previewHtml"
              @click="previewHover.handleClick"
            ></div>
            <p v-else class="text-base text-text-muted">{{ tr('Start writing, or press Continue and edit what arrives.') }}</p>

            <ElementMarkPopover
              v-if="previewHover.active.value"
              :element="previewHover.active.value.element"
              :chapter-index="chapter?.index ?? 0"
              :anchor-rect="previewHover.active.value.anchorRect"
              :container-rect="previewHover.active.value.containerRect ?? previewContainerRect"
              :aliased-text="previewHover.active.value.aliasedText"
              @hover-change="active => active ? previewHover.popoverEnter() : previewHover.popoverLeave()"
              @close="previewHover.close()"
              @open-element="emit('openElement', $event)"
            />
          </div>
          <template v-else>
            <EnhancedEditor
              ref="editorComponent"
              v-model="content"
              :elements="elements"
              :chapter-index="chapter?.index ?? 0"
              :chapter-title="title || chapter?.title"
              :placeholder="tr('Start writing, or press Ctrl+I to generate or edit.')"
              :inline-review="inlineReview"
              :disabled="streaming"
              :stream-text="continueText"
              :stream-reasoning="continueReasoning"
              @update:selection="syncSelectionFromOffsets"
              @open-element="emit('openElement', $event)"
              @inline-request="inlineSession.runRequest"
              @inline-abort="inlineSession.abort()"
              @inline-decide="onInlineDecide"
              @inline-decide-all="onInlineDecideAll"
              @inline-dismiss="committing.cancel()"
            />
          </template>

          <div
            v-if="statLine"
            class="pointer-events-none absolute bottom-2 right-3 z-10 rounded-full border border-line bg-surface-1/90 px-2.5 py-0.5 text-2xs font-medium text-text-muted backdrop-blur-sm"
          >
            {{ statLine }}
          </div>
        </div>

        <aside
          v-if="reviewOpen"
          class="fixed inset-0 z-[75] w-full shrink-0 overflow-hidden bg-surface-1 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:static md:z-auto md:w-[340px] md:border-l md:border-[var(--app-border-hairline)] md:bg-surface-2/35 md:py-0"
        >
          <ProofreadingReview
            :issues="issues"
            :busy="working"
            :stale="chapter.proofreadingIssuesStale"
            @apply-fix="applyIssueFix"
            @ignore="ignoreIssue"
            @polish-all="polishAll"
            @close="reviewOpen = false"
          />
        </aside>

        <aside
          v-else-if="structureOpen && chapterSource"
          class="fixed inset-0 z-[75] flex w-full shrink-0 flex-col overflow-hidden bg-surface-1 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:static md:z-auto md:w-[340px] md:border-l md:border-[var(--app-border-hairline)] md:bg-surface-2/35 md:py-0"
        >
          <header class="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--app-border-hairline)] bg-surface-1/80 px-4 py-3">
            <div class="flex min-w-0 items-center gap-1.5">
              <ListTree :size="15" class="shrink-0 text-accent" />
              <span class="truncate text-caption font-semibold text-text-primary">{{ tr('Chapter source') }}</span>
            </div>
            <button
              type="button"
              class="app-icon-button h-7 w-7"
              :aria-label="tr('Close')"
              @click="structureOpen = false"
            >
              <X :size="15" />
            </button>
          </header>
          <div class="min-h-0 flex-1 overflow-y-auto px-4 py-3.5">
            <StoryStructureView :source="chapterSource" />
          </div>
        </aside>

        <aside
          v-else-if="annotationsOpen && annotations.length"
          class="fixed inset-0 z-[75] w-full shrink-0 overflow-hidden bg-surface-1 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:static md:z-auto md:w-[320px] md:border-l md:border-[var(--app-border-hairline)] md:bg-surface-2/35 md:py-0"
        >
          <ChapterAnnotationsPanel
            :annotations="annotations"
            @jump="jumpToExcerpt"
            @remove="removeAnnotation"
            @clear="clearAnnotations"
            @close="annotationsOpen = false"
          />
        </aside>
      </div>
    </div>
  </div>

  <div v-else class="flex h-full min-h-0 flex-col">
    <StudioViewHeader
      view="write"
      :title="tr('Write')"
      :menu-items="headerActions"
      @update:view="emit('switchView', $event)"
    />
    <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-4 text-text-muted">
      <PenLine :size="24" />
      <p class="text-caption">{{ tr('Pick a chapter to write') }}</p>
      <button class="app-key-action h-9 gap-1.5 px-4 text-caption" :disabled="creatingChapter" @click="createChapter">
        <Plus :size="15" />
        <span>{{ tr('New chapter') }}</span>
      </button>
    </div>
  </div>
</template>
