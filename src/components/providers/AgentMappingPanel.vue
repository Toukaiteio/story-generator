<script setup lang="ts">
import { computed, ref } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useToast } from '@/composables/useToast'
import {
  useModelCatalog,
  useProviderRuntime,
  decodeProviderModelRef,
  encodeProviderModelRef,
} from '@/app'
import { useEmbeddingTest } from '@/composables/useEmbeddingTest'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import BaseTag from '@/components/ui/BaseTag.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import VibeModelPicker from '@/components/workspace/VibeModelPicker.vue'
import {
  Server,
  Plus,
  Zap,
  RefreshCw,
  Bot,
  Sparkles,
  BookOpen,
  Wand2,
  PenTool,
  Pencil,
  CheckCircle,
  XCircle,
  Network,
  Wrench,
} from 'lucide-vue-next'
import type { AgentType } from '@/types/agent'

defineEmits<{
  add: []
}>()

const ui = useUiStore()
const providerStore = useModelCatalog()
const providerManager = useProviderRuntime()
const toast = useToast()

function tr(value: string) {
  return ui.text(value)
}

const roleOptions: Array<{ id: AgentType; label: string; icon: any; description: string }> = [
  { id: 'outline', label: 'Outline Agent', icon: Bot, description: 'Story structure and premise' },
  { id: 'detailer', label: 'Detailer Agent', icon: Wand2, description: 'Refine user-authored story configuration' },
  { id: 'character', label: 'Character Agent', icon: Sparkles, description: 'Character design and relationship setup' },
  { id: 'storyPlanner', label: 'Story Planner Agent', icon: Bot, description: 'Combined planning fallback for outline and cast generation' },
  { id: 'chapterPlanner', label: 'Chapter Planner Agent', icon: BookOpen, description: 'Tool-driven chapter-by-chapter planning' },
  { id: 'chapterTitlePlanner', label: 'Chapter Title Planner Agent', icon: BookOpen, description: 'Generate concise chapter titles from chapter plans' },
  { id: 'writer', label: 'Writer Agent', icon: PenTool, description: 'Chapter drafting and scene writing' },
  { id: 'editingAI', label: 'Editing AI', icon: Pencil, description: 'Chapter audit and issue repair coordination' },
  { id: 'relationshipTracker', label: 'Relationship Tracker', icon: Network, description: 'Extract chapter-by-chapter relationship changes' },
  { id: 'skillAgent', label: 'Skill Agent', icon: Wrench, description: 'Plan, normalize, execute, and verify approved project changes' },
  { id: 'proofreader', label: 'Proofreader Agent', icon: RefreshCw, description: 'Consistency and grammar review' },
  { id: 'polisher', label: 'Polisher Agent', icon: Zap, description: 'Language enhancement and final polish' },
]

const chatModelCount = computed(() =>
  providerStore.modelOptions.filter(option => !option.supportsEmbeddings).length
)
const embeddingModelOptions = computed(() =>
  providerStore.getEmbeddingModelOptions().map(option => ({
    label: option.label,
    value: option.value,
  }))
)

const bulkAgentModelValue = ref('')

const {
  loading: testEmbeddingLoading,
  result: testEmbeddingResult,
  test: testEmbeddingModel,
  clearResult,
} = useEmbeddingTest()

function selectedRoleValue(role: AgentType) {
  const binding = providerStore.getAgentModelBinding(role)
  return binding ? encodeProviderModelRef(binding) : ''
}

function updateRoleModel(role: AgentType, value: string) {
  providerStore.setAgentModelBinding(role, value ? decodeProviderModelRef(value) : null)
}

function applyModelToAllAgents() {
  const modelRef = decodeProviderModelRef(bulkAgentModelValue.value)
  if (!modelRef) {
    toast.warning('Select a model before applying it to all Agents')
    return
  }

  for (const role of roleOptions) {
    providerStore.setAgentModelBinding(role.id, modelRef)
  }
  toast.success('All Agent bindings updated')
}

function selectedEmbeddingValue() {
  const binding = providerStore.getEmbeddingModelBinding()
  return binding ? encodeProviderModelRef(binding) : ''
}

function updateEmbeddingModel(value: string) {
  providerStore.setEmbeddingModelBinding(value ? decodeProviderModelRef(value) : null)
  clearResult()
}
</script>

