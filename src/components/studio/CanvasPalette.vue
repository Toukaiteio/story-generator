<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ChevronDown, ChevronRight, PenLine, RefreshCw, Search, ShieldCheck, Sparkles, Wand2,
} from 'lucide-vue-next'
import BaseInput from '@/components/ui/BaseInput.vue'
import { countWords } from '@/app'
import { translatePhrase } from '@/i18n'
import { CANVAS_STEP_KINDS } from '@/types/canvas'
import { CHAPTER_STATUS_GROUPS } from './chapterStatus'
import { STEP_LABELS } from './stepLabels'
import type { CanvasStepKind } from '@/types/canvas'
import type { Chapter } from '@/types/chapter'
import type { StoryElement } from '@/types/element'
import type { KnowledgeBase } from '@/types/knowledge'

const props = defineProps<{
  chapters: Chapter[]
  elements: StoryElement[]
  knowledgeBases: KnowledgeBase[]
  disabled?: boolean
  busy?: boolean
}>()

const emit = defineEmits<{
  open: [chapterId: string]
  plan: [chapterId: string]
  proofread: [chapterId: string]
  polish: [chapterId: string]
  syncElements: [chapterId: string]
}>()

const tr = translatePhrase

type GroupKey = 'io' | 'steps' | 'control' | 'ai' | 'chapters' | 'elements' | 'knowledge'

const openGroups = ref<Record<GroupKey, boolean>>({
  io: false,
  steps: true,
  control: true,
  ai: false,
  chapters: false,
  elements: false,
  knowledge: false,
})
const search = ref('')


const IO_NODES = [
  { kind: 'bible', label: 'Story bible' },
  { kind: 'product', label: 'Chapter text', target: 'chapter' },
  { kind: 'product', label: 'Element states', target: 'elements' },
] as const

const CONTROL_NODES = [
  { kind: 'batch', label: 'Each chapter' },
  { kind: 'condition', label: 'Condition' },
  { kind: 'gate', label: 'Review' },
] as const

const AI_NODES = [{ kind: 'custom', label: 'Custom AI' }] as const
const WEB_NODES = [{ kind: 'web', label: 'Web page' }] as const

const query = computed(() => search.value.trim().toLowerCase())
const filteredChapters = computed(() => {
  const list = query.value
    ? props.chapters.filter(chapter => `${chapter.index + 1} ${chapter.title}`.toLowerCase().includes(query.value))
    : props.chapters
  return [...list].sort((a, b) => a.index - b.index)
})
const chapterGroups = computed(() =>
  CHAPTER_STATUS_GROUPS
    .map(group => ({ ...group, chapters: filteredChapters.value.filter(group.match) }))
    .filter(group => group.chapters.length > 0),
)
const filteredElements = computed(() =>
  query.value ? props.elements.filter(element => element.name.toLowerCase().includes(query.value)) : props.elements,
)
const filteredKnowledge = computed(() =>
  query.value ? props.knowledgeBases.filter(base => base.name.toLowerCase().includes(query.value)) : props.knowledgeBases,
)

const groups = computed(() => [
  { key: 'steps' as const, label: 'Steps', count: CANVAS_STEP_KINDS.length },
  { key: 'io' as const, label: 'Inputs & outputs', count: IO_NODES.length },
  { key: 'control' as const, label: 'Control', count: CONTROL_NODES.length },
  { key: 'ai' as const, label: 'AI', count: AI_NODES.length + WEB_NODES.length },
  { key: 'chapters' as const, label: 'Chapters (products)', count: props.chapters.length },
  { key: 'elements' as const, label: 'Elements', count: props.elements.length },
  { key: 'knowledge' as const, label: 'Knowledge', count: props.knowledgeBases.length },
])

function toggle(key: GroupKey) {
  openGroups.value = { ...openGroups.value, [key]: !openGroups.value[key] }
}

function chapterWords(chapter: Chapter) {
  return countWords(chapter.content || chapter.polishedContent)
}

