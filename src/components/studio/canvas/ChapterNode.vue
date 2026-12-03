<script setup lang="ts">
import { computed } from 'vue'
import { BookOpen, PenLine, Play, RefreshCw, ShieldCheck, Sparkles, Wand2 } from 'lucide-vue-next'
import BaseTag from '@/components/ui/BaseTag.vue'
import CanvasNodeFrame from './CanvasNodeFrame.vue'
import { nodePorts } from './ports'
import { countWords } from '@/app'
import { formatChapterLabel, translatePhrase } from '@/i18n'
import { chapterStatusLabel, chapterStatusVariant } from '../chapterStatus'
import type { CanvasNodeRunState } from '@/stores/canvas'
import type { Chapter } from '@/types/chapter'

const props = defineProps<{
  data: { chapter?: Chapter; busy?: boolean; state?: CanvasNodeRunState | null }
  selected?: boolean
}>()

const emit = defineEmits<{
  open: []
  run: []
  plan: []
  proofread: []
  polish: []
  syncElements: []
  remove: []
}>()

const tr = translatePhrase
const ports = computed(() => nodePorts({ kind: 'chapter' }))

const chapter = computed(() => props.data.chapter)
const words = computed(() => (chapter.value ? countWords(chapter.value.content || chapter.value.polishedContent) : 0))
const hasDraft = computed(() => words.value > 0)
const statusLabel = computed(() => (chapter.value ? chapterStatusLabel(chapter.value.status) : ''))
const statusVariant = computed(() => (chapter.value ? chapterStatusVariant(chapter.value.status) : 'default'))
const state = computed(() => props.data.state ?? null)
const subtitle = computed(() =>
  chapter.value ? `${formatChapterLabel(chapter.value.index)} · ${words.value} ${tr('words')}` : undefined,
)
</script>

<template>
  <CanvasNodeFrame
    :title="chapter?.title || tr('Chapter removed')"
    :subtitle="subtitle"
    :icon="BookOpen"
    :tone="hasDraft ? 'accent' : 'neutral'"
    :selected="selected"
    :state="state"
    :error="!chapter"
    :has-body="Boolean(chapter)"
    :ports="ports"
    @open="emit('open')"
    @remove="emit('remove')"
  >
    <template #badge>
      <BaseTag v-if="chapter" :variant="statusVariant" size="sm">{{ statusLabel }}</BaseTag>
    </template>

    <div class="relative">
      <p class="line-clamp-2 text-[11.5px] leading-[1.45] text-text-muted">
        {{ chapter?.outline.objective || tr('No plan yet') }}
      </p>

      <div
        class="pointer-events-none absolute -bottom-1 right-0 flex items-center gap-0.5 rounded-full border border-black/[0.07] bg-surface-1/95 px-1 py-0.5 opacity-0 shadow-ios-pill backdrop-blur-sm transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100"
        @click.stop
      >
        <button class="flex h-6 w-6 items-center justify-center rounded-full text-accent hover:bg-accent-subtle" :disabled="data.busy || !chapter" :title="tr('Run this chapter')" @click="emit('run')">
          <Play :size="12" />
        </button>
        <button class="flex h-6 w-6 items-center justify-center rounded-full text-text-muted hover:bg-accent-subtle hover:text-accent" :disabled="data.busy" :title="tr('Plan this chapter')" @click="emit('plan')">
          <Sparkles :size="12" />
        </button>
        <button class="flex h-6 w-6 items-center justify-center rounded-full text-text-muted hover:bg-accent-subtle hover:text-accent" :disabled="data.busy || !hasDraft" :title="tr('Proofread')" @click="emit('proofread')">
          <ShieldCheck :size="12" />
        </button>
        <button class="flex h-6 w-6 items-center justify-center rounded-full text-text-muted hover:bg-accent-subtle hover:text-accent" :disabled="data.busy || !hasDraft" :title="tr('Polish')" @click="emit('polish')">
          <Wand2 :size="12" />
        </button>
        <button class="flex h-6 w-6 items-center justify-center rounded-full text-text-muted hover:bg-accent-subtle hover:text-accent" :disabled="data.busy || !hasDraft" :title="tr('Sync elements')" @click="emit('syncElements')">
          <RefreshCw :size="12" />
        </button>
        <button class="flex h-6 items-center gap-1 rounded-full bg-surface-2 px-2 text-[11px] font-medium text-text-primary hover:bg-surface-3" :disabled="data.busy" @click="emit('open')">
          <PenLine :size="11" />
          {{ tr('Write') }}
        </button>
      </div>
    </div>
  </CanvasNodeFrame>
</template>
