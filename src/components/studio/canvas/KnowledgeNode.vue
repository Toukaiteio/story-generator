<script setup lang="ts">
import { computed } from 'vue'
import { BookOpen } from 'lucide-vue-next'
import CanvasNodeFrame from './CanvasNodeFrame.vue'
import { nodePorts } from './ports'
import { translatePhrase } from '@/i18n'

const props = defineProps<{
  data: { name?: string; documentCount?: number }
  selected?: boolean
}>()

const emit = defineEmits<{ remove: [] }>()

const tr = translatePhrase
const ports = computed(() => nodePorts({ kind: 'knowledge' }))
const missing = computed(() => !props.data.name)
const subtitle = computed(() =>
  !missing.value && props.data.documentCount !== undefined
    ? `${props.data.documentCount} ${tr('documents')}`
    : undefined,
)
</script>

<template>
  <CanvasNodeFrame
    :title="data.name || tr('Library removed')"
    :subtitle="subtitle"
    :icon="BookOpen"
    tone="neutral"
    :error="missing"
    :selected="selected"
    :ports="ports"
    @remove="emit('remove')"
  />
</template>
