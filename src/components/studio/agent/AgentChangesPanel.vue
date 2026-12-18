<script setup lang="ts">
import { computed, reactive } from 'vue'
import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileDiff,
  Layers3,
  List,
  Users,
} from 'lucide-vue-next'
import AgentChangeItem from './AgentChangeItem.vue'
import { groupChangesByEntity, type ChangeGroupKey, type ChangeViewTarget } from './changeGroups'
import type { ProposalLogEntry } from '@/composables/useStudioAgent'
import { translatePhrase } from '@/i18n'

const props = defineProps<{
  entries: ProposalLogEntry[]
  pendingId: string | null
}>()

const emit = defineEmits<{
  accept: [id: string]
  decline: [id: string]
  openView: [view: ChangeViewTarget]
}>()

const tr = translatePhrase
const collapsed = reactive<Record<ChangeGroupKey, boolean>>({
  bible: false,
  chapters: false,
  characters: false,
  elements: false,
})

const GROUP_ICONS: Record<ChangeGroupKey, any> = {
  bible: BookOpen,
  chapters: List,
  characters: Users,
  elements: Layers3,
}

const summary = computed(() => groupChangesByEntity(props.entries))

function acceptAll() {
  for (const id of summary.value.pendingIds) emit('accept', id)
}

function declineAll() {
  for (const id of summary.value.pendingIds) emit('decline', id)
}
</script>

<template>
  <div class="px-2 py-1.5">
    <div
      v-if="!props.entries.length"
      class="flex flex-col items-center gap-2 px-4 py-10 text-center text-meta text-text-muted"
    >
      <FileDiff :size="20" class="text-text-muted/60" />
      <p>{{ tr('No changes yet') }}</p>
    </div>

    <template v-else>
      <div class="mb-1.5 flex items-center justify-between gap-2 border-b border-[var(--app-border-hairline)] px-2 pb-1.5 text-[11px] text-text-muted">
        <div class="flex min-w-0 items-center gap-1.5">
          <span class="truncate">{{ tr('{count} changes').replace('{count}', String(summary.totalItems)) }}</span>
          <span v-if="summary.totalAdded" class="tabular-nums text-success/85">+{{ summary.totalAdded }}</span>
          <span v-if="summary.totalRemoved" class="tabular-nums text-danger/85">-{{ summary.totalRemoved }}</span>
        </div>
        <div v-if="summary.pendingIds.length > 1" class="flex shrink-0 items-center gap-1">
          <button
            type="button"
            class="rounded-full bg-surface-2/80 px-2 py-0.5 text-[11px] text-text-secondary hover:bg-surface-2 hover:text-text-primary"
            @click="declineAll"
          >
            {{ tr('Decline all') }}
          </button>
          <button
            type="button"
            class="app-key-action h-5 px-2 text-[11px]"
            @click="acceptAll"
          >
            {{ tr('Accept all') }}
          </button>
        </div>
      </div>

      <div class="space-y-2">
        <section v-for="group in summary.groups" :key="group.key">
          <div class="flex items-center gap-1 px-1.5 py-0.5">
            <button
              type="button"
              class="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] font-medium text-text-muted hover:text-text-primary"
              @click="collapsed[group.key] = !collapsed[group.key]"
            >
              <ChevronRight v-if="collapsed[group.key]" :size="11" class="shrink-0" />
              <ChevronDown v-else :size="11" class="shrink-0" />
              <component :is="GROUP_ICONS[group.key]" :size="12" class="shrink-0" />
              <span class="truncate">{{ group.label }}</span>
              <span class="shrink-0 tabular-nums text-text-muted/70">{{ group.items.length }}</span>
            </button>
            <button
              type="button"
              class="flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-muted transition-colors hover:bg-surface-1 hover:text-text-primary"
              :aria-label="tr('Open')"
              :title="tr('Open')"
              @click="emit('openView', group.view)"
            >
              <ArrowUpRight :size="12" />
            </button>
          </div>

          <div v-if="!collapsed[group.key]" class="mt-0.5 space-y-0.5">
            <AgentChangeItem
              v-for="item in group.items"
              :key="item.key"
              :item="item"
              @accept="emit('accept', $event)"
              @decline="emit('decline', $event)"
            />
          </div>
        </section>
      </div>
    </template>
  </div>
</template>
