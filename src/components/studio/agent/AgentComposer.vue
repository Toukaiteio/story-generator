<script setup lang="ts">
import { ArrowUp, Square, Zap } from 'lucide-vue-next'
import VibeModelPicker from '@/components/workspace/VibeModelPicker.vue'
import ContextWindowIndicator from './ContextWindowIndicator.vue'
import { translatePhrase } from '@/i18n'

const props = defineProps<{
  draft: string
  busy: boolean
  canSend: boolean
  modelValue: string
  yolo?: boolean
  placeholder?: string
  contextTokens?: number
  instructionsTokens?: number
  conversationTokens?: number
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
      class="block max-h-[200px] min-h-[44px] w-full resize-none bg-transparent px-3 pt-2.5 text-caption leading-5 text-text-primary outline-none placeholder:text-text-muted [field-sizing:content]"
      :placeholder="tr(props.placeholder || 'Ask anything about your novel')"
      @input="emit('update:draft', ($event.target as HTMLTextAreaElement).value)"
      @keydown.enter.exact.prevent="emit('send')"
    />

    <div class="flex items-center gap-1 px-2 pb-1.5 pt-0.5">
      <div class="min-w-0 shrink text-meta">
        <VibeModelPicker
          :model-value="props.modelValue"
          role="studioAgent"
          variant="inline"
          @update:model-value="emit('update:modelValue', $event)"
        />
      </div>
      <div class="flex-1" />
      <button
        type="button"
        class="flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-2xs font-medium transition-colors"
        :class="props.yolo
          ? 'text-accent hover:bg-surface-2'
          : 'text-text-secondary hover:bg-surface-2 hover:text-text-primary'"
        :aria-label="tr('Auto-apply changes')"
        :aria-pressed="props.yolo ? 'true' : 'false'"
        :title="tr('Auto-apply changes')"
        @click="emit('update:yolo', !props.yolo)"
      >
        <Zap :size="11" />
        <span class="hidden sm:inline">{{ tr('Auto-apply') }}</span>
      </button>
      <ContextWindowIndicator
        v-if="props.contextTokens"
        :context-tokens="props.contextTokens"
        :instructions-tokens="props.instructionsTokens ?? 0"
        :conversation-tokens="props.conversationTokens ?? 0"
      />
      <button
        v-if="props.busy"
        type="button"
        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-text-secondary"
        :aria-label="tr('Stop generating')"
        @click="emit('stop')"
      >
        <Square :size="13" />
      </button>
      <button
        v-else
        type="button"
        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-text-inverse transition-opacity disabled:opacity-35"
        :disabled="!props.canSend"
        :aria-label="tr('Send')"
        @click="emit('send')"
      >
        <ArrowUp :size="15" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.composer-agent {
  border: 1px solid var(--app-composer-border);
  border-radius: 22px;
  background: var(--app-composer-bg);
  box-shadow: var(--app-composer-shadow);
  transition: border-color 150ms ease, box-shadow 150ms ease;
}

.composer-agent:focus-within {
  border-color: rgb(var(--color-accent) / 0.45);
  box-shadow: 0 0 0 3px var(--app-accent-glow), var(--app-composer-shadow);
}

.composer-agent textarea {
  outline: none;
}
</style>
