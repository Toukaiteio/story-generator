import { ref } from 'vue'
import { builtinModels, defaultProviderNames, useModelCatalog } from '@/app'
import type {
  ModelConfig,
  ModelFieldSource,
  ModelInputType,
  ModelSource,
  ProviderType,
  ReasoningEffort,
} from '@/types/provider'

export interface ProviderEditorDraftModel {
  id: string
  name: string
  tier: 'expert' | 'standard'
  contextTokens: string
  maxTokens: string
  contextTokensSource?: ModelFieldSource
  maxTokensSource?: ModelFieldSource
  inputTypes: ModelInputType[]
  inputTypesSource?: ModelFieldSource
  supportsStreaming: boolean
  supportsEmbeddings: boolean
  embeddingDimensions: string
  source: ModelSource
  reasoningEnabled: boolean
  reasoningEffort: ReasoningEffort
}

export interface ProviderEditorDraft {
  editingId: string | null
  type: ProviderType
  name: string
  apiKey: string
  baseUrl: string
  models: ProviderEditorDraftModel[]
  manualModelId: string
}

export function toProviderDraftModel(model: ModelConfig, fallbackSource?: ModelSource): ProviderEditorDraftModel {
  return {
    id: model.id,
    name: model.name,
    tier: model.tier,
    contextTokens: model.contextTokens ? String(model.contextTokens) : '',
    maxTokens: String(model.maxTokens),
    contextTokensSource: model.contextTokensSource,
    maxTokensSource: model.maxTokensSource,
    inputTypes: [...model.inputTypes],
    inputTypesSource: model.inputTypesSource,
    supportsStreaming: model.supportsStreaming,
    supportsEmbeddings: model.supportsEmbeddings,
    embeddingDimensions: model.embeddingDimensions ? String(model.embeddingDimensions) : '',
    source: fallbackSource ?? model.source,
    reasoningEnabled: model.reasoning?.enabled ?? true,
    reasoningEffort: model.reasoning?.effort ?? 'medium',
  }
}

const draft = ref<ProviderEditorDraft | null>(null)

export function useProviderEditorDraft() {
  const store = useModelCatalog()

  function beginNew(presetType?: ProviderType): ProviderEditorDraft {
    const current = draft.value
    if (current && current.editingId === null && (!presetType || presetType === current.type)) {
      return current
    }
    const type = presetType ?? 'openai'
    draft.value = {
      editingId: null,
      type,
      name: defaultProviderNames[type],
      apiKey: '',
      baseUrl: '',
      models: builtinModels[type].map(model => toProviderDraftModel(model, 'builtin')),
      manualModelId: '',
    }
    return draft.value
  }

  function beginEdit(providerId: string): ProviderEditorDraft | null {
    const current = draft.value
    if (current && current.editingId === providerId) {
      return current
    }
    const provider = store.getProviderById(providerId)
    if (!provider) return null
    draft.value = {
      editingId: providerId,
      type: provider.type,
      name: provider.name,
      apiKey: provider.apiKey ?? '',
      baseUrl: provider.baseUrl,
      models: provider.models.map(model => toProviderDraftModel(model)),
      manualModelId: '',
    }
    return draft.value
  }

  function clearDraft() {
    draft.value = null
  }

  return { draft, beginNew, beginEdit, clearDraft }
}
