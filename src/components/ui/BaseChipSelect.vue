<script setup lang="ts">
import { Check } from 'lucide-vue-next'

withDefaults(defineProps<{
  options: Array<{ label: string; value: string }>
  modelValue: string[]
  disabled?: boolean
}>(), { disabled: false })

defineEmits<{ 'update:modelValue': [value: string[]] }>()

function toggle(current: string[], value: string): string[] {
  return current.includes(value)
    ? current.filter(item => item !== value)
    : [...current, value]
}
</script>

<template>
  <div class="flex flex-wrap gap-1.5" :class="disabled ? 'pointer-events-none opacity-50' : ''">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="step-chip"
      :class="modelValue.includes(option.value) ? 'step-chip--active' : ''"
      :aria-pressed="modelValue.includes(option.value)"
      @click="$emit('update:modelValue', toggle(modelValue, option.value))"
    >
      <Check v-if="modelValue.includes(option.value)" :size="11" :stroke-width="2.5" />
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.step-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  min-height: 28px;
  padding: 0 0.625rem;
  border: 1px solid rgb(0 0 0 / 0.08);
  border-radius: 999px;
  background: #fff;
  color: #6c6c70;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}

.step-chip:hover {
  border-color: rgb(0 122 255 / 0.35);
  color: #1c1c1e;
}

.step-chip--active,
.step-chip--active:hover {
  border-color: #007aff;
  background: #007aff;
  color: #fff;
  font-weight: 600;
}
</style>
