<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Eye, EyeOff, Pencil, Plus, RefreshCw, Server, X } from 'lucide-vue-next'
import ModelSettingsPanel from './ModelSettingsPanel.vue'
import { builtinModels, defaultBaseUrls, defaultProviderNames, formatTokenLimit, useModelCatalog } from '@/app'
import { useToast } from '@/composables/useToast'
import { toProviderDraftModel, type ProviderEditorDraft } from '@/composables/useProviderEditorDraft'
import { translatePhrase } from '@/i18n'
import type { ModelConfig, ProviderType } from '@/types/provider'

const props = defineProps<{
  draft: ProviderEditorDraft
}>()

const emit = defineEmits<{
  cancel: []
  saved: []
}>()

const tr = translatePhrase
const store = useModelCatalog()
const toast = useToast()

const providerTypes: Array<{ label: string; value: ProviderType }> = [
  { label: 'OpenAI', value: 'openai' },
  { label: 'Responses', value: 'openai-responses' },
  { label: 'Anthropic', value: 'anthropic' },
  { label: 'Google', value: 'google' },
]

const showApiKey = ref(false)
const fetching = ref(false)
const expandedModelId = ref<string | null>(null)
const supportsMaskedText = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-webkit-text-security', 'disc')
const maskApiKey = computed(() => !showApiKey.value && supportsMaskedText)
const apiKeyInputType = computed(() => (!showApiKey.value && !supportsMaskedText ? 'password' : 'text'))

function toggleModelDetails(id: string) {
  expandedModelId.value = expandedModelId.value === id ? null : id
}

function removeModel(index: number) {
  const [removed] = props.draft.models.splice(index, 1)
  if (removed && expandedModelId.value === removed.id) expandedModelId.value = null
}

function useCatalog(type: ProviderType = props.draft.type) {
  props.draft.models = builtinModels[type].map(model => toProviderDraftModel(model, 'builtin'))
}

async function fetchDrafts(type: ProviderType = props.draft.type) {
  if (fetching.value) return
  fetching.value = true
  try {
    const models = await store.previewModelList({
      type,
      apiKey: props.draft.apiKey || '',
      baseUrl: props.draft.baseUrl || defaultBaseUrls[type],
    })
    props.draft.models = models.map(model => toProviderDraftModel(model))
    toast.success('Model list synced')
  } catch (error: any) {
    useCatalog(type)
    toast.warning(error?.message || 'Fetch failed. Built-in catalog loaded instead.')
  } finally {
    fetching.value = false
  }
}

function selectType(type: ProviderType) {
  const prevDefault = defaultProviderNames[props.draft.type]
  props.draft.type = type
  if (!props.draft.editingId && (!props.draft.name.trim() || props.draft.name === prevDefault)) {
    props.draft.name = defaultProviderNames[type]
  }
  if (!props.draft.editingId) {
    void fetchDrafts(type)
  }
}

function addManualModel() {
  const id = props.draft.manualModelId.trim()
  if (!id) return
  if (props.draft.models.some(item => item.id === id)) {
    props.draft.manualModelId = ''
    return
  }
  props.draft.models = [
    {
      id,
      name: id,
      tier: 'standard',
      contextTokens: '',
      maxTokens: '64000',
      inputTypes: ['text'],
      supportsStreaming: true,
      supportsEmbeddings: false,
      embeddingDimensions: '',
      source: 'custom',
      reasoningEnabled: true,
      reasoningEffort: 'medium',
    },
    ...props.draft.models,
  ]
  props.draft.manualModelId = ''
}

