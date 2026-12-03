<script setup lang="ts">
import { computed } from 'vue'
import { PauseCircle } from 'lucide-vue-next'
import CanvasNodeFrame from './CanvasNodeFrame.vue'
import { nodePorts } from './ports'
import { translatePhrase } from '@/i18n'

defineProps<{
  data: { state?: string | null }
  selected?: boolean
}>()

const emit = defineEmits<{ remove: [] }>()

const tr = translatePhrase
const ports = computed(() => nodePorts({ kind: 'gate' }))
</script>

<template>
  <CanvasNodeFrame
    :title="tr('Review')"
    :icon="PauseCircle"
    tone="warning"
    :selected="selected"
    :state="data.state"
    :ports="ports"
    @remove="emit('remove')"
  />
</template>
