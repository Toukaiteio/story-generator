<script setup lang="ts">
import { computed } from 'vue'
import { Layers } from 'lucide-vue-next'
import CanvasNodeFrame from './CanvasNodeFrame.vue'
import { nodePorts } from './ports'
import { translatePhrase } from '@/i18n'
import type { CanvasNodeConfig } from '@/types/canvas'

const props = defineProps<{
  data: { config?: CanvasNodeConfig; state?: string | null }
  selected?: boolean
}>()

const emit = defineEmits<{ remove: [] }>()

const tr = translatePhrase
const ports = computed(() => nodePorts({ kind: 'batch' }))

const scopeLabel = computed(() => {
  const config = props.data.config ?? {}
  if (config.scope === 'all') return tr('All')
  if (config.scope === 'range') return `${config.from ?? 1}-${config.to ?? 1}`
  return tr('Unfinished')
})
</script>

<template>
  <CanvasNodeFrame
    :title="tr('Each chapter')"
    :icon="Layers"
    tone="success"
    :selected="selected"
    :state="data.state"
    :ports="ports"
    @remove="emit('remove')"
  >
    <template #badge>
      <span class="rounded-full bg-surface-2 px-2 py-0.5 text-meta font-medium text-text-secondary">
        {{ scopeLabel }}
      </span>
    </template>
  </CanvasNodeFrame>
</template>
