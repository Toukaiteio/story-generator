<script setup lang="ts">
import { computed } from 'vue'
import { Calendar, GitBranch, MapPin, Package, User } from 'lucide-vue-next'
import CanvasNodeFrame, { type CanvasNodeTone } from './CanvasNodeFrame.vue'
import { nodePorts } from './ports'
import { translatePhrase } from '@/i18n'
import type { StoryElement } from '@/types/element'

const props = defineProps<{
  data: { element?: StoryElement }
  selected?: boolean
}>()

const emit = defineEmits<{ remove: [] }>()

const tr = translatePhrase
const ports = computed(() => nodePorts({ kind: 'element' }))

const KIND_LABELS: Record<StoryElement['kind'], string> = {
  character: 'Character',
  event: 'Event',
  thread: 'Thread',
  location: 'Location',
  object: 'Object',
}

const definition = computed<{ icon: typeof User; tone: CanvasNodeTone }>(() => {
  switch (props.data.element?.kind) {
    case 'character': return { icon: User, tone: 'accent' }
    case 'event': return { icon: Calendar, tone: 'warning' }
    case 'thread': return { icon: GitBranch, tone: 'success' }
    case 'location': return { icon: MapPin, tone: 'neutral' }
    default: return { icon: Package, tone: 'neutral' }
  }
})

const latestState = computed(() => {
  const states = props.data.element?.states ?? []
  return states.length ? states[states.length - 1] : null
})

const subtitle = computed(() => {
  const kind = tr(KIND_LABELS[props.data.element?.kind ?? 'object'])
  return latestState.value?.status ? `${kind} · ${latestState.value.status}` : kind
})
</script>

<template>
  <CanvasNodeFrame
    :title="data.element?.name || tr('Element removed')"
    :subtitle="subtitle"
    :icon="definition.icon"
    :tone="definition.tone"
    :error="!data.element"
    :selected="selected"
    :has-body="Boolean(latestState?.summary)"
    :ports="ports"
    @remove="emit('remove')"
  >
    <p v-if="latestState?.summary" class="line-clamp-2 text-[11.5px] leading-[1.45] text-text-secondary">
      {{ latestState.summary }}
    </p>
  </CanvasNodeFrame>
</template>
