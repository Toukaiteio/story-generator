<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  CircleStop,
  FileText,
  ListChecks,
  Loader2,
  MessageSquare,
  Pencil,
  Sparkles,
  Wrench,
} from 'lucide-vue-next'
import type { ToolCallStatusItem } from '@/components/ui/ToolCallStatus.vue'
import type { AgentProposalEntry, AgentWorkBlock } from '@/composables/useStudioAgent'
import AgentProposalCard from './AgentProposalCard.vue'
import { resolveWorkTimeline, TOOL_VERBS, type TimelineRow, type ToolRowKind } from './toolRows'
import { i18n, translatePhrase } from '@/i18n'

const props = defineProps<{
  blocks?: AgentWorkBlock[]
  /** Legacy transcripts only stored tool rows; render them as a flat timeline. */
  items?: ToolCallStatusItem[]
  proposals?: AgentProposalEntry[]
  /** Pre-resolved rows for one contiguous work segment in an interleaved turn. */
  rows?: TimelineRow[]
  startedAt?: number
  endedAt?: number
  live?: boolean
  /** True when rendering one intermediate work segment inside an interleaved turn. */
  segment?: boolean
}>()

const emit = defineEmits<{
  acceptProposal: [id: string]
  declineProposal: [id: string]
}>()

const tr = translatePhrase
const open = ref(true)

const ICONS: Record<ToolRowKind, any> = {
  read: FileText,
  propose: Pencil,
  write: Pencil,
  ask: MessageSquare,
  run: Wrench,
  plan: ListChecks,
}

const rows = computed(() =>
  (props.rows ?? resolveWorkTimeline(props.blocks, props.items, props.proposals, { live: props.live }).rows)
    .filter(row => row.type !== 'content'),
)

const toolRows = computed(() => rows.value.flatMap(row =>
  row.type === 'tool' || row.type === 'proposal' ? [row.tool] : [],
))
const readCount = computed(() => toolRows.value.filter(row => row.kind === 'read').length)
const actionCount = computed(() => toolRows.value.length - readCount.value)
const failureCount = computed(() => rows.value.filter(row =>
  (row.type === 'tool' && row.tool.status === 'error')
  || (row.type === 'proposal' && (row.proposal?.status === 'failed' || row.tool.status === 'error')),
).length)
const pendingCount = computed(() => rows.value.filter(row =>
  row.type === 'proposal' && row.proposal?.status === 'pending',
).length)

const summary = computed(() => {
  if (readCount.value && actionCount.value) {
    return tr('Reviewed {reads} items, ran {edits} actions')
      .replace('{reads}', String(readCount.value))
      .replace('{edits}', String(actionCount.value))
  }
  if (readCount.value) return tr('Reviewed {reads} items').replace('{reads}', String(readCount.value))
  return tr('Ran {edits} actions').replace('{edits}', String(actionCount.value))
})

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
  if (typeof props.startedAt === 'number' && typeof props.endedAt === 'number' && props.endedAt >= props.startedAt) {
    return formatDuration(props.endedAt - props.startedAt)
  }
  const blocks = props.blocks ?? []
  const starts = blocks.map(block => block.startedAt).filter((value): value is number => typeof value === 'number')
  const ends = blocks.map(block => block.endedAt).filter((value): value is number => typeof value === 'number')
  if (!starts.length || !ends.length) return ''
  return formatDuration(Math.max(...ends) - Math.min(...starts))
})

const durationLabel = computed(() => {
  if (!duration.value || props.live) return ''
  return props.segment
    ? duration.value
    : tr('Worked {duration}').replace('{duration}', duration.value)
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
      v-if="toolRows.length"
      type="button"
      class="inline-flex max-w-full items-center gap-1 py-0.5 text-meta font-medium text-text-muted hover:text-text-secondary"
      @click="open = !open"
    >
      <ChevronDown v-if="open" :size="12" class="shrink-0" />
      <ChevronRight v-else :size="12" class="shrink-0" />
      <span v-if="durationLabel" class="shrink-0">{{ durationLabel }}</span>
      <span v-if="durationLabel" class="shrink-0 text-text-muted/60">·</span>
      <span class="truncate">{{ summary }}</span>
      <span v-if="!open && pendingCount" class="shrink-0 text-accent">· {{ tr('{count} pending').replace('{count}', String(pendingCount)) }}</span>
      <span v-if="failureCount" class="shrink-0 text-danger">· {{ tr('{count} failed').replace('{count}', String(failureCount)) }}</span>
    </button>

    <div v-if="!toolRows.length || open" :class="toolRows.length ? 'mt-0.5' : ''">
      <template v-for="row in rows" :key="row.id">
        <details v-if="row.type === 'thinking'" class="group min-w-0">
          <summary class="flex h-6 cursor-pointer list-none items-center gap-1.5 pl-1 text-meta text-text-muted hover:text-text-secondary [&::-webkit-details-marker]:hidden">
            <Sparkles :size="13" class="shrink-0" />
            <span class="shrink-0">{{ thinkingLabel(row.block) }}</span>
            <ChevronRight :size="11" class="ml-auto shrink-0 transition-transform group-open:rotate-90" />
          </summary>
          <p
            v-if="row.block.text"
            class="custom-scrollbar mb-1.5 ml-3 max-h-[220px] overflow-y-auto whitespace-pre-wrap break-words border-l border-[var(--app-border-hairline)] pl-3 text-meta leading-relaxed text-text-muted/85"
          >{{ row.block.text }}</p>
        </details>

        <AgentProposalCard
          v-else-if="row.type === 'proposal'"
          :tool="row.tool"
          :proposal="row.proposal"
          @accept="row.proposal && emit('acceptProposal', row.proposal.id)"
          @decline="row.proposal && emit('declineProposal', row.proposal.id)"
        />

        <div v-else-if="row.type === 'tool'" class="min-w-0">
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
            class="mb-1 ml-6 whitespace-pre-wrap break-words text-[11px] leading-snug sm:ml-[72px]"
            :class="row.tool.status === 'error' ? 'text-danger' : 'text-text-muted'"
          >
            {{ row.tool.message }}
          </p>
        </div>
      </template>
    </div>
  </div>
</template>
