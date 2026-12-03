<script setup lang="ts">
import { computed } from 'vue'
import { List, MessageSquare, PanelLeftClose, PanelLeftOpen } from 'lucide-vue-next'
import AgentSessionList from './agent/AgentSessionList.vue'
import ChapterList from './ChapterList.vue'
import { useWorkspaceUi } from '@/app'
import { translatePhrase } from '@/i18n'
import type { VibeConversationHistoryEntry } from '@/app'
import type { Chapter } from '@/types/chapter'

const props = defineProps<{
  collapsed: boolean
  busy: boolean
  planBusy?: boolean
  sessions: VibeConversationHistoryEntry[]
  activeSessionId: string | null
  chapters: Chapter[]
  activeChapterId: string | null
}>()

const emit = defineEmits<{
  toggleCollapse: []
  openChapter: [id: string]
  planChapter: [id: string]
  selectSession: [id: string]
  createSession: []
  removeSession: [id: string]
}>()

const tr = translatePhrase
const ui = useWorkspaceUi()

const tab = computed({
  get: () => ui.agentSidebarTab,
  set: value => { ui.agentSidebarTab = value },
})

const chapterNumbers = computed(() => [...props.chapters].sort((a, b) => a.index - b.index))
</script>

<template>
  <aside
    class="flex h-full min-h-0 shrink-0 flex-col overflow-hidden border-r border-line bg-surface-2/40 transition-[width] duration-200"
    :class="props.collapsed ? 'w-[60px]' : 'w-[232px]'"
  >
    <template v-if="!props.collapsed">
      <div class="flex items-center gap-1.5 px-2 pt-2">
        <button
          type="button"
          class="app-icon-button h-8 w-8 shrink-0"
          :aria-label="tr('Collapse sidebar')"
          :title="tr('Collapse sidebar')"
          @click="emit('toggleCollapse')"
        >
          <PanelLeftClose :size="16" />
        </button>
        <div class="flex min-w-0 flex-1 gap-0.5 rounded-full bg-surface-1/70 p-0.5">
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-1.5 py-1 text-meta font-medium transition-colors"
            :class="tab === 'sessions' ? 'bg-surface-1 text-text-primary shadow-ios-pill' : 'text-text-secondary hover:text-text-primary'"
            @click="tab = 'sessions'"
          >
            <MessageSquare :size="12" class="shrink-0" />
            <span class="truncate">{{ tr('Conversations') }}</span>
          </button>
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-1.5 py-1 text-meta font-medium transition-colors"
            :class="tab === 'chapters' ? 'bg-surface-1 text-text-primary shadow-ios-pill' : 'text-text-secondary hover:text-text-primary'"
            @click="tab = 'chapters'"
          >
            <List :size="12" class="shrink-0" />
            <span class="truncate">{{ tr('Chapters') }}</span>
          </button>
        </div>
      </div>

      <AgentSessionList
        v-if="tab === 'sessions'"
        :sessions="props.sessions"
        :active-id="props.activeSessionId"
        @select="emit('selectSession', $event)"
        @create="emit('createSession')"
        @remove="emit('removeSession', $event)"
      />
      <ChapterList
        v-else
        :chapters="props.chapters"
        :active-chapter-id="props.activeChapterId"
        :busy="props.planBusy"
        show-plan
        @open="emit('openChapter', $event)"
        @plan="emit('planChapter', $event)"
      />
    </template>

    <template v-else>
      <div class="flex flex-col items-center gap-1 px-2 pt-2">
        <button
          type="button"
          class="app-icon-button h-8 w-8 shrink-0"
          :aria-label="tr('Expand sidebar')"
          :title="tr('Expand sidebar')"
          @click="emit('toggleCollapse')"
        >
          <PanelLeftOpen :size="16" />
        </button>
        <template v-if="tab === 'chapters'">
          <button
            v-for="chapter in chapterNumbers"
            :key="chapter.id"
            type="button"
            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-meta font-medium transition-colors"
            :class="chapter.id === props.activeChapterId ? 'bg-surface-2 text-text-primary' : 'text-text-muted hover:bg-surface-2/60 hover:text-text-primary'"
            :title="chapter.title"
            @click="emit('openChapter', chapter.id)"
          >
            {{ chapter.index + 1 }}
          </button>
        </template>
        <button
          v-else
          type="button"
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-surface-2/60 hover:text-text-primary"
          :title="tr('Conversations')"
          @click="emit('toggleCollapse')"
        >
          <MessageSquare :size="14" />
        </button>
      </div>
    </template>
  </aside>
</template>
