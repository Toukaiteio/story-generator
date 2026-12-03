<script setup lang="ts">
import { computed } from 'vue'
import { X } from 'lucide-vue-next'
import BaseChipSelect from '@/components/ui/BaseChipSelect.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseSegmented from '@/components/ui/BaseSegmented.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import { STEP_FOCUS_PRESETS, stepDirective } from '@/app/canvas'
import { STEP_LABELS } from './stepLabels'
import { translatePhrase } from '@/i18n'
import type { CanvasNode, CanvasNodeConfig } from '@/types/canvas'

const props = defineProps<{
  node: CanvasNode | null
}>()

const emit = defineEmits<{
  update: [patch: CanvasNodeConfig]
  close: []
}>()

const tr = translatePhrase

const config = computed(() => props.node?.config ?? {})

const scopeOptions = computed(() => [
  { label: tr('Unfinished'), value: 'unfinished' },
  { label: tr('All'), value: 'all' },
  { label: tr('Range'), value: 'range' },
])

const focusOptions = computed(() => {
  const step = props.node?.kind === 'step' ? props.node.step : undefined
  return (step ? STEP_FOCUS_PRESETS[step] ?? [] : []).map(item => ({
    label: tr(item.label), value: item.key,
  }))
})

const title = computed(() => {
  const node = props.node
  if (!node) return ''
  if (node.config?.title?.trim()) return node.config.title.trim()
  if (node.kind === 'step' && node.step) return tr(STEP_LABELS[node.step])
  const labels: Record<string, string> = {
    custom: 'Custom AI', web: 'Web page', batch: 'Each chapter', condition: 'Condition',
  }
  return tr(labels[node.kind] ?? 'Condition')
})

const focusCount = computed(() => (config.value.focus ?? []).length + (config.value.note?.trim() ? 1 : 0))
const directive = computed(() => stepDirective(props.node?.kind === 'step' ? props.node.step : undefined, config.value))

const testOptions = computed(() => [
  { label: tr('Has draft'), value: 'has-draft' },
  { label: tr('No draft'), value: 'no-draft' },
  { label: tr('Polished'), value: 'polished' },
  { label: tr('Not polished'), value: 'not-polished' },
])

function setNumber(key: 'from' | 'to', value: string) {
  const parsed = Number(value)
  emit('update', { [key]: Number.isFinite(parsed) ? Math.max(1, Math.trunc(parsed)) : 1 })
}
</script>

<template>
  <aside
    v-if="node"
    class="absolute right-4 top-4 z-20 w-[248px] rounded-ios-lg border border-line bg-surface-1 p-3 shadow-ios-lg"
  >
    <div class="flex items-center justify-between">
      <p class="flex min-w-0 items-center gap-1.5 text-caption font-semibold text-text-primary">
        <span class="truncate">{{ title }}</span>
        <span v-if="node.kind === 'step' && focusCount" class="shrink-0 rounded-full bg-accent px-1.5 text-2xs font-medium text-text-inverse">{{ focusCount }}</span>
      </p>
      <button class="app-icon-button h-6 w-6" :aria-label="tr('Close')" @click="emit('close')">
        <X :size="13" />
      </button>
    </div>

    <div v-if="node.kind === 'step'" class="mt-3 space-y-2">
      <BaseChipSelect
        v-if="focusOptions.length"
        :model-value="config.focus ?? []"
        :options="focusOptions"
        @update:model-value="emit('update', { focus: $event })"
      />
      <BaseInput
        :model-value="config.note ?? ''"
        :placeholder="tr('Instruction')"
        @update:model-value="emit('update', { note: $event.slice(0, 240) })"
      />
      <pre v-if="directive" class="max-h-32 overflow-auto whitespace-pre-wrap rounded-ios bg-surface-2 p-2 text-2xs leading-relaxed text-text-secondary">{{ directive }}</pre>
    </div>

    <div v-else-if="node.kind === 'batch'" class="mt-3 space-y-2">
      <BaseSegmented
        :model-value="config.scope ?? 'unfinished'"
        :options="scopeOptions"
        @update:model-value="emit('update', { scope: $event as CanvasNodeConfig['scope'] })"
      />
      <div v-if="config.scope === 'range'" class="flex items-center gap-2">
        <BaseInput
          type="number"
          :model-value="String(config.from ?? 1)"
          :placeholder="tr('From')"
          @update:model-value="setNumber('from', $event)"
        />
        <BaseInput
          type="number"
          :model-value="String(config.to ?? 1)"
          :placeholder="tr('To')"
          @update:model-value="setNumber('to', $event)"
        />
      </div>
    </div>

    <div v-else-if="node.kind === 'condition'" class="mt-3">
      <BaseSegmented
        :model-value="config.test ?? 'has-draft'"
        :options="testOptions"
        @update:model-value="emit('update', { test: $event as CanvasNodeConfig['test'] })"
      />
    </div>

    <div v-else-if="node.kind === 'custom'" class="mt-3 space-y-2">
      <BaseInput
        :model-value="config.title ?? ''"
        :placeholder="tr('Title')"
        @update:model-value="emit('update', { title: $event })"
      />
      <BaseTextarea
        :model-value="config.prompt ?? ''"
        :placeholder="tr('Instruction')"
        :rows="4"
        @update:model-value="emit('update', { prompt: $event })"
      />
      <button
        type="button"
        class="w-full rounded-ios border px-3 py-1.5 text-left text-caption"
        :class="config.append ? 'border-accent/40 bg-accent-subtle text-accent' : 'border-line bg-surface-1 text-text-secondary'"
        @click="emit('update', { append: !config.append })"
      >
        {{ tr('Append result to chapter') }}
      </button>
    </div>

    <div v-else-if="node.kind === 'web'" class="mt-3 space-y-2">
      <BaseInput
        :model-value="config.url ?? ''"
        placeholder="https://"
        @update:model-value="emit('update', { url: $event })"
      />
      <BaseInput
        :model-value="config.title ?? ''"
        :placeholder="tr('Title')"
        @update:model-value="emit('update', { title: $event })"
      />
    </div>
  </aside>
</template>
