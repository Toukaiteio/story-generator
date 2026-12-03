<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { ArrowUp } from 'lucide-vue-next'
import { translatePhrase } from '@/i18n'
import type { InlineTargetKind } from '@/app'

const props = defineProps<{
  targetKind: InlineTargetKind
  instruction: string
  error: string
}>()

const emit = defineEmits<{
  'update:instruction': [value: string]
  submit: []
  keydown: [event: KeyboardEvent]
}>()

const tr = translatePhrase
const inputRef = ref<HTMLTextAreaElement | null>(null)

const placeholder = computed(() =>
  props.targetKind === 'cursor' ? tr('Describe what to write here') : tr('Quick instruction for the AI'),
)

// Grow the pill with its content instead of scrolling; CSS min/max heights
// clamp the empty and overflow cases.
function autosize() {
  const el = inputRef.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

watch(() => props.instruction, () => void nextTick(autosize))
onMounted(autosize)

defineExpose({
  focus: () => inputRef.value?.focus(),
  inputRef,
})
</script>

<template>
  <div class="flex w-full flex-col" data-inline-review @mousedown.stop>
    <div class="flex items-center gap-1.5 rounded-ios border border-line bg-surface-2 p-1.5 shadow-ios-lg">
      <textarea
        ref="inputRef"
        :value="instruction"
        rows="1"
        class="min-h-[26px] max-h-[240px] flex-1 resize-none overflow-y-auto bg-transparent px-1.5 py-1 text-caption leading-[18px] text-text-primary outline-none placeholder:text-text-muted"
        :placeholder="placeholder"
        data-inline-input
        @input="emit('update:instruction', ($event.target as HTMLTextAreaElement).value)"
        @keydown="emit('keydown', $event)"
      />
      <button
        type="button"
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-text-inverse transition-opacity disabled:opacity-35"
        :disabled="!instruction.trim()"
        :aria-label="tr('Send')"
        @click="emit('submit')"
      >
        <ArrowUp :size="14" />
      </button>
    </div>

    <p
      v-if="error"
      class="mt-1 rounded-ios border border-line bg-surface-1 px-2 py-1 text-meta text-danger"
    >{{ tr(error) }}</p>
  </div>
</template>
