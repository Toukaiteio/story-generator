<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Plus, RefreshCw, Save, Sparkles, X } from 'lucide-vue-next'
import EnhancedEditor from './EnhancedEditor.vue'
import ElementProposalList from './ElementProposalList.vue'
import StudioViewHeader, { type StudioView } from './StudioViewHeader.vue'
import {
  chapterTextStats,
  countWords,
  formatChapterTextStats,
  useStoryProject,
  useStudioActions,
  useWorkspaceUi,
  type ElementStateProposal,
} from '@/app'
import { useChapterEditor } from '@/composables/useChapterEditor'
import { useChapterInlineSession } from '@/composables/useChapterInlineSession'
import { useChapterReviewCommit } from '@/composables/useChapterReviewCommit'
import { useChapterReview } from '@/stores/chapterReview'
import { useConceptStore } from '@/stores/concepts'
import { useToast } from '@/composables/useToast'
import { translatePhrase } from '@/i18n'

const props = defineProps<{ chapterId: string | null }>()
const emit = defineEmits<{ openElement: [elementId: string]; switchView: [view: StudioView] }>()

const tr = translatePhrase
const projectStore = useStoryProject()
const actions = useStudioActions()
const ui = useWorkspaceUi()
const reviewStore = useChapterReview()
const conceptStore = useConceptStore()
const toast = useToast()

const project = computed(() => projectStore.activeProject)
const sortedChapters = computed(() =>
  [...(project.value?.chapters ?? [])].sort((a, b) => a.index - b.index),
)
const chapter = computed(() =>
  props.chapterId
    ? sortedChapters.value.find(item => item.id === props.chapterId) ?? null
    : null,
)

const editor = useChapterEditor(() => chapter.value)
const {
  title,
  content,
  saving,
  dirty,
  scanningConcepts,
  flushSave,
  scanConcepts,
  syncSelectionFromOffsets,
  proposeReview,
} = editor
const savingLabel = computed(() =>
  saving.value ? tr('Saving') : dirty.value ? tr('Unsaved') : tr('Saved'))

const inlineReview = computed(() =>
  chapter.value ? reviewStore.reviewFor(chapter.value.id) : null,
)
const committing = useChapterReviewCommit({
  chapterId: () => chapter.value?.id ?? null,
  content,
})
const editorComponent = ref<InstanceType<typeof EnhancedEditor> | null>(null)
const conceptsOpen = ref(false)
const applyingConcepts = ref(false)
const creatingChapter = ref(false)
const statLine = computed(() => formatChapterTextStats(chapterTextStats(content.value), tr))

const inlineSession = useChapterInlineSession({
  chapter: () => chapter.value,
  title: () => title.value,
  content: () => content.value,
  proposeReview,
  editorRef: () => editorComponent.value,
  onError: message => toast.error(message),
})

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
    if (!conceptStore.proposals.length) conceptsOpen.value = false
    toast.success(`Added ${selected.length} concepts`)
  } catch (error: any) {
    toast.error(error?.message || 'Failed to add concepts')
  } finally {
    applyingConcepts.value = false
  }
}

