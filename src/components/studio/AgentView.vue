<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { BookOpen, ListChecks, Map, PenLine, Wand2 } from 'lucide-vue-next'
import { useWorkspaceUi } from '@/app'
import { useStudioAgent } from '@/composables/useStudioAgent'
import { translatePhrase } from '@/i18n'
import StudioViewHeader from './StudioViewHeader.vue'
import AgentThread from './agent/AgentThread.vue'
import AgentComposer from './agent/AgentComposer.vue'
import AgentSidePanel from './agent/AgentSidePanel.vue'

const emit = defineEmits<{
  openChapter: [id: string]
}>()

const tr = translatePhrase
const ui = useWorkspaceUi()
const agent = useStudioAgent()

const title = computed(() => agent.activeSessionId.value
  ? (agent.sessions.value.find(session => session.id === agent.activeSessionId.value)?.topic?.trim() || tr('New chat'))
  : tr('Agent workspace'))

const draft = computed({
  get: () => agent.draft.value,
  set: value => { agent.draft.value = value },
})

const model = computed({
  get: () => agent.modelValue.value,
  set: value => { agent.modelValue.value = value },
})

const yolo = computed({
  get: () => agent.yoloMode.value,
  set: value => { agent.yoloMode.value = value },
})

const isFresh = computed(() =>
  !agent.messages.value.length && !agent.streaming.value && !agent.busy.value,
)

const pendingProposalId = computed(() =>
  agent.proposalLog.value.find(entry => entry.status === 'pending')?.id ?? null,
)

const quickIntents = ['Plan the whole story', 'Write the next chapter']

const suggestions = [
  { icon: Map, title: 'Plan the whole story', detail: 'Align the outline and chapter structure before drafting' },
  { icon: PenLine, title: 'Write one chapter', detail: 'Generate the next chapter and review it before saving' },
  { icon: ListChecks, title: 'Check consistency', detail: 'Compare the story bible, characters, and elements' },
  { icon: Wand2, title: 'Revise a chapter', detail: 'Proofread or polish a specific chapter' },
  { icon: BookOpen, title: 'Read the story bible', detail: 'Inspect the outline and current state of the book' },
]

onMounted(() => { void agent.loadSessions() })

function sendPrompt(text: string) {
  if (agent.busy.value) return
  agent.draft.value = text
  void agent.send()
}

function openView(view: 'story' | 'manuscript' | 'elements') {
  ui.workspaceView = view
}

function openChapter(id: string) {
  ui.workspaceChapterId = id
  emit('openChapter', id)
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <StudioViewHeader view="agent" :title="title" :meta="agent.busy.value ? tr('Editing story') : ''" />

    <div class="flex min-h-0 flex-1 overflow-hidden">
      <div class="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-1">
        <template v-if="isFresh">
          <div class="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6">
            <div class="w-full max-w-[640px] pb-12">
              <div class="mb-2.5 flex items-center gap-2 px-1 text-meta text-text-muted">
                <span class="font-medium text-text-secondary">{{ tr('Agent') }}</span>
                <span>·</span>
                <span>{{ tr('Whole book') }}</span>
              </div>

              <AgentComposer
                v-model:draft="draft"
                v-model="model"
                v-model:yolo="yolo"
                :busy="agent.busy.value"
                :can-send="agent.canSend.value"
                @send="agent.send"
                @stop="agent.stop"
              />

              <div class="mt-2 flex flex-wrap gap-1.5 px-1">
                <button
                  v-for="intent in quickIntents"
                  :key="intent"
                  type="button"
                  class="h-8 rounded-full border border-line bg-surface-1 px-3 text-meta text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
                  @click="sendPrompt(intent)"
                >
                  {{ tr(intent) }}
                </button>
              </div>

              <div class="mt-5 space-y-0.5">
                <button
                  v-for="suggestion in suggestions"
                  :key="suggestion.title"
                  type="button"
                  class="flex w-full items-start gap-3 rounded-ios px-2 py-2.5 text-left transition-colors hover:bg-surface-2"
                  @click="sendPrompt(suggestion.title)"
                >
                  <component :is="suggestion.icon" :size="16" class="mt-0.5 shrink-0 text-text-muted" />
                  <span class="min-w-0">
                    <span class="text-caption font-medium text-text-primary">{{ tr(suggestion.title) }}</span>
                    <span class="ml-2 text-meta text-text-muted">{{ tr(suggestion.detail) }}</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </template>

        <template v-else>
          <AgentThread
            :messages="agent.messages.value"
            :streaming="agent.streaming.value"
            :reasoning="agent.reasoning.value"
            :pending-question="agent.pendingQuestion.value"
            :busy="agent.busy.value"
            :started-at="agent.startedAt.value"
            @answer="agent.answerQuestion"
            @skip-question="agent.skipQuestion"
            @accept-proposal="agent.decideProposal($event, true)"
            @decline-proposal="agent.decideProposal($event, false)"
          />
          <div class="shrink-0 px-5 pb-4 pt-1">
            <div class="mx-auto w-full max-w-[760px]">
              <AgentComposer
                v-model:draft="draft"
                v-model="model"
                v-model:yolo="yolo"
                :busy="agent.busy.value"
                :can-send="agent.canSend.value"
                @send="agent.send"
                @stop="agent.stop"
              />
            </div>
          </div>
        </template>
      </div>

      <AgentSidePanel
        class="hidden xl:flex"
        :entries="agent.proposalLog.value"
        :pending-id="pendingProposalId"
        @accept="agent.decideProposal($event, true)"
        @decline="agent.decideProposal($event, false)"
        @open-view="openView"
        @open-chapter="openChapter"
      />
    </div>
  </div>
</template>
