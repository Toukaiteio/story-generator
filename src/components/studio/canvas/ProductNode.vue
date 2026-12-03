<script setup lang="ts">
import { computed } from 'vue'
import { FileText, Layers } from 'lucide-vue-next'
import CanvasNodeFrame from './CanvasNodeFrame.vue'
import { nodePorts } from './ports'
import { translatePhrase } from '@/i18n'
import type { CanvasProductTarget } from '@/types/canvas'

const props = defineProps<{
  data: { target?: CanvasProductTarget }
  selected?: boolean
}>()

const emit = defineEmits<{ remove: [] }>()

const tr = translatePhrase
const target = computed<CanvasProductTarget>(() => props.data.target ?? 'chapter')
const label = computed(() => tr(target.value === 'elements' ? 'Element states' : 'Chapter text'))
const hint = computed(() => tr(target.value === 'elements' ? 'Writes back to the bible' : 'Writes into the chapter'))
const ports = computed(() => nodePorts({ kind: 'product', config: { target: target.value } }))
</script>

<template>
  <CanvasNodeFrame
    :title="label"
    :subtitle="hint"
    :icon="target === 'elements' ? Layers : FileText"
    tone="neutral"
    dashed
    :selected="selected"
    :ports="ports"
    @remove="emit('remove')"
  />
</template>
