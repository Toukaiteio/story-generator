<script setup lang="ts">
import { computed } from 'vue'
import { Bot, Focus, Workflow } from 'lucide-vue-next'
import { translatePhrase } from '@/i18n'
import type { StudioView } from '@/types/studio'

export type { StudioView } from '@/types/studio'

const props = defineProps<{ modelValue: StudioView; expanded?: boolean }>()
const tr = translatePhrase
const emit = defineEmits<{
  'update:modelValue': [value: StudioView]
  'update:expanded': [value: boolean]
  'toggle-focus': []
}>()

const items = computed<Array<{ key: StudioView; label: string; icon: any }>>(() => [
  { key: 'agent', label: translatePhrase('Agent'), icon: Bot },
  { key: 'canvas', label: translatePhrase('Workflow'), icon: Workflow },
])

const isFocus = computed(() => props.modelValue === 'focus')
const focusHint = computed(() =>
  tr(isFocus.value ? 'Exit focus writing' : 'Minimal writing workspace with Ctrl+I AI assist'),
)
</script>

<template>
  <div class="flex items-center gap-2">
    <nav class="capsule-group py-0.5" aria-label="Studio views">
      <button
        v-for="item in items"
        :key="item.key"
        type="button"
        class="capsule h-8 min-h-8 gap-1.5 px-2.5"
        :class="props.modelValue === item.key ? 'capsule--active' : ''"
        :aria-current="props.modelValue === item.key ? 'page' : undefined"
        :title="item.label"
        :aria-label="item.label"
        @click="emit('update:modelValue', item.key)"
      >
        <component :is="item.icon" :size="15" />
        <span v-if="props.expanded" class="text-meta">{{ item.label }}</span>
      </button>
    </nav>

    <button
      type="button"
      class="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-caption font-medium transition-colors duration-150"
      :class="isFocus
        ? 'border-accent bg-accent text-text-inverse shadow-ios-pill hover:bg-accent-hover'
        : 'border-accent/25 bg-accent-subtle text-accent shadow-ios-pill hover:border-accent/45'"
      :title="focusHint"
      :aria-label="tr('Focus writing')"
      :aria-pressed="isFocus"
      @click="emit('toggle-focus')"
    >
      <Focus :size="15" />
      <span>{{ tr('Focus writing') }}</span>
    </button>
  </div>
</template>