<template>
  <BaseCard padding="md">
    <div class="flex items-center justify-between gap-3 mb-4">
      <div>
        <h2 class="text-sm font-semibold text-text-primary">{{ tr('Agent Model Mapping') }}</h2>
        <p class="text-xs text-text-secondary mt-0.5">
          {{ tr('Bind a specific model to each Agent role. These settings are saved automatically.') }}
        </p>
      </div>
      <BaseTag variant="accent" size="sm">{{ tr('Role-level configuration') }}</BaseTag>
    </div>

    <div v-if="providerStore.providers.length" class="space-y-4">
      <div class="app-subpanel p-4">
        <div class="flex flex-col gap-3 md:flex-row md:items-end">
          <div class="min-w-0 flex-1">
            <h3 class="text-sm font-semibold text-text-primary">{{ tr('Apply One Model to All Agents') }}</h3>
            <p class="mt-0.5 text-xs text-text-secondary">
              {{ tr('Choose a chat model, then update every Agent binding at once.') }}
            </p>
            <div class="mt-3">
              <VibeModelPicker
                v-model="bulkAgentModelValue"
                variant="inline"
                :fallback-label="chatModelCount ? 'Select model' : 'No models available'"
                :disabled="!chatModelCount"
              />
            </div>
          </div>
          <BaseButton
            variant="primary"
            size="sm"
            class="md:mb-0.5"
            :disabled="!chatModelCount || !bulkAgentModelValue"
            @click="applyModelToAllAgents"
          >
            <Wand2 :size="14" />
            <span>{{ tr('Apply to All Agents') }}</span>
          </BaseButton>
        </div>
      </div>

      <div
        v-for="role in roleOptions"
        :key="role.id"
        class="grid gap-3 md:grid-cols-[220px_minmax(0,1fr)] items-start"
      >
        <div class="flex items-start gap-3">
          <div class="app-icon-tile flex h-9 w-9 shrink-0 items-center justify-center">
            <component :is="role.icon" :size="16" class="text-accent" />
          </div>
          <div>
            <h3 class="text-sm font-medium text-text-primary">{{ tr(role.label) }}</h3>
            <p class="text-xs text-text-secondary mt-0.5">{{ tr(role.description) }}</p>
          </div>
        </div>
        <VibeModelPicker
          :model-value="selectedRoleValue(role.id)"
          :role="role.id"
          variant="inline"
          :fallback-label="chatModelCount ? 'Select model' : 'No models available'"
          :disabled="!chatModelCount"
          @update:model-value="value => updateRoleModel(role.id, value)"
        />
      </div>

      <div class="app-subpanel mt-5 p-4">
        <div class="flex items-center justify-between gap-3 mb-3">
          <div>
            <h3 class="text-sm font-semibold text-text-primary">{{ tr('Embedding Model') }}</h3>
            <p class="text-xs text-text-secondary mt-0.5">
              {{ tr('Used as the default embedding model for Knowledge Base vector and hybrid modes.') }}
            </p>
          </div>
          <BaseTag variant="accent" size="sm">{{ tr('Global default') }}</BaseTag>
        </div>

        <BaseSelect
          :model-value="selectedEmbeddingValue()"
          :options="embeddingModelOptions"
          :placeholder="embeddingModelOptions.length ? 'Select embedding model' : 'No embedding-capable models available'"
          :disabled="!embeddingModelOptions.length"
          @update:model-value="updateEmbeddingModel"
        />

        <div class="mt-3 flex items-start gap-3">
          <BaseButton
            variant="secondary"
            size="sm"
            :disabled="!selectedEmbeddingValue() || testEmbeddingLoading"
            :loading="testEmbeddingLoading"
            @click="testEmbeddingModel"
          >
            <template v-if="!testEmbeddingLoading">
              <Zap :size="14" />
            </template>
            <span>{{ tr('Test') }}</span>
          </BaseButton>

          <div v-if="testEmbeddingResult" class="flex items-center gap-2 text-meta">
            <template v-if="testEmbeddingResult.ok">
              <CheckCircle :size="14" class="text-success shrink-0" />
              <span class="text-text-primary">
                {{ testEmbeddingResult.dimensions }} dimensions
              </span>
              <span class="text-text-muted truncate max-w-[200px]">
                · {{ testEmbeddingResult.modelLabel }}
              </span>
            </template>
            <template v-else>
              <XCircle :size="14" class="text-danger shrink-0" />
              <span class="text-danger truncate max-w-[280px]">
                {{ testEmbeddingResult.error }}
              </span>
            </template>
          </div>
        </div>

        <p class="text-meta text-text-muted mt-2">
          {{ tr('Only models marked as embedding-capable are shown here.') }}
        </p>
      </div>
    </div>

    <EmptyState
      v-else
      :icon="Server"
      title="No providers configured"
      description="Add a provider first, then come back to bind models to each Agent role."
    >
      <template #action>
        <BaseButton variant="primary" size="sm" @click="$emit('add')">
          <Plus :size="14" />
          <span>{{ tr('Add Provider') }}</span>
        </BaseButton>
      </template>
    </EmptyState>
  </BaseCard>
</template>
