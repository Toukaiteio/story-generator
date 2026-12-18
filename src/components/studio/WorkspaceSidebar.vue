<script setup lang="ts">
import { computed } from 'vue'
import { BookOpen, Bot, Layers, List, MessageSquare, Shapes } from 'lucide-vue-next'
import AgentSessionList from './agent/AgentSessionList.vue'
import ChapterList from './ChapterList.vue'
import { useWorkspaceUi } from '@/app'
import { translatePhrase } from '@/i18n'
import type { VibeConversationHistoryEntry } from '@/app'
import type { Chapter } from '@/types/chapter'
import type { StoryProject } from '@/types/project'
import type { StudioView } from '@/types/studio'

const props = withDefaults(defineProps<{
  collapsed: boolean
  busy: boolean
  planBusy?: boolean
  hasProject?: boolean
  activeView: StudioView
  projects: StoryProject[]
  activeProjectId: string | null
  sessionsByProject: Record<string, VibeConversationHistoryEntry[]>
  creationSessions: VibeConversationHistoryEntry[]
  activeSessionId: string | null
  chapters: Chapter[]
  activeChapterId: string | null
}>(), {
  hasProject: true,
})

const emit = defineEmits<{
  openView: [view: StudioView]
  openChapter: [id: string]
  planChapter: [id: string]
  selectSession: [projectId: string | null, sessionId: string]
  createSession: [projectId: string | null]
  removeSession: [projectId: string | null, sessionId: string]
  openBatch: []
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
    class="flex h-full min-h-0 shrink-0 flex-col overflow-hidden bg-transparent transition-[width] duration-200"
    :class="props.collapsed ? 'w-[56px]' : 'w-[228px]'"
  >
    <template v-if="!props.collapsed">
      <div class="flex items-center gap-0.5 px-2 pt-2">
        <button
          type="button"
          class="flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-1.5 text-meta font-medium transition-colors"
          :class="!props.hasProject || tab === 'sessions' ? 'bg-surface-1 text-text-primary' : 'text-text-secondary hover:bg-surface-1/60 hover:text-text-primary'"
          @click="tab = 'sessions'; emit('openView', 'agent')"
        >
          <MessageSquare :size="12" class="shrink-0" />
          <span class="truncate">{{ tr('Chats') }}</span>
        </button>
        <button
          type="button"
          :disabled="!props.hasProject"
          class="flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-1.5 text-meta font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45"
          :class="props.hasProject && tab === 'chapters' ? 'bg-surface-1 text-text-primary' : 'text-text-secondary hover:bg-surface-1/60 hover:text-text-primary disabled:hover:bg-transparent disabled:hover:text-text-secondary'"
          @click="tab = 'chapters'"
        >
          <List :size="12" class="shrink-0" />
          <span class="truncate">{{ tr('Chapters') }}</span>
        </button>
      </div>

      <AgentSessionList
        v-if="!props.hasProject || tab === 'sessions'"
        :projects="props.projects"
        :active-project-id="props.activeProjectId"
        :sessions-by-project="props.sessionsByProject"
        :creation-sessions="props.creationSessions"
        :active-id="props.activeSessionId"
        @select="(projectId, sessionId) => emit('selectSession', projectId, sessionId)"
        @create="projectId => emit('createSession', projectId)"
        @remove="(projectId, sessionId) => emit('removeSession', projectId, sessionId)"
      />
      <template v-else>
        <div class="space-y-0.5 px-2 pt-2">
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-ios px-3 py-1.5 text-left text-caption transition-colors"
            :class="props.activeView === 'story' ? 'bg-surface-1 font-medium text-text-primary shadow-ios-pill' : 'text-text-secondary hover:bg-surface-1/60 hover:text-text-primary'"
            @click="emit('openView', 'story')"
          >
            <BookOpen :size="14" class="shrink-0" />
            <span class="truncate">{{ tr('Story bible') }}</span>
          </button>
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-ios px-3 py-1.5 text-left text-caption transition-colors"
            :class="props.activeView === 'elements' ? 'bg-surface-1 font-medium text-text-primary shadow-ios-pill' : 'text-text-secondary hover:bg-surface-1/60 hover:text-text-primary'"
            @click="emit('openView', 'elements')"
          >
            <Shapes :size="14" class="shrink-0" />
            <span class="truncate">{{ tr('Elements') }}</span>
          </button>
        </div>
        <div class="mx-3 my-1.5 border-t border-[var(--app-border-hairline)]" />
        <ChapterList
          :chapters="props.chapters"
          :active-chapter-id="props.activeView === 'write' ? props.activeChapterId : null"
          :busy="props.planBusy"
          show-plan
          @open="emit('openChapter', $event)"
          @plan="emit('planChapter', $event)"
        />
        <div v-if="props.chapters.length" class="shrink-0 border-t border-[var(--app-border-hairline)] p-2">
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-ios px-2.5 py-1.5 text-caption text-text-secondary transition-colors hover:bg-surface-1 hover:text-text-primary"
            @click="emit('openBatch')"
          >
            <Layers :size="14" class="shrink-0" />
            <span>{{ tr('Batch') }}</span>
          </button>
        </div>
      </template>
    </template>

    <template v-else>
      <div class="flex flex-col items-center gap-1 overflow-y-auto px-2 py-2">
        <button
          type="button"
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors"
          :class="props.activeView === 'agent' ? 'bg-surface-1 text-accent shadow-ios-pill' : 'text-text-muted hover:bg-surface-2/60 hover:text-text-primary'"
          :title="tr('Agent')"
          @click="emit('openView', 'agent')"
        >
          <Bot :size="15" />
        </button>
        <button
          type="button"
          :disabled="!props.hasProject"
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-35"
          :class="props.hasProject && props.activeView === 'story' ? 'bg-surface-1 text-text-primary shadow-ios-pill' : 'text-text-muted hover:bg-surface-2/60 hover:text-text-primary disabled:hover:bg-transparent disabled:hover:text-text-muted'"
          :title="tr('Story bible')"
          @click="emit('openView', 'story')"
        >
          <BookOpen :size="14" />
        </button>
        <button
          type="button"
          :disabled="!props.hasProject"
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-35"
          :class="props.hasProject && props.activeView === 'elements' ? 'bg-surface-1 text-text-primary shadow-ios-pill' : 'text-text-muted hover:bg-surface-2/60 hover:text-text-primary disabled:hover:bg-transparent disabled:hover:text-text-muted'"
          :title="tr('Elements')"
          @click="emit('openView', 'elements')"
        >
          <Shapes :size="14" />
        </button>
        <template v-if="props.hasProject && chapterNumbers.length">
          <div class="my-1 w-5 border-t border-[var(--app-border-hairline)]" />
          <button
            v-for="chapter in chapterNumbers"
            :key="chapter.id"
            type="button"
            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-meta font-medium transition-colors"
            :class="props.activeView === 'write' && chapter.id === props.activeChapterId ? 'bg-surface-1 text-text-primary shadow-ios-pill' : 'text-text-muted hover:bg-surface-2/60 hover:text-text-primary'"
            :title="chapter.title"
            @click="emit('openChapter', chapter.id)"
          >
            {{ chapter.index + 1 }}
          </button>
        </template>
      </div>
    </template>
  </aside>
</template>