function dragPayload(event: DragEvent, payload: { kind: string; refId?: string; step?: CanvasStepKind; target?: string }) {
  if (!event.dataTransfer) return
  event.dataTransfer.setData('application/x-story-canvas-node', JSON.stringify(payload))
  event.dataTransfer.effectAllowed = 'copy'
}
</script>

<template>
  <aside class="flex min-h-0 w-[228px] shrink-0 flex-col bg-surface-2/60" :inert="disabled">
    <div class="px-3 pb-2 pt-3">
      <BaseInput v-model="search" :icon="Search" :placeholder="tr('Filter')" :disabled="disabled" class="h-8" />
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      <section v-for="group in groups" :key="group.key" class="mb-1">
        <button
          type="button"
          class="flex w-full items-center gap-1.5 rounded-ios px-2 py-1.5 text-left hover:bg-surface-1/70"
          @click="toggle(group.key)"
        >
          <ChevronDown v-if="openGroups[group.key]" :size="13" class="text-text-muted" />
          <ChevronRight v-else :size="13" class="text-text-muted" />
          <span class="text-caption font-semibold text-text-secondary">{{ tr(group.label) }}</span>
          <span class="ml-auto rounded-full bg-surface-1 px-1.5 text-2xs text-text-muted">{{ group.count }}</span>
        </button>

        <div v-if="openGroups[group.key]" class="mt-1 space-y-0.5 px-1">
          <template v-if="group.key === 'chapters'">
            <section v-for="statusGroup in chapterGroups" :key="statusGroup.key" class="pt-1.5">
              <div class="flex items-center gap-1.5 px-2 pb-1">
                <span class="text-2xs font-semibold text-text-muted">{{ tr(statusGroup.label) }}</span>
                <span class="rounded-full bg-surface-1 px-1.5 text-2xs text-text-muted">{{ statusGroup.chapters.length }}</span>
              </div>
              <div
                v-for="chapter in statusGroup.chapters"
                :key="chapter.id"
                class="group relative cursor-grab rounded-ios border border-line bg-surface-1 px-2.5 py-1.5 active:cursor-grabbing"
                draggable="true"
                @dragstart="dragPayload($event, { kind: 'chapter', refId: chapter.id })"
                @dblclick="emit('open', chapter.id)"
              >
                <div class="flex items-center justify-between gap-2">
                  <p class="min-w-0 truncate text-caption text-text-primary">{{ chapter.index + 1 }}. {{ chapter.title }}</p>
                  <span
                    class="flex shrink-0 items-center gap-1 text-2xs transition-opacity group-hover:opacity-0"
                    :class="chapterWords(chapter) ? 'text-text-secondary' : 'text-text-muted'"
                  >
                    <span
                      class="h-1.5 w-1.5 rounded-full"
                      :class="chapterWords(chapter) ? 'bg-accent' : 'border border-text-muted'"
                    />
                    {{ chapterWords(chapter) }} {{ tr('words') }}
                  </span>
                </div>
                <div
                  class="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100"
                  draggable="false"
                  @dblclick.stop
                  @click.stop
                >
                  <button
                    class="flex h-6 w-6 items-center justify-center rounded-full text-text-muted hover:bg-accent-subtle hover:text-accent"
                    :title="tr('Plan this chapter')"
                    :disabled="disabled || busy"
                    @click="emit('plan', chapter.id)"
                  >
                    <Sparkles :size="13" />
                  </button>
                  <button
                    class="flex h-6 w-6 items-center justify-center rounded-full text-text-muted hover:bg-accent-subtle hover:text-accent"
                    :title="tr('Proofread')"
                    :disabled="disabled || busy || !chapterWords(chapter)"
                    @click="emit('proofread', chapter.id)"
                  >
                    <ShieldCheck :size="13" />
                  </button>
                  <button
                    class="flex h-6 w-6 items-center justify-center rounded-full text-text-muted hover:bg-accent-subtle hover:text-accent"
                    :title="tr('Polish')"
                    :disabled="disabled || busy || !chapterWords(chapter)"
                    @click="emit('polish', chapter.id)"
                  >
                    <Wand2 :size="13" />
                  </button>
                  <button
                    class="flex h-6 w-6 items-center justify-center rounded-full text-text-muted hover:bg-accent-subtle hover:text-accent"
                    :title="tr('Sync elements')"
                    :disabled="disabled || busy || !chapterWords(chapter)"
                    @click="emit('syncElements', chapter.id)"
                  >
                    <RefreshCw :size="13" />
                  </button>
                  <button
                    class="flex h-6 w-6 items-center justify-center rounded-full bg-surface-2 text-text-primary hover:bg-surface-3"
                    :title="tr('Write')"
                    :disabled="disabled || busy"
                    @click="emit('open', chapter.id)"
                  >
                    <PenLine :size="12" />
                  </button>
                </div>
              </div>
            </section>
            <p v-if="!chapterGroups.length" class="px-2 py-2 text-2xs text-text-muted">{{ tr('No chapters yet') }}</p>
          </template>

          <template v-else-if="group.key === 'steps'">
            <div
              v-for="step in CANVAS_STEP_KINDS"
              :key="step"
              class="cursor-grab rounded-ios border border-line bg-surface-1 px-2.5 py-1.5 text-caption text-text-primary active:cursor-grabbing"
              draggable="true"
              @dragstart="dragPayload($event, { kind: 'step', step })"
            >
              {{ tr(STEP_LABELS[step]) }}
            </div>
          </template>

          <template v-else-if="group.key === 'io'">
            <div
              v-for="item in IO_NODES"
              :key="`${item.kind}-${item.label}`"
              class="cursor-grab rounded-ios border border-line bg-surface-1 px-2.5 py-1.5 text-caption text-text-primary active:cursor-grabbing"
              draggable="true"
              @dragstart="dragPayload($event, { kind: item.kind, target: 'target' in item ? item.target : undefined })"
            >
              {{ tr(item.label) }}
            </div>
          </template>

          <template v-else-if="group.key === 'control'">
            <div
              v-for="item in CONTROL_NODES"
              :key="item.kind"
              class="cursor-grab rounded-ios border border-line bg-surface-1 px-2.5 py-1.5 text-caption text-text-primary active:cursor-grabbing"
              draggable="true"
              @dragstart="dragPayload($event, { kind: item.kind })"
            >
              {{ tr(item.label) }}
            </div>
          </template>

          <template v-else-if="group.key === 'ai'">
            <div
              v-for="item in [...AI_NODES, ...WEB_NODES]"
              :key="item.kind"
              class="cursor-grab rounded-ios border border-line bg-surface-1 px-2.5 py-1.5 text-caption text-text-primary active:cursor-grabbing"
              draggable="true"
              @dragstart="dragPayload($event, { kind: item.kind })"
            >
              {{ tr(item.label) }}
            </div>
          </template>

          <template v-else-if="group.key === 'elements'">
            <div
              v-for="element in filteredElements"
              :key="element.id"
              class="cursor-grab rounded-ios border border-line bg-surface-1 px-2.5 py-1.5 text-caption text-text-primary active:cursor-grabbing"
              draggable="true"
              @dragstart="dragPayload($event, { kind: 'element', refId: element.id })"
            >
              {{ element.name }}
              <span class="ml-1 text-2xs text-text-muted">{{ element.kind }}</span>
            </div>
          </template>

          <template v-else>
            <div
              v-for="base in filteredKnowledge"
              :key="base.id"
              class="cursor-grab rounded-ios border border-line bg-surface-1 px-2.5 py-1.5 active:cursor-grabbing"
              draggable="true"
              @dragstart="dragPayload($event, { kind: 'knowledge', refId: base.id })"
            >
              <p class="truncate text-caption text-text-primary">{{ base.name }}</p>
              <p class="text-2xs text-text-muted">{{ base.documents.length }} {{ tr('documents') }}</p>
            </div>
          </template>
        </div>
      </section>
    </div>
  </aside>
</template>
