<script setup lang="ts">
import { ref } from 'vue'
import { Search } from 'lucide-vue-next'

const props = withDefaults(defineProps<{
  modelValue: string
  placeholder?: string
}>(), {
  placeholder: '',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const inputRef = ref<HTMLInputElement | null>(null)
defineExpose({ focus: () => inputRef.value?.focus() })
</script>

<template>
  <div class="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface-1 px-2.5 transition-colors focus-within:border-accent/50">
    <Search :size="13" class="shrink-0 text-text-muted" />
    <input
      ref="inputRef"
      :value="props.modelValue"
      type="text"
      class="min-w-0 flex-1 bg-transparent text-caption text-text-primary outline-none placeholder:text-text-muted"
      :placeholder="props.placeholder"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    />
  </div>
</template>
