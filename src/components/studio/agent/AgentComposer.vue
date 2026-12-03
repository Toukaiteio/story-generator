<script setup lang="ts">
import { ArrowUp, Square, Zap } from 'lucide-vue-next'
import VibeModelPicker from '@/components/workspace/VibeModelPicker.vue'
import { translatePhrase } from '@/i18n'

const props = defineProps<{
  draft: string
  busy: boolean
  canSend: boolean
  modelValue: string
  yolo?: boolean
  placeholder?: string
}>()

const emit = defineEmits<{
  'update:draft': [value: string]
  'update:modelValue': [value: string]
  'update:yolo': [value: boolean]
  send: []
  stop: []
}>()

const tr = translatePhrase
</script>

<template>
  <div class="composer-agent">
    <textarea
      :value="props.draft"
      rows="2"
      class="block max-h-[220px] min-h-[52px] w-full resize-none bg-transparent px-3 pt-2.5 text-body leading-6 text-text-primary outline-none placeholder:text-text-muted [field-sizing:content]"
      :placeholder="tr(props.placeholder || 'Ask anything about your novel')"
      @input="emit('update:draft', ($event.target as HTMLTextAreaElement).value)"
      @keydown.enter.exact.prevent="emit('send')"
    />

    <div class="flex items-center gap-1.5 px-1.5 pb-1.5">
      <div class="w-[210px] shrink-0">
        <VibeModelPicker
          :model-value="props.modelValue"
          role="studioAgent"
          variant="inline"
          @update:model-value="emit('update:modelValue', $event)"
        />
      </div>
      <button
        type="button"
        class="flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-meta font-medium transition-colors"
        :class="props.yolo
          ? 'bg-accent text-text-inverse'
          : 'text-text-muted hover:bg-surface-2 hover:text-text-secondary'"
        :aria-label="tr('Auto-approve changes')"
        :aria-pressed="props.yolo ? 'true' : 'false'"
        :title="tr('Auto-approve changes')"
        @click="emit('update:yolo', !props.yolo)"
      >
        <Zap :size="12" />YOLO
      </button>
      <div class="flex-1" />
      <button
        v-if="props.busy"
        type="button"
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-text-secondary"
        :aria-label="tr('Stop generating')"
        @click="emit('stop')"
      >
        <Square :size="14" />
      </button>
      <button
        v-else
        type="button"
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-text-inverse transition-opacity disabled:opacity-35"
        :disabled="!props.canSend"
        :aria-label="tr('Send')"
        @click="emit('send')"
      >
        <ArrowUp :size="16" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.composer-agent {
  border: 1px solid rgba(0, 0, 0, 0.1);
  border-radius: 22px;
  background: rgba(255, 255, 255, 0.72);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04), 0 8px 24px rgba(0, 0, 0, 0.05);
  transition: border-color 150ms ease, box-shadow 150ms ease;
}

.composer-agent:focus-within {
  border-color: rgba(0, 122, 255, 0.45);
  box-shadow: 0 0 0 3px rgba(0, 122, 255, 0.08), 0 8px 24px rgba(0, 0, 0, 0.05);
}

.composer-agent textarea {
  outline: none;
}
</style>
