<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { translatePhrase } from '@/i18n'

const props = defineProps<{
  contextTokens: number
  instructionsTokens: number
  conversationTokens: number
}>()

const tr = translatePhrase
const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)

const safeTotal = computed(() => Math.max(1, Math.round(props.contextTokens || 128000)))
const safeInstructions = computed(() => Math.max(0, Math.round(props.instructionsTokens || 0)))
const safeConversation = computed(() => Math.max(0, Math.round(props.conversationTokens || 0)))
const usedTokens = computed(() => safeInstructions.value + safeConversation.value)
const freeTokens = computed(() => Math.max(0, safeTotal.value - usedTokens.value))

const usedPercent = computed(() => Math.min(100, Math.round((usedTokens.value / safeTotal.value) * 100)))
const instructionsPercent = computed(() => Math.min(100, (safeInstructions.value / safeTotal.value) * 100))
const conversationPercent = computed(() =>
  Math.min(Math.max(0, 100 - instructionsPercent.value), (safeConversation.value / safeTotal.value) * 100),
)

const RADIUS = 7
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
const dashOffset = computed(() => CIRCUMFERENCE * (1 - usedPercent.value / 100))

const ringColorClass = computed(() => {
  if (usedPercent.value >= 90) return 'text-danger'
  if (usedPercent.value >= 75) return 'text-warning'
  return 'text-accent'
})

function formatCompact(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens >= 10_000_000 ? 0 : 1)}M`
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(tokens >= 100_000 ? 0 : 1)}K`
  return String(tokens)
}

function handlePointerDown(event: MouseEvent) {
  if (!open.value) return
  if (rootRef.value && !rootRef.value.contains(event.target as Node)) open.value = false
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) open.value = false
}

onMounted(() => {
  document.addEventListener('mousedown', handlePointerDown)
  document.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', handlePointerDown)
  document.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <div ref="rootRef" class="relative shrink-0">
    <button
      type="button"
      class="flex h-7 w-7 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
      :aria-expanded="open"
      :aria-label="`${tr('Context Window')}: ${usedPercent}%`"
      :title="`${tr('Context Window')} · ${usedPercent}%`"
      @click="open = !open"
    >
      <svg viewBox="0 0 20 20" class="h-4 w-4 -rotate-90" aria-hidden="true">
        <circle
          cx="10"
          cy="10"
          :r="RADIUS"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          class="text-text-muted/25"
        />
        <circle
          cx="10"
          cy="10"
          :r="RADIUS"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linecap="round"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="dashOffset"
          :class="ringColorClass"
        />
      </svg>
    </button>

    <Transition name="fade">
      <div
        v-if="open"
        class="absolute bottom-full right-0 z-40 mb-2 w-[264px] rounded-xl border border-line bg-surface-1 p-3.5 shadow-ios-lg"
      >
        <p class="text-meta font-medium text-text-muted">{{ tr('Context Window') }}</p>

        <div class="mt-2 flex items-baseline justify-between gap-2">
          <span class="text-caption font-semibold tabular-nums text-text-primary">
            {{ usedPercent }}% {{ tr('used') }}
          </span>
          <span class="text-meta tabular-nums text-text-muted">
            {{ formatCompact(usedTokens) }} / {{ formatCompact(safeTotal) }}
          </span>
        </div>

        <div class="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
          <div
            class="h-full bg-accent/45 transition-[width] duration-200"
            :style="{ width: `${instructionsPercent}%` }"
          />
          <div
            class="h-full bg-accent transition-[width] duration-200"
            :style="{ width: `${conversationPercent}%` }"
          />
        </div>

        <div class="mt-3 space-y-1.5 text-meta">
          <div class="flex items-center justify-between gap-2">
            <span class="flex items-center gap-2 text-text-secondary">
              <span class="h-2 w-2 rounded-full bg-accent/45" />
              <span>{{ tr('Instructions and tools') }}</span>
            </span>
            <span class="tabular-nums text-text-primary">{{ formatCompact(safeInstructions) }}</span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="flex items-center gap-2 text-text-secondary">
              <span class="h-2 w-2 rounded-full bg-accent" />
              <span>{{ tr('Conversation') }}</span>
            </span>
            <span class="tabular-nums text-text-primary">{{ formatCompact(safeConversation) }}</span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="flex items-center gap-2 text-text-secondary">
              <span class="h-2 w-2 rounded-full border border-text-muted/60" />
              <span>{{ tr('Free') }}</span>
            </span>
            <span class="tabular-nums text-text-primary">{{ formatCompact(freeTokens) }}</span>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>
