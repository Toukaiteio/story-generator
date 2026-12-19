<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import BaseDrawer from '@/components/ui/BaseDrawer.vue'
import StoryStructureView from '@/components/studio/StoryStructureView.vue'
import { translatePhrase } from '@/i18n'
import type { StyleReferenceSample } from '@/types/writingStyle'

const props = defineProps<{
  modelValue: boolean
  samples: StyleReferenceSample[]
}>()

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const tr = translatePhrase

const activeIndex = ref(0)

watch(() => props.samples, () => {
  activeIndex.value = 0
})

const current = computed(() => props.samples[activeIndex.value] ?? props.samples[0] ?? null)
</script>

<template>
  <BaseDrawer
    :model-value="modelValue"
    :title="tr('Decompiled result')"
    width="480px"
    flush
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-if="current" class="flex h-full min-h-0 flex-col bg-surface-0">
      <div
        v-if="samples.length > 1"
        class="flex shrink-0 flex-wrap gap-1.5 border-b border-line bg-surface-1 px-4 py-2.5"
      >
        <button
          v-for="(_, index) in samples"
          :key="index"
          type="button"
          class="h-6 rounded-full px-2.5 text-2xs font-medium transition-colors"
          :class="activeIndex === index
            ? 'bg-accent-subtle text-accent'
            : 'bg-surface-2 text-text-secondary hover:text-text-primary'"
          @click="activeIndex = index"
        >
          {{ tr('Sample') }} {{ index + 1 }}
        </button>
      </div>

      <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <StoryStructureView :source="current.source" />
        <div
          v-if="current.text?.trim()"
          class="rounded-ios border border-[var(--app-border-hairline)] bg-surface-1 p-3.5"
        >
          <p class="mb-2 text-2xs font-medium text-text-muted">{{ tr('Prose') }}</p>
          <p class="whitespace-pre-wrap break-words text-caption leading-[1.8] text-text-primary">{{ current.text }}</p>
        </div>
      </div>
    </div>
  </BaseDrawer>
</template>
