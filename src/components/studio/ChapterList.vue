<script setup lang="ts">
import { computed } from 'vue'
import { AlignLeft, Sparkles } from 'lucide-vue-next'
import { countWords } from '@/app'
import { chapterStatusLabel } from './chapterStatus'
import { translatePhrase } from '@/i18n'
import type { Chapter } from '@/types/chapter'

const props = withDefaults(defineProps<{
  chapters: Chapter[]
  activeChapterId: string | null
  busy?: boolean
  showPlan?: boolean
}>(), {
  busy: false,
  showPlan: false,
})

const emit = defineEmits<{
  open: [id: string]
  plan: [id: string]
}>()

const tr = translatePhrase
const timeline = computed(() => [...props.chapters].sort((a, b) => a.index - b.index))

function wordCount(chapter: Chapter) {
  return countWords(chapter.content || chapter.polishedContent)
}

function rowTitle(chapter: Chapter) {
  const status = chapterStatusLabel(chapter.status)
  return `${chapter.title} · ${status}`
}
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto px-2 py-1">
    <div
      v-for="chapter in timeline"
      :key="chapter.id"
      class="group relative"
    >
      <button
        type="button"
        class="flex w-full items-center gap-2 rounded-ios px-3 py-1.5 text-left transition-colors hover:bg-surface-2"
        :class="chapter.id === props.activeChapterId ? 'bg-surface-2' : ''"
        :title="rowTitle(chapter)"
        @click="emit('open', chapter.id)"
      >
        <span class="w-4 shrink-0 text-right text-meta text-text-muted">{{ chapter.index + 1 }}</span>
        <span class="min-w-0 flex-1 truncate text-caption text-text-primary">{{ chapter.title }}</span>
        <span class="shrink-0 text-meta text-text-muted transition-opacity group-hover:opacity-0">{{ wordCount(chapter) }}</span>
      </button>
      <button
        v-if="props.showPlan"
        type="button"
        class="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-text-muted opacity-0 transition-opacity hover:bg-surface-3 hover:text-accent group-hover:opacity-100"
        :title="tr('Plan this chapter')"
        :disabled="props.busy"
        @click.stop="emit('plan', chapter.id)"
      >
        <Sparkles :size="13" />
      </button>
    </div>

    <p v-if="!timeline.length" class="flex flex-col items-center gap-2 px-3 py-8 text-center">
      <AlignLeft :size="20" class="text-text-muted" />
      <span class="text-meta text-text-muted">{{ tr('No chapters yet') }}</span>
    </p>
  </div>
</template>
