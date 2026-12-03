<script setup lang="ts">
import { ref } from 'vue'
import { HelpCircle } from 'lucide-vue-next'
import type { PendingQuestion } from '@/composables/useStudioAgent'
import { translatePhrase } from '@/i18n'

const props = defineProps<{ question: PendingQuestion }>()
const emit = defineEmits<{
  answer: [value: string]
  skip: []
}>()

const tr = translatePhrase
const answer = ref('')

function submit() {
  const value = answer.value.trim() || (props.question.choices[0] ?? '')
  if (!value && !props.question.choices.length) return
  emit('answer', value)
}
</script>

<template>
  <div class="rounded-ios border border-accent/30 bg-accent-subtle/60 p-2.5">
    <div class="flex items-start gap-2">
      <HelpCircle :size="15" class="mt-0.5 shrink-0 text-accent" />
      <div class="min-w-0 flex-1">
        <p class="text-meta font-semibold text-text-primary">{{ tr('Ask the user') }}</p>
        <p v-if="props.question.context" class="mt-0.5 text-meta text-text-secondary">{{ props.question.context }}</p>
        <p class="mt-1 whitespace-pre-wrap text-meta leading-relaxed text-text-primary">{{ props.question.question }}</p>
      </div>
    </div>

    <div v-if="props.question.choices.length" class="mt-2 flex flex-wrap gap-1.5">
      <button
        v-for="choice in props.question.choices"
        :key="choice"
        type="button"
        class="capsule h-7 px-2.5 text-meta"
        @click="emit('answer', choice)"
      >
        {{ choice }}
      </button>
    </div>

    <div class="mt-2 flex items-center gap-2">
      <input
        v-model="answer"
        type="text"
        class="min-w-0 flex-1 rounded-ios bg-surface-1 px-2.5 py-1.5 text-meta text-text-primary outline-none placeholder:text-text-muted"
        :placeholder="tr('Your answer')"
        @keydown.enter.prevent="submit"
      />
      <button type="button" class="capsule h-8 px-2.5 text-meta" @click="emit('skip')">{{ tr('Skip question') }}</button>
      <button type="button" class="app-key-action h-8 px-2.5 text-meta" @click="submit">{{ tr('Submit answer') }}</button>
    </div>
  </div>
</template>
