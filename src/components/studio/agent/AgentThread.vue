<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Bot, ChevronRight, Loader2, Sparkles } from 'lucide-vue-next'
import AgentQuestionCard from './AgentQuestionCard.vue'
import AgentProposalCard from './AgentProposalCard.vue'
import AgentWorkLog from './AgentWorkLog.vue'
import type { AgentMessage, PendingQuestion } from '@/composables/useStudioAgent'
import { i18n, translatePhrase } from '@/i18n'

const props = defineProps<{
  messages: AgentMessage[]
  streaming: string
  reasoning: string
  pendingQuestion: PendingQuestion | null
  busy?: boolean
  startedAt?: number | null
}>()

const emit = defineEmits<{
  answer: [value: string]
  skipQuestion: []
  acceptProposal: [id: string]
  declineProposal: [id: string]
}>()

const tr = translatePhrase
const list = ref<HTMLElement | null>(null)
const clock = ref(Date.now())
let timer: number | null = null

function stopTimer() {
  if (timer !== null) {
    window.clearInterval(timer)
    timer = null
  }
}

watch(() => props.busy, busy => {
  stopTimer()
  if (busy) {
    clock.value = Date.now()
    timer = window.setInterval(() => { clock.value = Date.now() }, 1000)
  }
}, { immediate: true })
onBeforeUnmount(stopTimer)

function formatElapsed(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  if (i18n.global.locale.value === 'zh') {
    return minutes ? `${minutes} 分 ${seconds} 秒` : `${seconds} 秒`
  }
  return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`
}

const elapsed = computed(() => props.startedAt ? formatElapsed(clock.value - props.startedAt) : '')
/** Never render a reasoning echo (from older provider output) as assistant prose. */
function displayContent(message: AgentMessage) {
  const reasoning = message.reasoning?.trim()
  if (!reasoning) return message.content
  return message.content.trim() === reasoning ? '' : message.content
}
/** Messages with tools get the chronological work timeline above the final prose. */
function hasToolWork(message: AgentMessage) {
  return Boolean(message.toolStatuses?.length || message.workBlocks?.some(block => block.type === 'tool'))
}
function snippet(text: string) {
  const value = text.replace(/\s+/g, ' ').trim()
  return value.length > 120 ? `${value.slice(0, 120)}…` : value
}
const thinking = computed(() => snippet(props.reasoning))

function scrollToBottom() {
  requestAnimationFrame(() => list.value?.scrollTo({ top: list.value.scrollHeight, behavior: 'smooth' }))
}

watch(
  () => [props.messages.length, props.streaming, props.reasoning, props.pendingQuestion, props.busy],
  scrollToBottom,
  { deep: true },
)
onMounted(scrollToBottom)
</script>

<template>
  <div ref="list" class="min-h-0 flex-1 overflow-y-auto px-4 py-3">
    <div class="mx-auto w-full max-w-[760px] space-y-3">
      <div
        v-for="message in props.messages"
        :key="message.id"
        :class="message.role === 'user' ? 'flex justify-end' : ''"
      >
        <div
          v-if="message.role === 'user'"
          class="max-w-[80%] whitespace-pre-wrap rounded-ios bg-surface-2 px-3.5 py-2 text-body leading-relaxed text-text-primary"
        >
          {{ message.content }}
        </div>

        <div v-else class="min-w-0">
          <div class="mb-1 flex items-center gap-1.5 text-meta text-text-muted">
            <Bot :size="13" class="text-accent" />
            <span class="font-medium text-text-secondary">{{ tr('Agent') }}</span>
          </div>
          <AgentWorkLog
            v-if="hasToolWork(message)"
            :blocks="message.workBlocks"
            :items="message.toolStatuses"
            class="mb-1"
          />

          <div class="whitespace-pre-wrap text-body leading-relaxed text-text-primary">
            <span
              v-if="message.pending && !displayContent(message) && !props.streaming && !hasToolWork(message)"
              class="text-text-muted"
            >{{ tr('Thinking') }}…</span>
            <template v-else>{{ displayContent(message) }}</template>
          </div>

          <details v-if="message.reasoning && !hasToolWork(message)" class="mt-1.5 rounded-ios border border-line bg-surface-2/50 px-2.5 py-1.5">
            <summary class="flex cursor-pointer list-none items-center gap-1.5 text-meta text-text-muted hover:text-text-secondary [&::-webkit-details-marker]:hidden">
              <ChevronRight :size="12" class="shrink-0 transition-transform [[open]_&]:rotate-90" />
              <Sparkles :size="12" class="shrink-0" />
              <span class="shrink-0 font-medium">{{ tr('Reasoning') }}</span>
              <span class="min-w-0 flex-1 truncate text-text-muted/80">{{ snippet(message.reasoning) }}</span>
            </summary>
            <p class="mt-1.5 whitespace-pre-wrap border-t border-line pt-1.5 text-meta leading-relaxed text-text-muted">{{ message.reasoning }}</p>
          </details>

          <div v-if="message.proposals?.length" class="mt-1.5 space-y-1.5">
            <AgentProposalCard
              v-for="proposal in message.proposals"
              :key="proposal.id"
              :proposal="proposal"
              @accept="emit('acceptProposal', proposal.id)"
              @decline="emit('declineProposal', proposal.id)"
            />
          </div>
        </div>
      </div>

      <div v-if="props.streaming" class="min-w-0">
        <div class="mb-1 flex items-center gap-1.5 text-meta text-text-muted">
          <Bot :size="13" class="text-accent" />
          <span class="font-medium text-text-secondary">{{ tr('Agent') }}</span>
        </div>
        <div class="whitespace-pre-wrap text-body leading-relaxed text-text-primary">{{ props.streaming }}</div>
      </div>

      <div v-if="props.busy" class="flex min-w-0 items-center gap-2 pl-1 text-meta text-text-muted">
        <Loader2 :size="12" class="shrink-0 animate-spin text-accent" />
        <span class="shrink-0">{{ tr('Working') }}<template v-if="elapsed"> · {{ elapsed }}</template></span>
        <span v-if="thinking" class="min-w-0 flex-1 truncate">{{ tr('Thinking') }} {{ thinking }}</span>
      </div>

      <AgentQuestionCard
        v-if="props.pendingQuestion"
        :question="props.pendingQuestion"
        @answer="emit('answer', $event)"
        @skip="emit('skipQuestion')"
      />
    </div>
  </div>
</template>
