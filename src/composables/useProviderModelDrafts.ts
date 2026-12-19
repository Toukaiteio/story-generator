import { ref } from 'vue'
import { useModelCatalog, createCustomModelDraft, defaultBaseUrls } from '@/app'
import { useToast } from '@/composables/useToast'
import type { ModelFieldSource, ModelInputType, ModelSource, ModelConfig, ReasoningEffort, ProviderType } from '@/types/provider'

export interface ModelDraft {
  id: string
  name: string
  tier: 'expert' | 'standard'
  maxTokens: string
  maxTokensSource?: ModelFieldSource
  inputTypes: ModelInputType[]
  inputTypesSource?: ModelFieldSource
  supportsStreaming: boolean
  supportsEmbeddings: boolean
  embeddingDimensions: string
  source: ModelSource
  reasoning: {
    enabled: boolean
    effort: ReasoningEffort
  }
}

export function createDraftFromModel(model: ModelConfig): ModelDraft {
  return {
    id: model.id,
    name: model.name,
    tier: model.tier,
    maxTokens: String(model.maxTokens),
    maxTokensSource: model.maxTokensSource ?? null,
    inputTypes: [...model.inputTypes],
    inputTypesSource: model.inputTypesSource ?? null,
    supportsStreaming: model.supportsStreaming,
    supportsEmbeddings: model.supportsEmbeddings,
    embeddingDimensions: model.embeddingDimensions ? String(model.embeddingDimensions) : '',
    source: model.source,
    reasoning: {
      enabled: model.reasoning?.enabled ?? true,
      effort: model.reasoning?.effort ?? 'medium',
    },
  }
}

export function buildModelsFromDrafts(drafts: ModelDraft[]) {
  const modelsMap = new Map<string, {
    id: string
    name: string
    tier: 'expert' | 'standard'
    maxTokens: number
    maxTokensSource?: ModelFieldSource
    inputTypes: ModelInputType[]
    inputTypesSource?: ModelFieldSource
    supportsStreaming: boolean
    supportsEmbeddings: boolean
    embeddingDimensions: number | null
    source: ModelSource
    reasoning: {
      enabled: boolean
      effort: ReasoningEffort
    }
  }>()

  for (const model of drafts) {
    if (!model.id.trim()) continue
    modelsMap.set(model.id.trim(), {
      id: model.id.trim(),
      name: model.name.trim() || model.id.trim(),
      tier: model.tier,
      maxTokens: Number(model.maxTokens) || 64000,
      maxTokensSource: model.maxTokensSource ?? null,
      inputTypes: model.inputTypes?.length ? model.inputTypes : ['text'],
      inputTypesSource: model.inputTypesSource ?? null,
      supportsStreaming: model.supportsStreaming,
      supportsEmbeddings: model.supportsEmbeddings,
      embeddingDimensions: model.supportsEmbeddings
        ? (Number(model.embeddingDimensions) || null)
        : null,
      source: model.source,
      reasoning: {
        enabled: model.reasoning.enabled,
        effort: model.reasoning.effort,
      },
    })
  }

  return [...modelsMap.values()]
}

export function useProviderModelDrafts(
  getRequest: () => { type: ProviderType; apiKey?: string | null; baseUrl?: string }
) {
  const providerStore = useModelCatalog()
  const toast = useToast()
  const drafts = ref<ModelDraft[]>([])

  function addDraftModel(providerType: ProviderType = getRequest().type) {
    drafts.value.push(createDraftFromModel(createCustomModelDraft(providerType, '', '', 'custom')))
  }

  function removeDraftModel(index: number) {
    drafts.value.splice(index, 1)
  }

  async function syncDraftModels(
    request: { type: ProviderType; apiKey?: string | null; baseUrl?: string } = getRequest(),
    silent = false
  ) {
    try {
      const models = await providerStore.previewModelList({
        type: request.type,
        apiKey: request.apiKey || '',
        baseUrl: request.baseUrl || defaultBaseUrls[request.type],
      })

      const existingCustomModels = drafts.value.filter(model => model.source === 'custom')
      const nextDrafts = new Map<string, ModelDraft>()

      for (const model of models) {
        nextDrafts.set(model.id, createDraftFromModel(model))
      }

      for (const model of existingCustomModels) {
        if (!nextDrafts.has(model.id)) {
          nextDrafts.set(model.id, model)
        }
      }

      drafts.value = [...nextDrafts.values()]
      if (!silent) {
        toast.success('Model list synced')
      }
    } catch (error: any) {
      if (!silent) {
        toast.error(error?.message || 'Failed to sync model list')
      }
    }
  }

  function resetDraftModels(providerType: ProviderType) {
    drafts.value = []
    void syncDraftModels(
      {
        type: providerType,
        apiKey: getRequest().apiKey,
        baseUrl: getRequest().baseUrl,
      },
      true
    )
  }

  function clearDrafts() {
    drafts.value = []
  }

  return {
    drafts,
    addDraftModel,
    removeDraftModel,
    syncDraftModels,
    resetDraftModels,
    clearDrafts,
  }
}
