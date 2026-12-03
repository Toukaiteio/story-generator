<script setup lang="ts">
import { computed } from 'vue'
import { GitBranch } from 'lucide-vue-next'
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
const ports = computed(() => nodePorts({ kind: 'condition' }))

const testLabel = computed(() => {
  switch (props.data.config?.test) {
    case 'no-draft': return tr('No draft')
    case 'polished': return tr('Polished')
    case 'not-polished': return tr('Not polished')
    default: return tr('Has draft')
  }
})
</script>

<template>
  <CanvasNodeFrame
    :title="testLabel"
    :subtitle="tr('Condition')"
    :icon="GitBranch"
    tone="warning"
    :selected="selected"
    :state="data.state"
    :ports="ports"
    @remove="emit('remove')"
  />
</template>
