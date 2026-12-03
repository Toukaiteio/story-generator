<script setup lang="ts">
import { computed, type Component } from 'vue'
import { Check, Loader2, TriangleAlert, X } from 'lucide-vue-next'
import NodePortHandles from './NodePortHandles.vue'
import type { NodePorts } from './ports'
import { translatePhrase } from '@/i18n'

export type CanvasNodeTone = 'accent' | 'success' | 'warning' | 'danger' | 'neutral'

const props = defineProps<{
  title: string
  subtitle?: string
  icon?: Component
  tone?: CanvasNodeTone
  selected?: boolean
  state?: string | null
  error?: boolean
  dashed?: boolean
  hasBody?: boolean
  ports?: NodePorts
}>()

const emit = defineEmits<{
  remove: []
  open: []
}>()

const tr = translatePhrase

const TONE_CLASSES: Record<CanvasNodeTone, string> = {
  accent: 'bg-accent-subtle text-accent',
  success: 'bg-success-subtle text-success',
  warning: 'bg-warning-subtle text-warning',
  danger: 'bg-danger-subtle text-danger',
  neutral: 'bg-surface-2/80 text-text-secondary',
}

const toneClass = computed(() => TONE_CLASSES[props.tone ?? 'neutral'])

const borderClass = computed(() => {
  if (props.selected) return 'border-accent ring-2 ring-accent/20 shadow-[0_4px_16px_rgba(0,122,255,0.12)]'
  if (props.state === 'running') return 'border-accent/70 ring-2 ring-accent/15'
  if (props.state === 'error' || props.error) return 'border-danger/60'
  return 'border-black/[0.08] hover:border-accent/45'
})

const hasPorts = computed(() => Boolean(props.ports && (props.ports.inputs.length || props.ports.outputs.length)))
</script>

<template>
  <div
    class="group relative w-[220px] rounded-[16px] border bg-surface-1 shadow-[0_1px_3px_rgba(0,0,0,0.06),0_6px_16px_rgba(0,0,0,0.04)] transition-all duration-150"
    :class="[dashed ? 'border-dashed' : '', borderClass]"
    @dblclick="emit('open')"
  >
    <button
      class="absolute -right-2 -top-2 z-10 hidden h-5 w-5 items-center justify-center rounded-full bg-danger text-text-inverse shadow-ios-pill hover:opacity-90 group-hover:flex"
      :title="tr('Remove from canvas')"
      @click.stop="emit('remove')"
    >
      <X :size="11" />
    </button>

    <div class="flex items-center gap-2.5 px-3 py-2.5">
      <slot name="leading">
        <span
          v-if="icon"
          class="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px]"
          :class="toneClass"
        >
          <component :is="icon" :size="14" />
          <span
            v-if="state === 'running'"
            class="absolute -right-0.5 -top-0.5 h-2 w-2 animate-pulse rounded-full bg-accent"
          />
        </span>
      </slot>

      <div class="min-w-0 flex-1">
        <p class="truncate text-caption font-semibold leading-[1.3] tracking-[-0.01em] text-text-primary">{{ title }}</p>
        <p v-if="subtitle" class="mt-0.5 truncate text-[11px] leading-[1.25] text-text-muted">{{ subtitle }}</p>
      </div>

      <div v-if="$slots.badge || state === 'running' || state === 'done' || state === 'error'" class="flex shrink-0 items-center gap-1">
        <Loader2 v-if="state === 'running'" :size="13" class="animate-spin text-accent" />
        <Check v-else-if="state === 'done'" :size="13" class="text-success" />
        <TriangleAlert v-else-if="state === 'error'" :size="13" class="text-danger" />
        <slot name="badge" />
      </div>
    </div>

    <div v-if="hasBody" class="px-3 pb-2.5">
      <slot />
    </div>

    <NodePortHandles
      v-if="hasPorts && ports"
      :ports="ports"
      class="rounded-b-[15px] border-t border-black/[0.05] bg-[#F7F8FA]"
    />
  </div>
</template>
