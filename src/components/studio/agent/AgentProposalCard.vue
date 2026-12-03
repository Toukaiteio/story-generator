<script setup lang="ts">
import { ref } from 'vue'
import { Check, FileDiff, X } from 'lucide-vue-next'
import type { AgentProposalEntry } from '@/composables/useStudioAgent'
import { translatePhrase } from '@/i18n'

const props = defineProps<{ proposal: AgentProposalEntry }>()
const emit = defineEmits<{
  accept: []
  decline: []
}>()

const tr = translatePhrase
const expanded = ref(false)
const preview = ref(props.proposal.detail.slice(0, 600))

function statusLabel() {
  if (props.proposal.status === 'accepted') return tr('Accepted')
  if (props.proposal.status === 'declined') return tr('Declined')
  if (props.proposal.status === 'failed') return tr('Failed')
  return tr('Pending')
}
</script>

<template>
  <div class="overflow-hidden rounded-ios border border-line bg-surface-1">
    <div class="flex items-start gap-2 px-2.5 py-2">
      <FileDiff :size="14" class="mt-0.5 shrink-0 text-accent" />
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2">
          <p class="min-w-0 flex-1 truncate text-meta font-medium text-text-primary">{{ tr('Proposed change') }} · {{ tr(props.proposal.label) }}</p>
          <span
            class="shrink-0 rounded-full px-1.5 py-0.5 text-[11px]"
            :class="props.proposal.status === 'accepted'
              ? 'bg-success-subtle text-success'
              : props.proposal.status === 'declined' || props.proposal.status === 'failed'
                ? 'bg-danger-subtle text-danger'
                : 'bg-accent-subtle text-accent'"
          >{{ statusLabel() }}</span>
        </div>
        <p
          class="mt-0.5 whitespace-pre-wrap break-words text-meta leading-snug text-text-secondary"
          :class="expanded ? '' : 'line-clamp-2'"
        >
          {{ preview }}
        </p>
        <p v-if="props.proposal.error" class="mt-1 whitespace-pre-wrap break-words text-meta leading-snug text-danger">
          {{ props.proposal.error }}
        </p>
        <button
          v-if="props.proposal.detail.length > preview.length"
          type="button"
          class="mt-0.5 text-meta text-accent"
          @click="expanded = !expanded"
        >
          {{ expanded ? tr('Show less') : tr('Show more') }}
        </button>
      </div>
    </div>
    <div
      v-if="props.proposal.status === 'pending'"
      class="flex items-center justify-end gap-1.5 border-t border-line px-2.5 py-1.5"
    >
      <button type="button" class="capsule h-7 px-2.5 text-meta" @click="emit('decline')">
        <X :size="13" class="mr-1" />{{ tr('Decline change') }}
      </button>
      <button type="button" class="app-key-action h-7 px-2.5 text-meta" @click="emit('accept')">
        <Check :size="13" class="mr-1" />{{ tr('Accept change') }}
      </button>
    </div>
  </div>
</template>
