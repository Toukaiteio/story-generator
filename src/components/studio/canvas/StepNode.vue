<script setup lang="ts">
import { computed } from 'vue'
import {
  FastForward, Feather, FileText, PenLine, RefreshCw,
  ShieldCheck, Sparkles, Wand2,
} from 'lucide-vue-next'
import CanvasNodeFrame from './CanvasNodeFrame.vue'
import { stepFocusSummary } from '@/app/canvas'
import { translatePhrase } from '@/i18n'
import { STEP_LABELS } from '../stepLabels'
import { nodePorts } from './ports'
import type { CanvasNodeConfig, CanvasStepKind } from '@/types/canvas'
import type { CanvasNodeRunState } from '@/stores/canvas'

const props = defineProps<{
  data: { step: CanvasStepKind; config?: CanvasNodeConfig; running?: boolean; state?: CanvasNodeRunState | null }
  selected?: boolean
}>()

const emit = defineEmits<{ remove: [] }>()

const tr = translatePhrase

const STEP_ICONS = {
  plan: Sparkles,
  write: PenLine,
  proofread: ShieldCheck,
  polish: Wand2,
  sync: RefreshCw,
  continue: FastForward,
  humanize: Feather,
  summary: FileText,
} as const

const definition = computed(() => STEP_LABELS[props.data.step] ?? 'Summary')
const icon = computed(() => STEP_ICONS[props.data.step] ?? FileText)
const details = computed(() => stepFocusSummary(props.data.step, props.data.config, tr))
const ports = computed(() => nodePorts({ kind: 'step', step: props.data.step, config: props.data.config }))
const state = computed(() => props.data.state ?? null)
</script>

<template>
  <CanvasNodeFrame
    :title="tr(definition)"
    :icon="icon"
    tone="accent"
    :selected="selected"
    :state="state"
    :has-body="details.length > 0"
    :ports="ports"
    @remove="emit('remove')"
  >
    <div v-if="details.length" class="flex flex-wrap gap-1">
      <span
        v-for="line in details"
        :key="line"
        class="max-w-full truncate rounded-full bg-accent-subtle px-2 py-0.5 text-[11px] font-medium text-accent"
        :title="line"
      >
        {{ line }}
      </span>
    </div>
  </CanvasNodeFrame>
</template>
