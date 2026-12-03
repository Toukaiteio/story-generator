<script setup lang="ts">
import { computed, watch } from 'vue'
import { BookOpen, Compass, Map, PenLine, Plus, Rocket, Sparkles, Trash2, X } from 'lucide-vue-next'
import type { VibeConversationHistoryEntry } from '@/app'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import BaseSegmented from '@/components/ui/BaseSegmented.vue'
import AgentComposer from './agent/AgentComposer.vue'
import AgentThread from './agent/AgentThread.vue'
import { useStoryCreationAgent } from '@/composables/useStoryCreationAgent'
import { translatePhrase } from '@/i18n'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  created: [projectId: string]
}>()

const tr = translatePhrase
const agent = useStoryCreationAgent()

const lengthOptions = computed(() => [
  { label: tr('Novella'), value: '12' },
  { label: tr('Novel'), value: '24' },
  { label: tr('Long'), value: '48' },
])

const draft = computed({
  get: () => agent.draft.value,
  set: value => { agent.draft.value = value },
})

const model = computed({
  get: () => agent.modelValue.value,
  set: value => { agent.modelValue.value = value },
})

const isFresh = computed(() =>
  !agent.messages.value.length && !agent.streaming.value && !agent.busy.value && !agent.pendingQuestion.value,
)

const suggestions = [
  { icon: Map, title: 'Write a mystery', detail: 'Start from the central puzzle and the reveal' },
  { icon: Compass, title: 'Write a coming-of-age story', detail: 'Build the plan around the protagonist’s change' },
  { icon: Rocket, title: 'Write a science fiction story', detail: 'Settle the world rules before the plot' },
  { icon: PenLine, title: 'I have detailed settings', detail: 'I will provide characters and plot point by point' },
]

watch(() => props.modelValue, value => {
  if (value) void agent.loadSessions()
  else {
    agent.stop()
    void agent.saveActive()
  }
}, { immediate: true })

function sessionTopic(entry: VibeConversationHistoryEntry) {
  return entry.topic?.trim() || tr('New chat')
}

function close() {
  emit('update:modelValue', false)
}

function send() {
  agent.send(id => {
    emit('created', id)
    close()
  })
}

