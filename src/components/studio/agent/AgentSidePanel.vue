<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import AgentChangesPanel from './AgentChangesPanel.vue'
import AgentStoryPanel from './AgentStoryPanel.vue'
import type { ProposalLogEntry } from '@/composables/useStudioAgent'
import { translatePhrase } from '@/i18n'

const props = defineProps<{
  entries: ProposalLogEntry[]
  pendingId: string | null
  closable?: boolean
}>()

const emit = defineEmits<{
  accept: [id: string]
  decline: [id: string]
  openView: [view: 'story' | 'write' | 'elements']
  openChapter: [id: string]
  close: []
}>()

const tr = translatePhrase
const tab = ref<'changes' | 'story'>('changes')

const pendingCount = computed(() => props.entries.filter(entry => entry.status === 'pending').length)

watch(() => props.pendingId, id => {
  if (id) tab.value = 'changes'
})
</script>

<template>
  <aside class="flex h-full w-full shrink-0 flex-col overflow-hidden bg-transparent xl:w-[312px]">
    <div class="flex shrink-0 items-center gap-1 px-2 pt-1.5">
      <button
        type="button"
        class="flex h-8 items-center gap-1.5 rounded-full px-3 text-meta font-medium transition-colors"
        :class="tab === 'changes' ? 'bg-surface-1 text-text-primary shadow-ios-pill' : 'text-text-secondary hover:text-text-primary'"
        @click="tab = 'changes'"
      >
        {{ tr('Changes') }}
        <span
          v-if="pendingCount"
          class="flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-text-inverse"
        >{{ pendingCount }}</span>
      </button>
      <button
        type="button"
        class="flex h-8 items-center rounded-full px-3 text-meta font-medium transition-colors"
        :class="tab === 'story' ? 'bg-surface-1 text-text-primary shadow-ios-pill' : 'text-text-secondary hover:text-text-primary'"
        @click="tab = 'story'"
      >
        {{ tr('Story') }}
      </button>
      <button
        v-if="props.closable"
        type="button"
        class="ml-auto app-icon-button h-7 w-7"
        :aria-label="tr('Close')"
        @click="emit('close')"
      >
        <X :size="15" />
      </button>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <AgentChangesPanel
        v-if="tab === 'changes'"
        :entries="props.entries"
        :pending-id="props.pendingId"
        @accept="emit('accept', $event)"
        @decline="emit('decline', $event)"
        @open-view="emit('openView', $event)"
      />
      <AgentStoryPanel
        v-else
        @open-view="emit('openView', $event)"
        @open-chapter="emit('openChapter', $event)"
      />
    </div>
  </aside>
</template>
