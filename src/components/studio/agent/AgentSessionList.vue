<script setup lang="ts">
import { computed, ref } from 'vue'
import { MessageSquare, Plus, Search, Trash2 } from 'lucide-vue-next'
import type { VibeConversationHistoryEntry } from '@/app'
import { translatePhrase } from '@/i18n'

const props = defineProps<{
  sessions: VibeConversationHistoryEntry[]
  activeId: string | null
}>()

const emit = defineEmits<{
  select: [id: string]
  create: []
  remove: [id: string]
}>()

const tr = translatePhrase
const query = ref('')

const visibleSessions = computed(() => {
  const needle = query.value.trim().toLowerCase()
  if (!needle) return props.sessions
  return props.sessions.filter(entry =>
    (entry.topic || '').toLowerCase().includes(needle),
  )
})

function topic(entry: VibeConversationHistoryEntry): string {
  return entry.topic?.trim() || tr('New chat')
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
    <div class="px-2 pb-1 pt-1">
      <button
        type="button"
        class="flex w-full items-center gap-2 rounded-ios px-2.5 py-2 text-caption font-medium text-text-primary transition-colors hover:bg-surface-1"
        @click="emit('create')"
      >
        <Plus :size="15" class="text-text-secondary" />
        {{ tr('New chat') }}
      </button>
    </div>

    <div class="px-3 pb-1 pt-1">
      <div class="flex items-center gap-1.5 rounded-ios bg-surface-1/70 px-2.5 py-1">
        <Search :size="13" class="shrink-0 text-text-muted" />
        <input
          v-model="query"
          type="text"
          class="min-w-0 flex-1 bg-transparent text-meta text-text-primary outline-none placeholder:text-text-muted"
          :placeholder="tr('Search conversations')"
        />
      </div>
    </div>

    <p class="px-4 pb-1 pt-2 text-meta font-medium text-text-muted">{{ tr('Conversations') }}</p>

    <div class="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
      <p v-if="!visibleSessions.length" class="px-2 py-4 text-center text-meta text-text-muted">
        {{ props.sessions.length ? tr('No matching conversations') : tr('No conversations yet') }}
      </p>
      <div
        v-for="entry in visibleSessions"
        :key="entry.id"
        class="group flex items-center gap-1.5 rounded-ios px-2 py-1 transition-colors"
        :class="entry.id === props.activeId ? 'bg-surface-1 shadow-ios-pill' : 'hover:bg-surface-1/60'"
      >
        <MessageSquare :size="14" class="shrink-0 text-text-muted" />
        <button
          type="button"
          class="min-w-0 flex-1 truncate text-left text-caption text-text-secondary"
          :class="entry.id === props.activeId ? 'text-text-primary' : ''"
          :title="topic(entry)"
          @click="emit('select', entry.id)"
        >
          {{ topic(entry) }}
        </button>
        <button
          type="button"
          class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-text-muted opacity-0 transition-opacity hover:text-danger group-hover:opacity-100"
          :aria-label="tr('Delete')"
          @click="emit('remove', entry.id)"
        >
          <Trash2 :size="13" />
        </button>
      </div>
    </div>
  </div>
</template>
