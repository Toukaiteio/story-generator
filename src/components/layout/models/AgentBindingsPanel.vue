<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ChevronRight, Wrench, Zap } from 'lucide-vue-next'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { decodeProviderModelRef, encodeProviderModelRef, useModelCatalog } from '@/app'
import { useToast } from '@/composables/useToast'
import { translatePhrase } from '@/i18n'
import type { AgentType } from '@/types/agent'

const tr = translatePhrase
const store = useModelCatalog()
const toast = useToast()

const roleGroups: Array<{ id: string; label: string; roles: AgentType[] }> = [
  { id: 'writing', label: 'Main writing', roles: ['writer', 'editingAI'] },
  {
    id: 'planning',
    label: 'Agent & Planning',
    roles: ['studioAgent', 'storyPlanner', 'outline', 'detailer', 'character', 'chapterPlanner', 'chapterTitlePlanner', 'skillAgent'],
  },
  { id: 'review', label: 'Review & Extraction', roles: ['proofreader', 'polisher', 'relationshipTracker'] },
]

const roleOptions: Array<{ id: AgentType; label: string }> = [
  { id: 'studioAgent', label: 'Agent' },
  { id: 'outline', label: 'Outline' },
  { id: 'detailer', label: 'Detailer' },
  { id: 'character', label: 'Character' },
  { id: 'chapterPlanner', label: 'Chapter planner' },
  { id: 'chapterTitlePlanner', label: 'Chapter titles' },
  { id: 'writer', label: 'Writer' },
  { id: 'editingAI', label: 'Editing' },
  { id: 'relationshipTracker', label: 'Relationships' },
  { id: 'skillAgent', label: 'Skill agent' },
  { id: 'proofreader', label: 'Proofreader' },
  { id: 'polisher', label: 'Polisher' },
]

const bulkModel = ref('')
const fineTuneOpen = ref(false)
const testingEmbedding = ref(false)
const embeddingTest = ref<{ ok: boolean; dimensions?: number; error?: string; label?: string } | null>(null)

const modelSelectOptions = computed(() =>
  store.modelOptions.map(option => ({ label: option.label, value: option.value })),
)

const embeddingOptions = computed(() =>
  store.modelOptions
    .filter(option => option.supportsEmbeddings)
    .map(option => ({ label: option.label, value: option.value })),
)

const embeddingValue = computed(() => {
  const binding = store.getEmbeddingModelBinding()
  return binding ? encodeProviderModelRef(binding) : ''
})

function roleValue(role: AgentType) {
  const binding = store.getAgentModelBinding(role)
  return binding ? encodeProviderModelRef(binding) : ''
}

function setRole(role: AgentType, value: string) {
  store.setAgentModelBinding(role, value ? decodeProviderModelRef(value) : null)
}

function groupValue(roles: AgentType[]) {
  for (const role of roles) {
    const value = roleValue(role)
    if (value) return value
  }
  return ''
}

function setRoleGroup(roles: AgentType[], value: string) {
  const ref = value ? decodeProviderModelRef(value) : null
  for (const role of roles) {
    store.setAgentModelBinding(role, ref)
  }
}

function applyBulkModel() {
  const ref = decodeProviderModelRef(bulkModel.value)
  if (!ref) return
  for (const role of roleOptions) store.setAgentModelBinding(role.id, ref)
  toast.success('All roles updated')
}

function setEmbedding(value: string) {
  store.setEmbeddingModelBinding(value ? decodeProviderModelRef(value) : null)
}

async function testEmbedding() {
  const binding = store.getEmbeddingModelBinding()
  if (!binding || testingEmbedding.value) return
  testingEmbedding.value = true
  embeddingTest.value = null
  const match = store.getModelByRef(binding)
  if (!match) {
    embeddingTest.value = { ok: false, error: tr('Embedding model not found') }
    testingEmbedding.value = false
    return
  }

  const baseUrl = match.provider.baseUrl.replace(/\/+$/, '')
  const apiKey = match.provider.apiKey ?? ''
  try {
    const response = match.provider.type === 'google'
      ? await fetch(`${baseUrl}/v1beta/models/${binding.modelId}:embedContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(apiKey ? { 'x-goog-api-key': apiKey } : {}) },
          body: JSON.stringify({ content: { parts: [{ text: 'Hello, world!' }] } }),
        })
      : await fetch(`${baseUrl}/embeddings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
          body: JSON.stringify({ model: binding.modelId, input: 'Hello, world!' }),
        })

    if (!response.ok) throw new Error(`${response.status} ${await response.text().catch(() => '')}`.trim())
    const payload = await response.json()
    const embedding = match.provider.type === 'google' ? payload?.embedding?.values : payload?.data?.[0]?.embedding
    if (!Array.isArray(embedding)) throw new Error(tr('No embedding returned'))
    embeddingTest.value = { ok: true, dimensions: embedding.length, label: match.model.name }
    toast.success(`${tr('Test passed')} · ${embedding.length} ${tr('dimensions')}`)
  } catch (error: any) {
    embeddingTest.value = { ok: false, error: error?.message || tr('Embedding test failed') }
    toast.error(error?.message || 'Embedding test failed')
  } finally {
    testingEmbedding.value = false
  }
}
</script>