function dismissConcepts() {
  conceptStore.dismissAll()
  conceptsOpen.value = false
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return
  const key = event.key.toLowerCase()
  if (key === 'b') {
    event.preventDefault()
    ui.studioSidebarOpen = !ui.studioSidebarOpen
    return
  }
  if (key !== 'i') return
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, [contenteditable="true"]')) return
  if (inlineReview.value || !editorComponent.value) return
  event.preventDefault()
  editorComponent.value.openInline()
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div class="relative flex h-full min-h-0 flex-col bg-surface-1">
    <StudioViewHeader
      view="focus"
      :meta="savingLabel"
      @update:view="emit('switchView', $event)"
    >
      <template #title>
        <input
          v-if="chapter"
          v-model="title"
          class="min-w-0 flex-1 bg-transparent text-title font-semibold text-text-primary outline-none placeholder:text-text-muted"
          :placeholder="tr('Chapter title')"
        >
        <h1 v-else class="truncate text-title font-semibold text-text-primary">
          {{ project?.name }}
        </h1>
      </template>
      <template #actions>
        <button
          type="button"
          class="capsule h-8 min-h-8 gap-1.5 px-3"
          :disabled="creatingChapter"
          @click="createChapter"
        >
          <Plus :size="13" />
          <span class="text-meta">{{ tr('New chapter') }}</span>
        </button>
        <button
          type="button"
          class="capsule h-8 min-h-8 gap-1.5 px-3"
          :class="conceptStore.proposals.length ? 'bg-accent-subtle text-accent' : ''"
          :aria-expanded="conceptsOpen"
          @click="conceptsOpen = !conceptsOpen"
        >
          <Sparkles :size="13" />
          <span class="text-meta">
            {{ conceptStore.proposals.length ? `${tr('Concept candidates')} · ${conceptStore.proposals.length}` : tr('Concepts') }}
          </span>
        </button>
        <button
          class="capsule h-8 min-h-8 gap-1.5 px-3"
          :disabled="!dirty || saving"
          @click="flushSave()"
        >
          <Save :size="14" />
          <span class="text-meta">{{ tr('Save') }}</span>
        </button>
      </template>
    </StudioViewHeader>

    <Transition name="fade">
      <div
        v-if="conceptsOpen"
        class="absolute right-4 top-2 z-40 w-[min(440px,calc(100vw-2rem))] rounded-ios border border-line bg-surface-1 p-3 shadow-ios-lg"
      >
        <div class="mb-2 flex items-center gap-2">
          <button
            type="button"
            class="capsule h-7 min-h-7 px-2.5 text-meta"
            :class="ui.autoConceptScan ? 'bg-accent-subtle text-accent' : 'bg-surface-2'"
            @click="ui.autoConceptScan = !ui.autoConceptScan"
          >
            {{ tr('Auto concept scan') }}: {{ tr(ui.autoConceptScan ? 'On' : 'Off') }}
          </button>
          <button
            v-if="chapter"
            type="button"
            class="capsule h-7 min-h-7 gap-1 bg-surface-2 px-2.5 text-meta"
            :disabled="scanningConcepts || !content.trim()"
            @click="void scanConcepts(true)"
          >
            <RefreshCw :size="12" :class="scanningConcepts ? 'animate-spin' : ''" />
            <span>{{ tr('Check chapter') }}</span>
          </button>
          <button
            type="button"
            class="ml-auto app-icon-button h-7 w-7"
            :aria-label="tr('Close')"
            @click="conceptsOpen = false"
          >
            <X :size="14" />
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
        <p v-else class="px-1 py-2 text-meta text-text-muted">
          {{ tr('No concept candidates yet') }}
        </p>
      </div>
    </Transition>

    <div class="flex min-h-0 flex-1 flex-col">
      <div v-if="chapter" class="relative flex min-h-0 min-w-0 flex-1">
        <EnhancedEditor
          ref="editorComponent"
          v-model="content"
          :elements="project?.elements"
          :chapter-index="chapter.index"
          :chapter-title="title || chapter.title"
          :placeholder="tr('Start writing, or press Ctrl+I to generate or edit.')"
          :inline-review="inlineReview"
          @update:selection="syncSelectionFromOffsets"
          @open-element="emit('openElement', $event)"
          @inline-request="inlineSession.runRequest"
          @inline-abort="inlineSession.abort()"
          @inline-decide="committing.decide"
          @inline-decide-all="committing.decideAll"
          @inline-dismiss="committing.cancel()"
        />
      </div>
      <div v-else class="flex min-h-0 flex-1 items-center justify-center text-text-muted">
        <p class="text-caption">{{ tr('Pick a chapter to write') }}</p>
      </div>

      <div v-if="chapter && statLine" class="flex h-9 shrink-0 items-center justify-end border-t border-line bg-surface-2/40 px-4">
        <span class="rounded-full border border-line bg-surface-1 px-3 py-1 text-meta font-medium text-text-secondary shadow-ios-pill">{{ statLine }}</span>
      </div>
    </div>
  </div>
</template>
