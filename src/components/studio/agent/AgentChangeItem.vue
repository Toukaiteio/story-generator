<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, ChevronDown, ChevronRight, FileDiff, X } from 'lucide-vue-next'
import { buildTextDiff } from '@/app'
import type { ProposalLogEntry } from '@/composables/useStudioAgent'
import { translatePhrase } from '@/i18n'

const props = defineProps<{
  entry: ProposalLogEntry
}>()

const emit = defineEmits<{
  accept: []
  decline: []
}>()

const tr = translatePhrase
const expanded = ref(props.entry.status === 'pending')

const diff = computed(() => buildTextDiff(props.entry.before, props.entry.after))
const statusLabel = computed(() => {
  if (props.entry.status === 'accepted') return tr('Accepted')
  if (props.entry.status === 'declined') return tr('Declined')
  if (props.entry.status === 'failed') return tr('Failed')
  return tr('Pending')
})
</script>

<template>
  <div class="overflow-hidden rounded-ios border border-line bg-surface-1">
    <button
      type="button"
      class="flex w-full items-center gap-2 px-2.5 py-2 text-left"
      @click="expanded = !expanded"
    >
      <FileDiff :size="14" class="shrink-0 text-accent" />
      <span class="min-w-0 flex-1 truncate text-meta font-medium text-text-primary">{{ tr(props.entry.label) }}</span>
      <span
        class="shrink-0 rounded-full px-2 py-0.5 text-meta"
        :class="props.entry.status === 'accepted'
          ? 'bg-success-subtle text-success'
          : props.entry.status === 'declined' || props.entry.status === 'failed'
            ? 'bg-danger-subtle text-danger'
            : 'bg-accent-subtle text-accent'"
      >
        {{ statusLabel }}
      </span>
      <ChevronDown v-if="expanded" :size="13" class="shrink-0 text-text-muted" />
      <ChevronRight v-else :size="13" class="shrink-0 text-text-muted" />
    </button>

    <div v-if="expanded" class="border-t border-line">
      <p v-if="props.entry.error" class="whitespace-pre-wrap break-words border-b border-line bg-danger-subtle/40 px-2.5 py-1.5 text-meta leading-snug text-danger">
        {{ props.entry.error }}
      </p>
      <div class="flex items-center gap-2 border-b border-line px-2.5 py-1 text-meta text-text-muted">
        <span v-if="diff.removedChars" class="text-danger">-{{ diff.removedChars }}</span>
        <span v-if="diff.addedChars" class="text-success">+{{ diff.addedChars }}</span>
        <span v-if="!diff.hasChanges">{{ tr('No text changes') }}</span>
      </div>
      <div class="custom-scrollbar max-h-[220px] overflow-y-auto px-2.5 py-2 font-mono text-meta leading-relaxed">
        <span
          v-for="(segment, index) in diff.segments"
          :key="index"
          :class="segment.type === 'remove'
            ? 'bg-danger-subtle/60 text-danger'
            : segment.type === 'add'
              ? 'bg-success-subtle/60 text-success'
              : 'text-text-secondary'"
        >{{ segment.text }}</span>
      </div>

      <div v-if="props.entry.status === 'pending'" class="flex items-center justify-end gap-1.5 border-t border-line px-2.5 py-1.5">
        <button
          type="button"
          class="flex h-7 items-center gap-1 rounded-full border border-line px-2.5 text-meta text-text-secondary"
          @click="emit('decline')"
        >
          <X :size="12" />{{ tr('Decline') }}
        </button>
        <button
          type="button"
          class="flex h-7 items-center gap-1 rounded-full bg-accent px-2.5 text-meta text-text-inverse"
          @click="emit('accept')"
        >
          <Check :size="12" />{{ tr('Accept') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.custom-scrollbar::-webkit-scrollbar {
  width: 4px;
}

.custom-scrollbar::-webkit-scrollbar-thumb {
  background: rgba(60, 60, 67, 0.22);
  border-radius: 999px;
}
</style>