<template>
  <div class="space-y-4">
    <div class="rounded-xl border border-line bg-surface-1 p-3.5">
      <p class="mb-2 text-meta font-medium text-text-secondary">{{ tr('Apply to all roles') }}</p>
      <div class="flex items-center gap-2">
        <BaseSelect
          v-model="bulkModel"
          class="min-w-0 flex-1"
          :options="modelSelectOptions"
          :placeholder="tr('Pick one model for every role')"
        />
        <button
          type="button"
          class="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3 text-caption font-medium text-text-primary transition-colors hover:bg-surface-3 disabled:opacity-45"
          :disabled="!bulkModel"
          @click="applyBulkModel"
        >
          <Wrench :size="14" />
          <span>{{ tr('Apply') }}</span>
        </button>
      </div>
    </div>

    <div class="divide-y divide-line/60 overflow-hidden rounded-xl border border-line bg-surface-1">
      <div v-for="group in roleGroups" :key="group.id" class="p-3.5">
        <p class="mb-1.5 text-meta font-medium text-text-secondary">{{ tr(group.label) }}</p>
        <BaseSelect
          :model-value="groupValue(group.roles)"
          :options="modelSelectOptions"
          :placeholder="tr('No model')"
          @update:model-value="value => setRoleGroup(group.roles, value)"
        />
      </div>
    </div>

    <div class="rounded-xl border border-line bg-surface-1 p-3.5">
      <p class="mb-1.5 text-meta font-medium text-text-secondary">{{ tr('Embedding model') }}</p>
      <div class="flex items-center gap-2">
        <BaseSelect
          :model-value="embeddingValue"
          :options="embeddingOptions"
          :placeholder="tr('No embedding model')"
          class="min-w-0 flex-1"
          @update:model-value="setEmbedding"
        />
        <button
          type="button"
          class="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3 text-caption font-medium text-text-primary transition-colors hover:bg-surface-3 disabled:opacity-45"
          :disabled="!embeddingValue || testingEmbedding"
          @click="testEmbedding"
        >
          <Zap :size="14" :class="testingEmbedding ? 'animate-pulse text-accent' : ''" />
          <span>{{ tr('Test') }}</span>
        </button>
      </div>
      <p v-if="embeddingTest" class="mt-2 text-meta" :class="embeddingTest.ok ? 'text-success' : 'text-danger'">
        {{ embeddingTest.ok ? `${embeddingTest.dimensions} ${tr('dimensions')} · ${embeddingTest.label}` : embeddingTest.error }}
      </p>
    </div>

    <div class="overflow-hidden rounded-xl border border-line bg-surface-1">
      <button
        type="button"
        class="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-caption font-medium text-text-secondary transition-colors hover:bg-surface-2/40 hover:text-text-primary"
        @click="fineTuneOpen = !fineTuneOpen"
      >
        <span>{{ tr('Fine-tune per role') }}</span>
        <ChevronDown v-if="fineTuneOpen" :size="15" />
        <ChevronRight v-else :size="15" />
      </button>

      <div v-if="fineTuneOpen" class="divide-y divide-line/60 border-t border-line/60">
        <div v-for="role in roleOptions" :key="role.id" class="px-3.5 py-2.5">
          <p class="mb-1 text-meta font-medium text-text-secondary">{{ tr(role.label) }}</p>
          <BaseSelect
            :model-value="roleValue(role.id)"
            :options="modelSelectOptions"
            :placeholder="tr('No model')"
            @update:model-value="value => setRole(role.id, value)"
          />
        </div>
      </div>
    </div>
  </div>
</template>