function buildModels(): ModelConfig[] {
  const seen = new Map<string, ModelConfig>()
  for (const model of props.draft.models) {
    const id = model.id.trim()
    if (!id) continue
    const contextTokens = Number(model.contextTokens)
    const hasContextTokens = Number.isFinite(contextTokens) && contextTokens > 0
    seen.set(id, {
      id,
      name: model.name.trim() || id,
      tier: model.tier,
      maxTokens: Number(model.maxTokens) || 64000,
      maxTokensSource: model.maxTokensSource,
      contextTokens: hasContextTokens ? Math.trunc(contextTokens) : null,
      contextTokensSource: hasContextTokens ? model.contextTokensSource ?? null : null,
      inputTypes: model.inputTypes?.length ? model.inputTypes : ['text'],
      inputTypesSource: model.inputTypesSource,
      supportsStreaming: model.supportsStreaming,
      supportsEmbeddings: model.supportsEmbeddings,
      embeddingDimensions: model.supportsEmbeddings ? Number(model.embeddingDimensions) || null : null,
      source: model.source,
      reasoning: { enabled: model.reasoningEnabled, effort: model.reasoningEffort },
    })
  }
  return [...seen.values()]
}

function saveProvider() {
  const models = buildModels()
  const name = props.draft.name.trim()
  if (!name) {
    toast.warning('Provider name is required')
    return
  }
  if (!models.length) {
    toast.warning('Fetch models or add one manually')
    return
  }
  const payload = {
    type: props.draft.type,
    name,
    apiKey: props.draft.apiKey,
    baseUrl: props.draft.baseUrl || defaultBaseUrls[props.draft.type],
    models,
  }
  try {
    if (props.draft.editingId) {
      store.updateProviderConfig(props.draft.editingId, payload)
      toast.success('Provider updated')
    } else {
      store.addProvider(payload)
      toast.success('Provider added')
    }
    emit('saved')
  } catch (error: any) {
    toast.error(error?.message || 'Failed to save provider')
  }
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
      <div>
        <span class="mb-1.5 block text-meta font-medium text-text-secondary">{{ tr('Protocol') }}</span>
        <div class="grid grid-cols-4 gap-1 rounded-lg bg-surface-2/70 p-0.5">
          <button
            v-for="item in providerTypes"
            :key="item.value"
            type="button"
            class="h-7 rounded-md px-1.5 text-2xs font-medium transition-colors"
            :class="draft.type === item.value ? 'bg-surface-1 text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'"
            @click="selectType(item.value)"
          >
            {{ item.label }}
          </button>
        </div>
      </div>

      <div class="space-y-3 rounded-xl border border-line bg-surface-1 p-3.5">
        <div class="space-y-1">
          <label for="provider-name-input" class="block text-meta font-medium text-text-secondary">{{ tr('Provider name') }}</label>
          <input
            id="provider-name-input"
            v-model="draft.name"
            type="text"
            autocomplete="off"
            class="h-9 w-full rounded-lg border border-line bg-surface-1 px-3 text-caption text-text-primary outline-none transition-colors focus:border-accent/50"
            :placeholder="defaultProviderNames[draft.type]"
          />
        </div>

        <div class="space-y-1">
          <label for="provider-api-key-input" class="block text-meta font-medium text-text-secondary">{{ tr('API key') }}</label>
          <div class="flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface-1 px-3 transition-colors focus-within:border-accent/50">
            <input
              id="provider-api-key-input"
              v-model="draft.apiKey"
              :type="apiKeyInputType"
              :class="['min-w-0 flex-1 bg-transparent text-caption text-text-primary outline-none placeholder:text-text-muted', maskApiKey ? 'app-masked-input' : '']"
              :autocomplete="apiKeyInputType === 'password' ? 'new-password' : 'off'"
              autocapitalize="off"
              autocorrect="off"
              spellcheck="false"
              placeholder="sk-..."
            />
            <button
              type="button"
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-2 hover:text-text-primary"
              :aria-label="tr(showApiKey ? 'Hide API key' : 'Show API key')"
              @click="showApiKey = !showApiKey"
            >
              <EyeOff v-if="showApiKey" :size="14" />
              <Eye v-else :size="14" />
            </button>
          </div>
        </div>

        <div class="space-y-1">
          <label for="provider-base-url-input" class="block text-meta font-medium text-text-secondary">{{ tr('Base URL') }}</label>
          <input
            id="provider-base-url-input"
            v-model="draft.baseUrl"
            type="url"
            autocomplete="off"
            class="h-9 w-full rounded-lg border border-line bg-surface-1 px-3 text-caption text-text-primary outline-none transition-colors focus:border-accent/50"
            :placeholder="defaultBaseUrls[draft.type]"
          />
        </div>
      </div>

      <div class="overflow-hidden rounded-xl border border-line bg-surface-1">
        <div class="flex items-center justify-between gap-2 border-b border-line/60 bg-surface-2/30 px-3.5 py-2">
          <span class="text-meta font-medium text-text-secondary">{{ tr('Models') }} ({{ draft.models.length }})</span>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface-1 px-2 text-2xs font-medium text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
              @click="useCatalog()"
            >
              <Server :size="12" />
              <span>{{ tr('Catalog') }}</span>
            </button>
            <button
              type="button"
              class="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface-1 px-2 text-2xs font-medium text-text-primary transition-colors hover:bg-surface-2 disabled:opacity-50"
              :disabled="fetching"
              @click="fetchDrafts()"
            >
              <RefreshCw :size="12" :class="fetching ? 'animate-spin' : ''" />
              <span>{{ tr('Fetch models') }}</span>
            </button>
          </div>
        </div>

        <div class="flex items-center gap-1.5 border-b border-line/60 px-3 py-2">
          <input
            v-model="draft.manualModelId"
            type="text"
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            class="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface-1 px-2.5 text-caption text-text-primary outline-none focus:border-accent/50"
            :placeholder="tr('Add model manually')"
            @keydown.enter.prevent="addManualModel"
          />
          <button
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-line bg-surface-1 px-2.5 text-meta font-medium text-text-primary transition-colors hover:bg-surface-2 disabled:opacity-40"
            :disabled="!draft.manualModelId.trim()"
            @click="addManualModel"
          >
            <Plus :size="13" />
            <span>{{ tr('Add') }}</span>
          </button>
        </div>

        <div class="max-h-60 divide-y divide-line/50 overflow-y-auto">
          <div v-for="(model, index) in draft.models" :key="`${model.id}-${index}`" class="px-3.5 py-2">
            <div class="flex items-center gap-2">
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  <span class="truncate text-caption font-medium text-text-primary">{{ model.name || model.id }}</span>
                  <span class="shrink-0 rounded bg-surface-2 px-1 py-0.5 text-2xs text-text-muted">{{ model.source }}</span>
                </div>
                <p class="mt-0.5 text-2xs leading-relaxed text-text-muted">
                  {{ formatTokenLimit(model.contextTokens) }} {{ tr('Context window') }} · {{ formatTokenLimit(model.maxTokens) }} {{ tr('Max output') }} · {{ model.inputTypes.map(type => tr(type)).join(', ') }}
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  class="flex h-7 w-7 items-center justify-center rounded-lg transition-colors"
                  :class="expandedModelId === model.id ? 'bg-accent-subtle text-accent' : 'text-text-muted hover:bg-surface-2 hover:text-text-primary'"
                  :title="tr('Edit')"
                  :aria-label="tr('Edit')"
                  @click="toggleModelDetails(model.id)"
                >
                  <Pencil :size="13" />
                </button>
                <button
                  type="button"
                  class="flex h-7 w-7 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-danger-subtle hover:text-danger"
                  :aria-label="tr('Remove')"
                  @click="removeModel(index)"
                >
                  <X :size="13" />
                </button>
              </div>
            </div>
            <div v-if="expandedModelId === model.id" class="mt-2 rounded-lg border border-line/80 bg-surface-2/40 p-2.5">
              <ModelSettingsPanel :model="model" />
            </div>
          </div>
          <p v-if="!draft.models.length" class="px-3 py-5 text-center text-meta text-text-muted">
            {{ tr('Fetch models to build the list') }}
          </p>
        </div>
      </div>
    </div>

    <div class="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-surface-1 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      <button
        type="button"
        class="h-8 rounded-lg border border-line bg-surface-1 px-3.5 text-caption font-medium text-text-secondary transition-colors hover:bg-surface-2"
        @click="emit('cancel')"
      >
        {{ tr('Cancel') }}
      </button>
      <button
        type="button"
        class="app-key-action h-8 gap-1.5 px-4 text-caption"
        @click="saveProvider"
      >
        <Check :size="14" />
        <span>{{ tr('Save') }}</span>
      </button>
    </div>
  </div>
</template>
