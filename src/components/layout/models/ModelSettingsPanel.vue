<script setup lang="ts">
import { MODEL_INPUT_TYPES } from '@/app'
import { REASONING_EFFORT_OPTIONS } from '@/composables/useModelEdit'
import { translatePhrase } from '@/i18n'
import type { ModelFieldSource, ModelInputType, ReasoningEffort } from '@/types/provider'

export interface EditableModelSettings {
  contextTokens?: string | number | null
  contextTokensSource?: ModelFieldSource
  maxTokens: string | number
  maxTokensSource?: ModelFieldSource
  inputTypes: ModelInputType[]
  inputTypesSource?: ModelFieldSource
  reasoningEnabled: boolean
  reasoningEffort: ReasoningEffort
}

const props = defineProps<{
  model: EditableModelSettings
}>()

const tr = translatePhrase

const REASONING_EFFORT_LABELS: Record<ReasoningEffort, string> = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Xhigh',
  max: 'Max',
}

function toggleInputType(type: ModelInputType) {
  const current = props.model.inputTypes
  props.model.inputTypes = current.includes(type)
    ? current.filter(item => item !== type)
    : [...current, type]
  props.model.inputTypesSource = 'manual'
}

function setReasoningEnabled(enabled: boolean) {
  props.model.reasoningEnabled = enabled
}

function setReasoningEffort(effort: ReasoningEffort) {
  props.model.reasoningEffort = effort
  props.model.reasoningEnabled = true
}
</script>

<template>
  <div class="space-y-2">
    <div class="grid grid-cols-2 gap-2">
      <label class="space-y-1">
        <span class="block text-2xs text-text-muted">{{ tr('Context window') }}</span>
        <input
          v-model="model.contextTokens"
          type="number"
          min="1"
          placeholder="128000"
          class="h-7 w-full rounded-md border border-line bg-surface-1 px-2 text-meta text-text-primary outline-none focus:border-accent"
          @input="model.contextTokensSource = 'manual'"
        >
      </label>
      <label class="space-y-1">
        <span class="block text-2xs text-text-muted">{{ tr('Max output') }}</span>
        <input
          v-model="model.maxTokens"
          type="number"
          min="1"
          placeholder="64000"
          class="h-7 w-full rounded-md border border-line bg-surface-1 px-2 text-meta text-text-primary outline-none focus:border-accent"
          @input="model.maxTokensSource = 'manual'"
        >
      </label>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <span class="w-14 shrink-0 text-2xs text-text-muted">{{ tr('Modalities') }}</span>
      <button
        v-for="type in MODEL_INPUT_TYPES"
        :key="type"
        type="button"
        class="h-6 rounded-md px-2 text-2xs transition-colors"
        :class="model.inputTypes.includes(type) ? 'bg-accent-subtle font-medium text-accent' : 'border border-line bg-surface-1 text-text-muted'"
        @click="toggleInputType(type)"
      >
        {{ tr(type) }}
      </button>
    </div>

    <div class="flex flex-wrap items-center gap-1">
      <span class="w-14 shrink-0 text-2xs text-text-muted">{{ tr('Reasoning effort') }}</span>
      <button
        type="button"
        class="h-6 rounded-md px-2 text-2xs transition-colors"
        :class="model.reasoningEnabled ? 'bg-accent-subtle font-medium text-accent' : 'border border-line bg-surface-1 text-text-muted'"
        @click="setReasoningEnabled(!model.reasoningEnabled)"
      >
        {{ model.reasoningEnabled ? tr('On') : tr('Off') }}
      </button>
      <button
        v-for="effort in REASONING_EFFORT_OPTIONS"
        :key="effort"
        type="button"
        class="h-6 rounded-md px-2 text-2xs transition-colors"
        :class="model.reasoningEnabled && model.reasoningEffort === effort ? 'bg-accent-subtle font-medium text-accent' : 'border border-line bg-surface-1 text-text-muted'"
        @click="setReasoningEffort(effort)"
      >
        {{ tr(REASONING_EFFORT_LABELS[effort]) }}
      </button>
    </div>
  </div>
</template>
