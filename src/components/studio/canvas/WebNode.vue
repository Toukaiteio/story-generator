<script setup lang="ts">
import { computed } from 'vue'
import { Globe } from 'lucide-vue-next'
import CanvasNodeFrame from './CanvasNodeFrame.vue'
import { nodePorts } from './ports'
import { translatePhrase } from '@/i18n'
import type { CanvasNodeConfig } from '@/types/canvas'

const props = defineProps<{
  data: { config?: CanvasNodeConfig; content?: string; state?: string | null }
  selected?: boolean
}>()

const emit = defineEmits<{ remove: [] }>()

const tr = translatePhrase
const ports = computed(() => nodePorts({ kind: 'web' }))

const hostname = computed(() => {
  const url = props.data.config?.url?.trim()
  if (!url) return ''
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
})

const title = computed(() => props.data.config?.title?.trim() || hostname.value || tr('Web page'))
const subtitle = computed(() => (props.data.config?.title?.trim() && hostname.value ? hostname.value : undefined))
const hasContent = computed(() => Boolean(props.data.content?.trim()))
</script>

<template>
  <CanvasNodeFrame
    :title="title"
    :subtitle="subtitle"
    :icon="Globe"
    tone="neutral"
    :selected="selected"
    :state="data.state"
    :ports="ports"
    @remove="emit('remove')"
  >
    <template #badge>
      <span v-if="hasContent && !data.state" class="h-2 w-2 rounded-full bg-success" />
    </template>
  </CanvasNodeFrame>
</template>
