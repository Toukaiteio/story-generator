<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Bot, ChevronRight, Loader2, Sparkles } from 'lucide-vue-next'
import AgentMarkdown from './AgentMarkdown.vue'
import AgentQuestionCard from './AgentQuestionCard.vue'
import AgentProposalCard from './AgentProposalCard.vue'
import AgentWorkLog from './AgentWorkLog.vue'
import TodoListStatus from '@/components/ui/TodoListStatus.vue'
import { resolveWorkTimeline, segmentTimeline, type TimelineSegment } from './toolRows'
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
/** The pending message owns the live stream, so the turn renders under one Agent header. */
function contentOf(message: AgentMessage) {
  const content = displayContent(message)
  if (content.trim()) return content
  return message.pending ? props.streaming : ''
}
/** Messages with tools get the chronological work timeline. */
function hasToolWork(message: AgentMessage) {
  return Boolean(message.toolStatuses?.length || message.workBlocks?.some(block => block.type === 'tool'))
}

interface MessageTimelineView {
  segments: TimelineSegment[]
  hasContentSegments: boolean
  unmatchedProposals: NonNullable<AgentMessage['proposals']>
}

const messageTimelines = computed(() => {
  const map = new Map<string, MessageTimelineView>()
  for (const message of props.messages) {
    if (message.role !== 'assistant') continue
    const timeline = resolveWorkTimeline(
      message.workBlocks,
      message.toolStatuses,
      message.proposals,
      { live: Boolean(message.pending && props.busy) },
    )
    const reasoning = message.reasoning?.trim()
    const rows = timeline.rows.filter(row => {
      if (row.type !== 'content') return true
      const text = row.block.text?.trim() ?? ''
      if (!text) return false
      return !(reasoning && text === reasoning)
    })
    const segments = segmentTimeline(rows)
    map.set(message.id, {
      segments,
      hasContentSegments: segments.some(segment => segment.type === 'content'),
      unmatchedProposals: hasToolWork(message)
        ? timeline.unmatchedProposals
        : (message.proposals ?? []),
    })
  }
  return map
})

function viewOf(message: AgentMessage): MessageTimelineView {
  return messageTimelines.value.get(message.id) ?? {
    segments: [],
    hasContentSegments: false,
    unmatchedProposals: message.proposals ?? [],
  }
}

function hasAssistantBody(message: AgentMessage) {
  return Boolean(
    contentOf(message).trim()
    || hasToolWork(message)
    || viewOf(message).hasContentSegments
    || message.todoItems?.length
    || message.reasoning?.trim()
    || message.proposals?.length,
  )
}
function snippet(text: string) {
  const value = text.replace(/\s+/g, ' ').trim()
  return value.length > 120 ? `${value.slice(0, 120)}…` : value
}
const thinking = computed(() => snippet(props.reasoning))

const pendingMessage = computed(() => {
  const last = props.messages[props.messages.length - 1]
  return last?.role === 'assistant' && last.pending ? last : null
})
const isThinking = computed(() => {
  const blocks = pendingMessage.value?.workBlocks ?? []
  const last = blocks[blocks.length - 1]
  return last?.type === 'thinking' && !last.endedAt
})
const hasRunningTool = computed(() => {
  const message = pendingMessage.value
  if (!message) return false
  const blocks = message.workBlocks ?? []
  if (blocks.some(block => block.type === 'tool' && (block.status === 'running' || block.status === 'pending'))) return true
  return (message.toolStatuses ?? []).some(item => item.status === 'running' || item.status === 'pending')
})
/** The running tool row already carries its own spinner; the status line covers deeper phases. */
const showLiveStatus = computed(() => Boolean(props.busy) && (isThinking.value || !hasRunningTool.value))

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
  <div ref="list" class="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-5">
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

        <div v-else-if="hasAssistantBody(message)" class="min-w-0">
          <div class="mb-1 flex items-center gap-1.5 text-meta text-text-muted">
            <Bot :size="13" class="text-accent" />
            <span class="font-medium text-text-secondary">{{ tr('Agent') }}</span>
          </div>
          <template v-if="viewOf(message).hasContentSegments">
            <template v-for="seg in viewOf(message).segments" :key="seg.id">
              <AgentWorkLog
                v-if="seg.type === 'work'"
                :rows="seg.rows"
                :started-at="seg.startedAt"
                :ended-at="seg.endedAt"
                class="my-1"
                @accept-proposal="emit('acceptProposal', $event)"
                @decline-proposal="emit('declineProposal', $event)"
              />
              <AgentMarkdown v-else :text="seg.text" class="my-1" />
            </template>

            <TodoListStatus
              v-if="message.todoItems?.length"
              :items="message.todoItems"
              :live="Boolean(message.pending && props.busy)"
              class="my-1.5"
            />
          </template>

          <template v-else>
            <AgentWorkLog
              v-if="hasToolWork(message)"
              :blocks="message.workBlocks"
              :items="message.toolStatuses"
              :proposals="message.proposals"
              :live="Boolean(message.pending && props.busy)"
              class="mb-1"
              @accept-proposal="emit('acceptProposal', $event)"
              @decline-proposal="emit('declineProposal', $event)"
            />

            <TodoListStatus
              v-if="message.todoItems?.length"
              :items="message.todoItems"
              :live="Boolean(message.pending && props.busy)"
              class="my-1.5"
            />

            <AgentMarkdown v-if="contentOf(message).trim()" :text="contentOf(message)" />
          </template>

          <details v-if="message.reasoning && !hasToolWork(message) && !viewOf(message).segments.some(seg => seg.type === 'work')" class="mt-1.5 rounded-ios border border-[var(--app-border-faint)] bg-surface-2/45 px-2.5 py-1.5">
            <summary class="flex cursor-pointer list-none items-center gap-1.5 text-meta text-text-muted hover:text-text-secondary [&::-webkit-details-marker]:hidden">
              <ChevronRight :size="12" class="shrink-0 transition-transform [[open]_&]:rotate-90" />
              <Sparkles :size="12" class="shrink-0" />
              <span class="shrink-0 font-medium">{{ tr('Reasoning') }}</span>
              <span class="min-w-0 flex-1 truncate text-text-muted/80">{{ snippet(message.reasoning) }}</span>
            </summary>
            <p class="mt-1.5 whitespace-pre-wrap border-t border-[var(--app-border-hairline)] pt-1.5 text-meta leading-relaxed text-text-muted">{{ message.reasoning }}</p>
          </details>

          <div v-if="viewOf(message).unmatchedProposals.length" class="mt-1 space-y-0.5">
            <AgentProposalCard
              v-for="proposal in viewOf(message).unmatchedProposals"
              :key="proposal.id"
              :proposal="proposal"
              @accept="emit('acceptProposal', proposal.id)"
              @decline="emit('declineProposal', proposal.id)"
            />
          </div>
        </div>
      </div>

      <div v-if="showLiveStatus" class="flex min-w-0 items-center gap-2 pl-1 text-meta text-text-muted">
        <Loader2 :size="12" class="shrink-0 animate-spin text-accent" />
        <span class="shrink-0">{{ isThinking ? tr('Thinking') : tr('Working') }}<template v-if="elapsed"> · {{ elapsed }}</template></span>
        <span v-if="isThinking && thinking" class="min-w-0 flex-1 truncate">{{ thinking }}</span>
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
