<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Compass, ListChecks, Map, PenLine, Rocket, Wand2 } from 'lucide-vue-next'
import { decodeProviderModelRef, estimateContextTokens, getStudioTools, useModelCatalog, useStoryProject } from '@/app'
import { useStudioAgent } from '@/composables/useStudioAgent'
import { translatePhrase } from '@/i18n'
import StudioViewHeader from './StudioViewHeader.vue'
import AgentThread from './agent/AgentThread.vue'
import AgentComposer from './agent/AgentComposer.vue'
import AgentProjectPicker from './agent/AgentProjectPicker.vue'
import AgentQuestionCard from './agent/AgentQuestionCard.vue'
import { findDockedTodoMessage } from './agent/toolRows'
import TodoListStatus from '@/components/ui/TodoListStatus.vue'

const emit = defineEmits<{
  created: [projectId: string]
}>()

const tr = translatePhrase
const router = useRouter()
const projectStore = useStoryProject()
const catalog = useModelCatalog()
const agent = useStudioAgent()

const hasProject = computed(() => Boolean(projectStore.activeProject))
const activeProjectName = computed(() => projectStore.activeProject?.name || '')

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
  !agent.messages.value.length && !agent.streaming.value && !agent.busy.value && !agent.pendingQuestion.value,
)

const activeSessionTopic = computed(() =>
  agent.sessions.value.find(item => item.id === agent.activeSessionId.value)?.topic?.trim() || '',
)

const headerTitle = computed(() => {
  if (hasProject.value && activeProjectName.value) {
    return activeSessionTopic.value
      ? `${activeProjectName.value} · ${activeSessionTopic.value}`
      : activeProjectName.value
  }
  return activeSessionTopic.value || tr('New story')
})

const headerMeta = computed(() => (agent.busy.value ? tr('Working') : ''))

const dockedTodoMessage = computed(() => findDockedTodoMessage(agent.messages.value))

const activeTodo = computed(() => {
  const message = dockedTodoMessage.value
  if (!message?.todoItems?.length) return null
  return {
    items: message.todoItems,
    live: Boolean(message.pending && agent.busy.value),
  }
})

const creationSuggestions = [
  { icon: Map, title: 'Write a mystery', detail: 'Start from the central puzzle and the reveal' },
  { icon: Compass, title: 'Write a coming-of-age story', detail: 'Build the plan around the protagonist’s change' },
  { icon: Rocket, title: 'Write a science fiction story', detail: 'Settle the world rules before the plot' },
  { icon: PenLine, title: 'I have detailed settings', detail: 'I will provide characters and plot point by point' },
]

const studioSuggestions = [
  { icon: Map, title: 'Plan the whole story', detail: 'Align the outline and chapter structure before drafting' },
  { icon: PenLine, title: 'Write the next chapter', detail: 'Generate the next chapter and review it before saving' },
  { icon: ListChecks, title: 'Check consistency', detail: 'Compare the story bible, characters, and elements' },
  { icon: Wand2, title: 'Revise a chapter', detail: 'Proofread or polish a specific chapter' },
]

const activeContextTokens = computed(() => {
  const ref = decodeProviderModelRef(model.value)
    ?? catalog.getDefaultModelRefForRole('studioAgent')
  const info = ref ? catalog.getModelByRef(ref) : null
  const tokens = Number(info?.model.contextTokens)
  return Number.isFinite(tokens) && tokens > 0 ? tokens : 128000
})

const instructionsTokens = estimateContextTokens(JSON.stringify(getStudioTools())) + 400

const conversationTokens = computed(() => {
  let total = estimateContextTokens(draft.value)
  for (const message of agent.messages.value) {
    total += estimateContextTokens(message.content || '')
    if (message.reasoning) total += estimateContextTokens(message.reasoning)
  }
  return total
})

const suggestions = computed(() => (hasProject.value ? studioSuggestions : creationSuggestions))

onMounted(() => { void agent.loadSessions() })

function send() {
  void agent.send(id => emit('created', id))
}

function sendPrompt(text: string) {
  if (agent.busy.value) return
  agent.draft.value = text
  send()
}

function selectProjectContext(projectId: string | null) {
  if (agent.busy.value) return
  void agent.newProjectSession(projectId).then(() => {
    void router.replace(projectId ? `/workspace/${projectId}` : '/workspace')
  })
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-surface-1">
    <StudioViewHeader view="agent" :title="headerTitle" :meta="headerMeta" />

    <template v-if="isFresh">
      <div class="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-3 sm:px-6">
        <div class="w-full max-w-[640px] pb-8 sm:pb-12">
          <div class="mb-2 flex items-center px-0.5">
            <AgentProjectPicker
              :projects="projectStore.sortedProjects"
              :active-project="projectStore.activeProject"
              @select="selectProjectContext"
            />
          </div>

          <AgentComposer
            v-model:draft="draft"
            v-model="model"
            v-model:yolo="yolo"
            :busy="agent.busy.value"
            :can-send="agent.canSend.value"
            :context-tokens="activeContextTokens"
            :instructions-tokens="instructionsTokens"
            :conversation-tokens="conversationTokens"
            @send="send"
            @stop="agent.stop"
          />

          <div class="mt-4 space-y-0.5">
            <button
              v-for="suggestion in suggestions"
              :key="suggestion.title"
              type="button"
              class="flex w-full items-start gap-3 rounded-ios px-2.5 py-2.5 text-left transition-colors hover:bg-surface-2"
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
        :docked-todo-message-id="dockedTodoMessage?.id ?? null"
        @answer="agent.answerQuestion"
        @skip-question="agent.skipQuestion"
        @accept-proposal="agent.decideProposal($event, true)"
        @decline-proposal="agent.decideProposal($event, false)"
      />
      <div class="shrink-0 px-3 pb-3 pt-1 sm:px-5 sm:pb-4">
        <div class="mx-auto w-full max-w-[760px]">
          <AgentQuestionCard
            v-if="agent.pendingQuestion.value"
            :question="agent.pendingQuestion.value"
            class="mb-2"
            @answer="agent.answerQuestion"
            @skip="agent.skipQuestion"
          />
          <TodoListStatus
            v-if="activeTodo"
            :key="agent.activeSessionId.value ?? 'draft'"
            :items="activeTodo.items"
            :live="activeTodo.live"
            class="mb-2"
          />
          <AgentComposer
            v-model:draft="draft"
            v-model="model"
            v-model:yolo="yolo"
            :busy="agent.busy.value"
            :can-send="agent.canSend.value"
            :placeholder="hasProject ? undefined : tr('Describe your story idea')"
            :context-tokens="activeContextTokens"
            :instructions-tokens="instructionsTokens"
            :conversation-tokens="conversationTokens"
            @send="send"
            @stop="agent.stop"
          />
        </div>
      </div>
    </template>
  </div>
</template>
