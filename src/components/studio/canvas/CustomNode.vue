<script setup lang="ts">
import { computed } from 'vue'
import { Sparkles } from 'lucide-vue-next'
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
const ports = computed(() => nodePorts({ kind: 'custom' }))
const customTitle = computed(() => props.data.config?.title?.trim() ?? '')
const title = computed(() => customTitle.value || tr('Custom AI'))
const hasOutput = computed(() => Boolean(props.data.content?.trim()))
</script>

<template>
  <CanvasNodeFrame
    :title="title"
    :subtitle="customTitle ? tr('Custom AI') : undefined"
    :icon="Sparkles"
    tone="accent"
    :selected="selected"
    :state="data.state"
    :ports="ports"
    @remove="emit('remove')"
  >
    <template #badge>
      <span v-if="hasOutput && !data.state" class="h-2 w-2 rounded-full bg-success" />
    </template>
  </CanvasNodeFrame>
</template>
