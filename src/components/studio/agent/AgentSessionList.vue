<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { FolderClosed, FolderOpen, MessageSquare, Plus, Trash2 } from 'lucide-vue-next'
import SearchField from '@/components/ui/SearchField.vue'
import type { VibeConversationHistoryEntry } from '@/app'
import type { StoryProject } from '@/types/project'
import { i18n, translatePhrase } from '@/i18n'

const props = defineProps<{
  projects: StoryProject[]
  activeProjectId: string | null
  sessionsByProject: Record<string, VibeConversationHistoryEntry[]>
  creationSessions: VibeConversationHistoryEntry[]
  activeId: string | null
}>()

const emit = defineEmits<{
  select: [projectId: string | null, sessionId: string]
  create: [projectId: string | null]
  remove: [projectId: string | null, sessionId: string]
}>()

const tr = translatePhrase
const query = ref('')
const collapsed = reactive<Record<string, boolean>>({})

watch(() => props.activeProjectId, id => {
  if (id) collapsed[id] = false
}, { immediate: true })

const needle = computed(() => query.value.trim().toLowerCase())

const visibleCreationSessions = computed(() => {
  const nonEmpty = props.creationSessions.filter(entry => entry.messageCount > 0 || (!props.activeProjectId && entry.id === props.activeId))
  if (!needle.value) return nonEmpty
  return nonEmpty.filter(entry =>
    (entry.topic || tr('New story')).toLowerCase().includes(needle.value),
  )
})

const visibleGroups = computed(() => {
  const groups = props.projects.map(project => {
    const allSessions = (props.sessionsByProject[project.id] ?? []).filter(entry =>
      entry.messageCount > 0 || (project.id === props.activeProjectId && entry.id === props.activeId),
    )
    const projectMatches = !needle.value || project.name.toLowerCase().includes(needle.value)
    const filteredSessions = !needle.value || projectMatches
      ? allSessions
      : allSessions.filter(entry => (entry.topic || tr('New chat')).toLowerCase().includes(needle.value))
    return {
      project,
      sessions: filteredSessions,
      visible: !needle.value || projectMatches || filteredSessions.length > 0,
    }
  })
  return groups.filter(group => group.visible)
})

function isExpanded(projectId: string): boolean {
  if (needle.value) return true
  return !collapsed[projectId]
}

function toggleGroup(projectId: string) {
  collapsed[projectId] = isExpanded(projectId)
}

function topic(entry: VibeConversationHistoryEntry, fallbackKey = 'New chat'): string {
  return entry.topic?.trim() || tr(fallbackKey)
}

