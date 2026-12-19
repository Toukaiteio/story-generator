<script setup lang="ts">
import { ref } from 'vue'
import { CornerDownLeft, HelpCircle } from 'lucide-vue-next'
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
  const value = answer.value.trim()
  if (!value) return
  emit('answer', value)
  answer.value = ''
}
</script>

<template>
  <div class="overflow-hidden rounded-2xl border border-line bg-surface-1 shadow-ios-pill">
    <div class="flex items-start justify-between gap-2 px-3.5 pb-2 pt-3">
      <div class="flex min-w-0 items-start gap-2">
        <HelpCircle :size="15" class="mt-0.5 shrink-0 text-accent" />
        <div class="min-w-0">
          <p class="text-caption font-semibold leading-snug text-text-primary">{{ props.question.question }}</p>
          <p v-if="props.question.context" class="mt-0.5 text-meta leading-relaxed text-text-secondary">
            {{ props.question.context }}
          </p>
        </div>
      </div>
      <button
        type="button"
        class="shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text-primary"
        @click="emit('skip')"
      >
        {{ tr('Skip question') }}
      </button>
    </div>

    <div v-if="props.question.choices.length" class="space-y-1 px-3 pb-2">
      <button
        v-for="(choice, index) in props.question.choices"
        :key="choice"
        type="button"
        class="flex w-full items-start gap-2.5 rounded-xl border border-transparent bg-surface-2/55 px-2.5 py-2 text-left text-caption leading-snug text-text-primary transition-colors hover:border-accent/35 hover:bg-accent-subtle/60"
        @click="emit('answer', choice)"
      >
        <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-surface-1 text-[10px] font-semibold tabular-nums text-text-secondary">
          {{ index + 1 }}
        </span>
        <span class="min-w-0 flex-1 break-words">{{ choice }}</span>
      </button>
    </div>

    <div class="flex items-center gap-2 border-t border-line/60 bg-surface-2/25 px-3 py-2">
      <input
        v-model="answer"
        type="text"
        class="min-w-0 flex-1 bg-transparent text-caption text-text-primary outline-none placeholder:text-text-muted"
        :placeholder="tr('Your answer')"
        @keydown.enter.prevent="submit"
      />
      <button
        type="button"
        class="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-accent px-3 text-meta font-medium text-text-inverse transition-opacity disabled:opacity-35"
        :disabled="!answer.trim()"
        @click="submit"
      >
        <span>{{ tr('Submit answer') }}</span>
        <CornerDownLeft :size="12" />
      </button>
    </div>
  </div>
</template>
