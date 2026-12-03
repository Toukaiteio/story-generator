<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  CircleStop,
  FileText,
  Loader2,
  MessageSquare,
  Pencil,
  Sparkles,
  Wrench,
} from 'lucide-vue-next'
import type { ToolCallStatusItem } from '@/components/ui/ToolCallStatus.vue'
import type { AgentWorkBlock } from '@/composables/useStudioAgent'
import { TOOL_VERBS, toToolRow, type ToolRow, type ToolRowKind } from './toolRows'
import { i18n, translatePhrase } from '@/i18n'

const props = defineProps<{
  blocks?: AgentWorkBlock[]
  /** Legacy transcripts only stored tool rows; render them as a flat timeline. */
  items?: ToolCallStatusItem[]
}>()

const tr = translatePhrase
const open = ref(true)

const ICONS: Record<ToolRowKind, any> = {
  read: FileText,
  propose: Pencil,
  write: Pencil,
  ask: MessageSquare,
  run: Wrench,
}

type TimelineRow =
  | { id: string; type: 'thinking'; block: AgentWorkBlock }
  | { id: string; type: 'tool'; tool: ToolRow }

const rows = computed<TimelineRow[]>(() => {
  if (props.blocks?.length) {
    return props.blocks.map(block => block.type === 'thinking'
      ? { id: block.id, type: 'thinking' as const, block }
      : {
          id: block.id,
          type: 'tool' as const,
          tool: toToolRow({
            id: block.toolId ?? block.id,
            name: block.name ?? '',
            status: block.status ?? 'success',
            detail: block.detail,
          }),
        })
  }
  return (props.items ?? []).map(item => ({ id: item.id, type: 'tool' as const, tool: toToolRow(item) }))
})

const toolRows = computed(() => rows.value.flatMap(row => row.type === 'tool' ? [row.tool] : []))
const readCount = computed(() => toolRows.value.filter(row => row.kind === 'read').length)
const actionCount = computed(() => toolRows.value.length - readCount.value)
const failureCount = computed(() => toolRows.value.filter(row => row.status === 'error').length)

const summary = computed(() => tr('Reviewed {reads} items, ran {edits} actions')
  .replace('{reads}', String(readCount.value))
  .replace('{edits}', String(actionCount.value)))

function formatDuration(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  if (i18n.global.locale.value === 'zh') {
    return minutes ? `${minutes} 分 ${seconds} 秒` : `${seconds} 秒`
  }
  return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`
}

const duration = computed(() => {
  const blocks = props.blocks ?? []
  const starts = blocks.map(block => block.startedAt).filter((value): value is number => typeof value === 'number')
  const ends = blocks.map(block => block.endedAt).filter((value): value is number => typeof value === 'number')
  if (!starts.length || !ends.length) return ''
  return formatDuration(Math.max(...ends) - Math.min(...starts))
})

function thinkingLabel(block: AgentWorkBlock) {
  if (!block.endedAt) return tr('Thinking')
  const ms = block.startedAt ? block.endedAt - block.startedAt : 0
  return ms > 0 ? `${tr('Thought')} · ${formatDuration(ms)}` : tr('Thought')
}
</script>

<template>
  <div v-if="rows.length" class="min-w-0">
    <button
      type="button"
      class="flex w-full min-w-0 items-center gap-1 py-0.5 text-meta font-medium text-text-muted hover:text-text-secondary"
      @click="open = !open"
    >
      <ChevronDown v-if="open" :size="12" class="shrink-0" />
      <ChevronRight v-else :size="12" class="shrink-0" />
      <span v-if="duration" class="shrink-0">{{ tr('Worked {duration}').replace('{duration}', duration) }}</span>
      <span v-if="duration" class="shrink-0 text-text-muted/60">·</span>
      <span class="truncate">{{ summary }}</span>
      <span v-if="failureCount" class="shrink-0 text-danger">· {{ tr('{count} failed').replace('{count}', String(failureCount)) }}</span>
    </button>

    <div v-if="open" class="mt-0.5">
      <template v-for="row in rows" :key="row.id">
        <details v-if="row.type === 'thinking'" class="group min-w-0">
          <summary class="flex h-6 cursor-pointer list-none items-center gap-1.5 pl-1 text-meta text-text-muted hover:text-text-secondary [&::-webkit-details-marker]:hidden">
            <Sparkles :size="13" class="shrink-0" />
            <span class="shrink-0">{{ thinkingLabel(row.block) }}</span>
            <ChevronRight :size="11" class="ml-auto shrink-0 transition-transform group-open:rotate-90" />
          </summary>
          <p
            v-if="row.block.text"
            class="custom-scrollbar mb-1 ml-[76px] max-h-[220px] overflow-y-auto whitespace-pre-wrap break-words text-[11px] leading-snug text-text-muted/80"
          >{{ row.block.text }}</p>
        </details>

        <div v-else class="min-w-0">
          <div
            class="flex h-6 min-w-0 items-center gap-1.5 pl-1 text-meta"
            :title="row.tool.status === 'error' || row.tool.status === 'warning' || row.tool.status === 'cancelled' ? row.tool.message || row.tool.detail : undefined"
          >
            <CircleStop v-if="row.tool.status === 'cancelled'" :size="13" class="shrink-0 text-text-muted" />
            <component
              v-else
              :is="ICONS[row.tool.kind]"
              :size="13"
              class="shrink-0"
              :class="row.tool.status === 'error' ? 'text-danger' : 'text-text-muted'"
            />
            <span class="w-[64px] shrink-0 text-text-muted">{{ row.tool.status === 'cancelled' ? tr('Stopped') : tr(TOOL_VERBS[row.tool.kind]) }}</span>
            <span class="min-w-0 flex-1 truncate text-text-secondary">{{ tr(row.tool.object) }}</span>
            <Loader2 v-if="row.tool.status === 'running' || row.tool.status === 'pending'" :size="11" class="shrink-0 animate-spin text-accent" />
            <AlertTriangle v-else-if="row.tool.status === 'error' || row.tool.status === 'warning'" :size="11" class="shrink-0 text-danger" />
          </div>
          <p
            v-if="row.tool.message && (row.tool.status === 'error' || row.tool.status === 'cancelled')"
            class="mb-1 ml-[76px] whitespace-pre-wrap break-words text-[11px] leading-snug"
            :class="row.tool.status === 'error' ? 'text-danger' : 'text-text-muted'"
          >
            {{ row.tool.message }}
          </p>
        </div>
      </template>
    </div>
  </div>
</template>
