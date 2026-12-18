<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, CircleStop, Loader2, Pencil, X } from 'lucide-vue-next'
import type { AgentProposalEntry } from '@/composables/useStudioAgent'
import { proposalSummary, proposalTargetObject, TOOL_VERBS, type ToolRow } from './toolRows'
import { translatePhrase } from '@/i18n'

type ProposalRowState = 'running' | 'pending' | 'accepted' | 'declined' | 'failed' | 'cancelled' | 'done'

const props = defineProps<{
  tool?: ToolRow
  proposal?: AgentProposalEntry
}>()

const emit = defineEmits<{
  accept: []
  decline: []
}>()

const tr = translatePhrase
const expanded = ref(false)

const state = computed<ProposalRowState>(() => {
  if (props.proposal) {
    if (props.proposal.status === 'pending') return 'pending'
    if (props.proposal.status === 'accepted') return 'accepted'
    if (props.proposal.status === 'declined') return 'declined'
    if (props.proposal.status === 'failed') return 'failed'
  }
  const status = props.tool?.status
  if (status === 'running' || status === 'pending') return 'running'
  if (status === 'error' || status === 'warning') return 'failed'
  if (status === 'cancelled') return 'cancelled'
  return 'done'
})

const verb = computed(() => {
  if (state.value === 'cancelled') return tr('Stopped')
  if (props.tool) return tr(TOOL_VERBS[props.tool.kind])
  return tr(props.proposal?.proposal?.kind === 'set_chapter_content' ? 'Wrote' : 'Proposed')
})

const target = computed(() => {
  if (props.tool) return tr(props.tool.object)
  return props.proposal ? tr(proposalTargetObject(props.proposal)) : ''
})

const summary = computed(() => props.proposal ? proposalSummary(props.proposal) : '')
const detailText = computed(() => props.proposal?.detail.trim() || '')
const errorText = computed(() =>
  props.proposal?.error || (state.value === 'failed' || state.value === 'cancelled' ? props.tool?.message : undefined),
)
</script>

<template>
  <div class="min-w-0">
    <div
      class="flex h-6 min-w-0 items-center gap-1.5 pl-1 text-meta"
      :class="detailText ? 'cursor-pointer' : ''"
      :title="errorText || (summary ? `${target} · ${summary}` : target)"
      @click="detailText && (expanded = !expanded)"
    >
      <CircleStop v-if="state === 'cancelled'" :size="13" class="shrink-0 text-text-muted" />
      <Pencil
        v-else
        :size="13"
        class="shrink-0"
        :class="state === 'failed' ? 'text-danger' : state === 'pending' ? 'text-accent' : 'text-text-muted'"
      />
      <span class="w-auto shrink-0 text-text-muted sm:w-[60px]">{{ verb }}</span>
      <span class="min-w-0 flex-1 truncate">
        <span class="text-text-secondary">{{ target }}</span>
        <span v-if="summary" class="text-text-muted"> · {{ summary }}</span>
      </span>

      <Loader2 v-if="state === 'running'" :size="11" class="shrink-0 animate-spin text-accent" />
      <div v-else-if="state === 'pending'" class="flex shrink-0 items-center gap-1" @click.stop>
        <button
          type="button"
          class="inline-flex h-5 items-center gap-0.5 rounded-full bg-surface-2/80 px-2 text-[11px] font-medium text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
          @click="emit('decline')"
        >
          <X :size="10" />
          <span>{{ tr('Decline') }}</span>
        </button>
        <button
          type="button"
          class="app-key-action h-5 gap-0.5 px-2 text-[11px]"
          @click="emit('accept')"
        >
          <Check :size="10" />
          <span>{{ tr('Accept') }}</span>
        </button>
      </div>
      <span
        v-else-if="state === 'accepted'"
        class="inline-flex shrink-0 items-center gap-1 text-[11px] text-text-muted"
      >
        <span class="h-1.5 w-1.5 rounded-full bg-success/75" />
        <span>{{ tr('Accepted') }}</span>
      </span>
      <span
        v-else-if="state === 'declined'"
        class="inline-flex shrink-0 items-center gap-1 text-[11px] text-text-muted"
      >
        <span class="h-1.5 w-1.5 rounded-full bg-text-muted/45" />
        <span>{{ tr('Declined') }}</span>
      </span>
      <span
        v-else-if="state === 'failed'"
        class="inline-flex shrink-0 items-center gap-1 text-[11px] text-danger"
      >
        <span class="h-1.5 w-1.5 rounded-full bg-danger/80" />
        <span>{{ tr('Failed') }}</span>
      </span>
    </div>

    <p
      v-if="errorText"
      class="mb-1 ml-6 whitespace-pre-wrap break-words text-[11px] leading-snug sm:ml-[72px]"
      :class="state === 'cancelled' ? 'text-text-muted' : 'text-danger'"
    >
      {{ errorText }}
    </p>
    <p
      v-if="expanded && detailText"
      class="custom-scrollbar mb-1 ml-6 max-h-[180px] overflow-y-auto whitespace-pre-wrap break-words rounded-ios border border-[var(--app-border-faint)] bg-surface-2/50 px-2.5 py-1.5 text-[11px] leading-snug text-text-secondary sm:ml-[72px]"
    >
      {{ detailText }}
    </p>
  </div>
</template>
