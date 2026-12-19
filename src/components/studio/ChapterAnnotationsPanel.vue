<script setup lang="ts">
import { MessageSquareText, Trash2, X } from 'lucide-vue-next'
import { translatePhrase } from '@/i18n'
import type { ChapterAnnotation } from '@/types/chapter'

const props = defineProps<{
  annotations: ChapterAnnotation[]
}>()

const emit = defineEmits<{
  jump: [excerpt: string]
  remove: [id: string]
  clear: []
  close: []
}>()

const tr = translatePhrase
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--app-border-hairline)] bg-surface-1/80 px-4 py-3">
      <div class="flex min-w-0 items-center gap-1.5">
        <MessageSquareText :size="15" class="shrink-0 text-accent" />
        <span class="truncate text-caption font-semibold text-text-primary">{{ tr('Annotations') }}</span>
        <span class="text-meta text-text-muted">{{ props.annotations.length }}</span>
      </div>
      <div class="flex shrink-0 items-center gap-1">
        <button
          v-if="props.annotations.length"
          type="button"
          class="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-2xs font-medium text-text-secondary transition-colors hover:bg-danger/10 hover:text-danger"
          @click="emit('clear')"
        >
          <Trash2 :size="12" />
          <span>{{ tr('Clear all') }}</span>
        </button>
        <button
          type="button"
          class="app-icon-button h-7 w-7"
          :aria-label="tr('Close')"
          @click="emit('close')"
        >
          <X :size="15" />
        </button>
      </div>
    </header>

    <div class="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 py-3">
      <div
        v-for="item in props.annotations"
        :key="item.id"
        class="group rounded-ios border border-[var(--app-border-hairline)] bg-surface-1 p-3 transition-colors hover:border-accent/40"
      >
        <div class="flex items-start justify-between gap-2">
          <button
            type="button"
            class="min-w-0 flex-1 border-l-2 border-accent/50 pl-2 text-left text-meta italic leading-relaxed text-text-secondary transition-colors hover:text-text-primary"
            @click="emit('jump', item.excerpt)"
          >
            {{ item.excerpt }}
          </button>
          <button
            type="button"
            class="app-icon-button h-6 w-6 shrink-0 opacity-60 transition-opacity hover:opacity-100"
            :aria-label="tr('Delete')"
            @click="emit('remove', item.id)"
          >
            <X :size="13" />
          </button>
        </div>
        <p class="mt-2 text-caption leading-relaxed text-text-primary">{{ item.note }}</p>
      </div>

      <p v-if="!props.annotations.length" class="py-10 text-center text-meta text-text-muted">
        {{ tr('No annotations yet') }}
      </p>
    </div>
  </div>
</template>