function formatRelativeAge(iso: string): string {
  const diffMs = Math.max(0, Date.now() - Date.parse(iso || ''))
  if (!Number.isFinite(diffMs)) return ''
  const minutes = Math.floor(diffMs / 60_000)
  const zh = i18n.global.locale.value === 'zh'
  if (minutes < 1) return zh ? '刚刚' : 'now'
  if (minutes < 60) return zh ? `${minutes}分` : `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return zh ? `${hours}时` : `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 30) return zh ? `${days}天` : `${days}d`
  const months = Math.floor(days / 30)
  return zh ? `${months}月` : `${months}mo`
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
    <div class="flex items-center justify-between px-2.5 pb-1 pt-2">
      <span class="text-meta font-semibold text-text-secondary">{{ tr('Projects') }}</span>
      <button
        type="button"
        class="flex h-6 w-6 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-1 hover:text-text-primary"
        :title="tr('New story')"
        :aria-label="tr('New story')"
        @click="emit('create', null)"
      >
        <Plus :size="14" />
      </button>
    </div>

    <div class="px-2.5 pb-2 pt-0.5">
      <SearchField v-model="query" :placeholder="tr('Search conversations')" />
    </div>

    <div class="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3 pt-0.5">
      <button
        v-if="!needle || tr('New story').toLowerCase().includes(needle)"
        type="button"
        class="flex h-7 w-full items-center gap-1.5 rounded-ios px-2 text-left transition-colors"
        :class="!props.activeProjectId && !props.activeId ? 'bg-surface-1 font-medium text-text-primary shadow-ios-pill' : 'text-text-secondary hover:bg-surface-1/60 hover:text-text-primary'"
        @click="emit('create', null)"
      >
        <Plus :size="13" class="shrink-0 text-accent" />
        <span class="min-w-0 flex-1 truncate text-caption">{{ tr('New story') }}</span>
      </button>

      <div v-if="visibleCreationSessions.length" class="tree-rail mb-1">
        <div class="space-y-0.5">
          <div
            v-for="entry in visibleCreationSessions"
            :key="`creation-${entry.id}`"
            class="group flex h-7 items-center gap-1.5 rounded-ios px-2 transition-colors"
            :class="!props.activeProjectId && entry.id === props.activeId ? 'bg-surface-1 shadow-ios-pill' : 'hover:bg-surface-1/60'"
          >
            <MessageSquare :size="13" class="shrink-0 text-accent" />
            <button
              type="button"
              class="min-w-0 flex-1 truncate text-left text-caption"
              :class="!props.activeProjectId && entry.id === props.activeId ? 'font-medium text-text-primary' : 'text-text-secondary'"
              :title="topic(entry, 'New story')"
              @click="emit('select', null, entry.id)"
            >
              {{ topic(entry, 'New story') }}
            </button>
            <span class="shrink-0 text-[11px] tabular-nums text-text-muted group-hover:hidden">
              {{ formatRelativeAge(entry.updatedAt) }}
            </span>
            <button
              type="button"
              class="hidden h-5 w-5 shrink-0 items-center justify-center rounded-full text-text-muted hover:text-danger group-hover:flex"
              :aria-label="tr('Delete')"
              @click.stop="emit('remove', null, entry.id)"
            >
              <Trash2 :size="12" />
            </button>
          </div>
        </div>
      </div>

      <p
        v-if="!visibleGroups.length && !visibleCreationSessions.length && (!needle || !tr('New story').toLowerCase().includes(needle))"
        class="px-2 py-4 text-center text-meta text-text-muted"
      >
        {{ needle ? tr('No matching conversations') : tr('No projects yet') }}
      </p>

      <div v-for="group in visibleGroups" :key="group.project.id" class="space-y-0.5">
        <div
          class="group flex h-7 items-center gap-1.5 rounded-ios px-2 transition-colors hover:bg-surface-1/60"
          :class="group.project.id === props.activeProjectId && (!props.activeId || !isExpanded(group.project.id)) ? 'bg-surface-1/80' : ''"
        >
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            @click="toggleGroup(group.project.id)"
          >
            <FolderOpen
              v-if="isExpanded(group.project.id)"
              :size="14"
              class="shrink-0"
              :class="group.project.id === props.activeProjectId ? 'text-accent' : 'text-text-muted'"
            />
            <FolderClosed
              v-else
              :size="14"
              class="shrink-0"
              :class="group.project.id === props.activeProjectId ? 'text-accent' : 'text-text-muted'"
            />
            <span
              class="min-w-0 flex-1 truncate text-caption font-medium"
              :class="group.project.id === props.activeProjectId ? 'text-text-primary' : 'text-text-secondary'"
            >
              {{ group.project.name }}
            </span>
          </button>
          <button
            type="button"
            class="flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-muted opacity-0 transition-opacity hover:bg-surface-2 hover:text-text-primary group-hover:opacity-100"
            :title="tr('New chat')"
            :aria-label="tr('New chat')"
            @click.stop="emit('create', group.project.id)"
          >
            <Plus :size="13" />
          </button>
        </div>

        <p v-if="isExpanded(group.project.id) && !group.sessions.length" class="px-2 py-1 text-[11px] text-text-muted">
          {{ tr('No conversations yet') }}
        </p>
        <div v-if="isExpanded(group.project.id) && group.sessions.length" class="tree-rail">
          <div class="space-y-0.5">
            <div
              v-for="entry in group.sessions"
              :key="entry.id"
              class="group flex h-7 items-center gap-1.5 rounded-ios px-2 transition-colors"
              :class="group.project.id === props.activeProjectId && entry.id === props.activeId ? 'bg-surface-1 shadow-ios-pill' : 'hover:bg-surface-1/60'"
            >
              <MessageSquare
                :size="12"
                class="shrink-0"
                :class="group.project.id === props.activeProjectId && entry.id === props.activeId ? 'text-accent' : 'text-text-muted'"
              />
              <button
                type="button"
                class="min-w-0 flex-1 truncate text-left text-caption"
                :class="group.project.id === props.activeProjectId && entry.id === props.activeId ? 'font-medium text-text-primary' : 'text-text-secondary'"
                :title="topic(entry)"
                @click="emit('select', group.project.id, entry.id)"
              >
                {{ topic(entry) }}
              </button>
              <span class="shrink-0 text-[11px] tabular-nums text-text-muted group-hover:hidden">
                {{ formatRelativeAge(entry.updatedAt) }}
              </span>
              <button
                type="button"
                class="hidden h-5 w-5 shrink-0 items-center justify-center rounded-full text-text-muted hover:text-danger group-hover:flex"
                :aria-label="tr('Delete')"
                @click.stop="emit('remove', group.project.id, entry.id)"
              >
                <Trash2 :size="12" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tree-rail {
  position: relative;
  margin-left: 15px;
  padding-left: 12px;
}

.tree-rail::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 14px;
  width: 9px;
  border-left: 1px solid var(--app-border-default);
  border-bottom: 1px solid var(--app-border-default);
  border-bottom-left-radius: 7px;
  pointer-events: none;
}
</style>
