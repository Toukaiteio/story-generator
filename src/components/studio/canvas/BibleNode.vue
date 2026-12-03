<script setup lang="ts">
import { computed } from 'vue'
import { BookMarked } from 'lucide-vue-next'
import CanvasNodeFrame from './CanvasNodeFrame.vue'
import { nodePorts } from './ports'
import { translatePhrase } from '@/i18n'

defineProps<{
  data: Record<string, unknown>
  selected?: boolean
}>()

const emit = defineEmits<{ remove: [] }>()

const tr = translatePhrase
const ports = computed(() => nodePorts({ kind: 'bible' }))
</script>

<template>
  <CanvasNodeFrame
    :title="tr('Story bible')"
    :subtitle="tr('Outline · Characters · Elements')"
    :icon="BookMarked"
    tone="accent"
    :selected="selected"
    :ports="ports"
    @remove="emit('remove')"
  />
</template>