function sendPrompt(text: string) {
  if (agent.busy.value) return
  agent.draft.value = text
  send()
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="props.modelValue" class="fixed inset-0 z-[100] flex bg-surface-0/80 backdrop-blur-sm">
        <div class="m-3 flex min-h-0 flex-1 overflow-hidden rounded-ios-lg border border-line bg-surface-1 shadow-ios-lg">
          <aside class="hidden w-[240px] shrink-0 flex-col gap-4 overflow-y-auto border-r border-line bg-surface-2/40 p-4 md:flex">
            <div class="flex items-center gap-2">
              <span class="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-text-inverse shadow-ios-pill">
                <Sparkles :size="17" />
              </span>
              <div>
                <p class="text-caption font-semibold text-text-primary">{{ tr('New story with Agent') }}</p>
                <p class="text-meta text-text-muted">{{ tr('Describe your idea, answer a few questions') }}</p>
              </div>
            </div>

            <div class="space-y-2">
              <p class="text-meta font-medium text-text-secondary">{{ tr('Length') }}</p>
              <BaseSegmented
                :model-value="String(agent.chapterCount.value)"
                :options="lengthOptions"
                @update:model-value="agent.chapterCount.value = Number($event)"
              />
            </div>

            <div class="space-y-2">
              <p class="text-meta font-medium text-text-secondary">{{ tr('Language') }}</p>
              <BaseSegmented
                :model-value="agent.language.value"
                :options="[
                  { label: '中文', value: '中文' },
                  { label: 'English', value: 'English' },
                ]"
                @update:model-value="agent.language.value = $event"
              />
            </div>

            <div class="space-y-2">
              <p class="text-meta font-medium text-text-secondary">{{ tr('Writing style') }}</p>
              <BaseSelect
                :model-value="agent.styleId.value"
                :options="agent.styleOptions.value"
                @update:model-value="agent.styleId.value = $event"
              />
            </div>

            <div class="min-h-0 space-y-1">
              <div class="flex items-center justify-between">
                <p class="text-meta font-medium text-text-secondary">{{ tr('History') }}</p>
                <button
                  type="button"
                  class="flex h-5 w-5 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-surface-1 hover:text-text-primary"
                  :aria-label="tr('New chat')"
                  :title="tr('New chat')"
                  @click="agent.newSession"
                >
                  <Plus :size="13" />
                </button>
              </div>
              <div class="max-h-[190px] space-y-0.5 overflow-y-auto">
                <div
                  v-for="entry in agent.sessions.value"
                  :key="entry.id"
                  class="group flex items-center gap-1 rounded-ios px-1.5 py-1"
                  :class="entry.id === agent.activeSessionId.value ? 'bg-surface-1' : 'hover:bg-surface-1/60'"
                >
                  <button
                    type="button"
                    class="min-w-0 flex-1 truncate text-left text-meta"
                    :class="entry.id === agent.activeSessionId.value ? 'text-text-primary' : 'text-text-secondary'"
                    :title="sessionTopic(entry)"
                    @click="agent.selectSession(entry.id)"
                  >
                    {{ sessionTopic(entry) }}
                  </button>
                  <button
                    type="button"
                    class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-text-muted opacity-0 transition-opacity hover:text-danger group-hover:opacity-100"
                    :aria-label="tr('Delete')"
                    @click="agent.removeSession(entry.id)"
                  >
                    <Trash2 :size="12" />
                  </button>
                </div>
              </div>
            </div>

            <div class="mt-auto flex items-start gap-2 rounded-ios bg-surface-1 p-3 text-meta leading-relaxed text-text-muted">
              <BookOpen :size="14" class="mt-0.5 shrink-0 text-accent" />
              <span>{{ tr('The agent will ask about genre, premise and tone, then build the full plan for you.') }}</span>
            </div>
          </aside>

          <div class="flex min-h-0 min-w-0 flex-1 flex-col">
            <header class="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
              <p class="truncate text-body font-semibold text-text-primary">{{ tr('New story with Agent') }}</p>
              <button class="app-icon-button" :aria-label="tr('Close')" @click="close">
                <X :size="18" />
              </button>
            </header>

            <div v-if="isFresh" class="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6">
              <div class="w-full max-w-[600px] pb-10">
                <div class="mb-2.5 flex items-center gap-2 px-1 text-meta text-text-muted">
                  <span class="font-medium text-text-secondary">{{ tr('Agent') }}</span>
                  <span>·</span>
                  <span>{{ tr('New story') }}</span>
                </div>

                <AgentComposer
                  v-model:draft="draft"
                  v-model="model"
                  :busy="agent.busy.value"
                  :can-send="agent.canSend.value"
                  :placeholder="tr('Describe your story idea')"
                  @send="send"
                  @stop="agent.stop"
                />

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

            <template v-else>
              <AgentThread
                :messages="agent.messages.value"
                :streaming="agent.streaming.value"
                reasoning=""
                :pending-question="agent.pendingQuestion.value"
                :busy="agent.busy.value"
                :started-at="agent.startedAt.value"
                @answer="agent.submitAnswer"
                @skip-question="agent.submitAnswer('')"
              />
              <div class="shrink-0 px-5 pb-4 pt-1">
                <div class="mx-auto w-full max-w-[760px]">
                  <AgentComposer
                    v-model:draft="draft"
                    v-model="model"
                    :busy="agent.busy.value"
                    :can-send="agent.canSend.value"
                    :placeholder="tr('Describe your story idea')"
                    @send="send"
                    @stop="agent.stop"
                  />
                </div>
              </div>
            </template>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
