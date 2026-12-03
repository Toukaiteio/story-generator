<script setup lang="ts">
import { computed } from 'vue'
import { FileDiff } from 'lucide-vue-next'
import AgentChangeItem from './AgentChangeItem.vue'
import type { ProposalLogEntry } from '@/composables/useStudioAgent'
import { translatePhrase } from '@/i18n'

const props = defineProps<{
  entries: ProposalLogEntry[]
  pendingId: string | null
}>()

const emit = defineEmits<{
  accept: [id: string]
  decline: [id: string]
}>()

const tr = translatePhrase
const ordered = computed(() => [...props.entries].reverse())
</script>

<template>
  <div class="space-y-1.5 p-2">
    <div
      v-if="!props.entries.length"
      class="flex flex-col items-center gap-2 px-4 py-10 text-center text-meta text-text-muted"
    >
      <FileDiff :size="20" class="text-text-muted/60" />
      <p>{{ tr('No changes yet') }}</p>
    </div>

    <AgentChangeItem
      v-for="entry in ordered"
      :key="entry.id"
      :entry="entry"
      @accept="emit('accept', entry.id)"
      @decline="emit('decline', entry.id)"
    />
  </div>
</template>
