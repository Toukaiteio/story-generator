import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { AgentType } from '@/types/agent'
import type { ModelConfig, ProviderConfig, ProviderModelRef, ProviderType } from '@/types/provider'
import { writeJsonStorage } from '@/lib/storage'
import { useUiStore } from './ui'
import {
  createProviderIdFromName,
  decodeProviderModelRef,
  defaultBaseUrls,
  defaultReasoningConfig,
  encodeProviderModelRef,
  formatModelLabel,
} from '@/services/provider/catalog'
import {
  AGENT_MODEL_STORAGE_KEY,
  EMBEDDING_MODEL_STORAGE_KEY,
  MODEL_CONTEXT_STORAGE_KEY,
  PROVIDER_STORAGE_KEY,
  TOOL_WORKFLOW_SETTINGS_STORAGE_KEY,
  applyModelContextOverridesToProvider,
  cloneModel,
  contextOverrideKey,
  findModelForRef,
  isUsableChatModelRef,
  isValidEmbeddingModelRef,
  isValidModelRef,
  loadAgentBindings,
  loadEmbeddingModelBinding,
  loadModelContextOverrides,
  loadProviders,
  loadToolWorkflowSettings,
  mergeModelSets,
  mergeRefreshedModels,
  normalizeChapterMinWords,
  normalizeChapterPipeline,
  normalizeIssueSeverityThreshold,
  normalizeInlineContextTokens,
  normalizeInlineMaxOutputTokens,
  normalizeMaxToolCallRounds,
  pickEmbeddingModelRef,
  pickModelRefForRole,
  previewModelList,
  requestModelList,
  revertModelContextToken,
  setManualModelLimits,
  sanitizeModel,
  setManualContextToken,
  uniqueProviderId,
} from './providerHelpers'
import type { ChapterPipeline, IssueSeverityThreshold } from './providerHelpers'

export type { ChapterPipeline, IssueSeverityThreshold }

export const useProviderStore = defineStore('provider', () => {
  const loaded = loadProviders()
  const providers = ref<ProviderConfig[]>(loaded.providers)
  const agentModelBindings = ref<Record<AgentType, ProviderModelRef | null>>(loadAgentBindings())
  const embeddingModelBinding = ref<ProviderModelRef | null>(loadEmbeddingModelBinding())
  const modelContextOverrides = ref<Record<string, number>>(loadModelContextOverrides())
  const toolWorkflowSettings = ref(loadToolWorkflowSettings())
  const syncingProviderIds = ref<string[]>([])
  const providerWarnings = ref<string[]>(loaded.warnings)

  function persistProvidersNow() {
    writeJsonStorage(PROVIDER_STORAGE_KEY, providers.value)
  }

  function persistAgentBindingsNow() {
    writeJsonStorage(AGENT_MODEL_STORAGE_KEY, agentModelBindings.value)
  }

  function persistEmbeddingBindingNow() {
    writeJsonStorage(EMBEDDING_MODEL_STORAGE_KEY, embeddingModelBinding.value)
  }

  function persistModelContextOverridesNow() {
    writeJsonStorage(MODEL_CONTEXT_STORAGE_KEY, modelContextOverrides.value)
  }

  const modelOptions = computed(() =>
    providers.value
      .filter(provider => provider.isActive)
      .flatMap(provider =>
        provider.models.map(model => ({
          value: encodeProviderModelRef({ providerId: provider.id, modelId: model.id }),
          label: formatModelLabel(provider.id, model.name),
          providerId: provider.id,
          modelId: model.id,
          providerName: provider.id,
          modelName: model.name,
          source: model.source,
          supportsEmbeddings: model.supportsEmbeddings,
          embeddingDimensions: model.embeddingDimensions ?? null,
        }))
      )
  )

  const embeddingModelOptions = computed(() =>
    modelOptions.value.filter(option => option.supportsEmbeddings)
  )

  watch(providers, value => writeJsonStorage(PROVIDER_STORAGE_KEY, value), { deep: true, flush: 'sync' })
  watch(agentModelBindings, value => writeJsonStorage(AGENT_MODEL_STORAGE_KEY, value), { deep: true, flush: 'sync' })
  watch(embeddingModelBinding, value => writeJsonStorage(EMBEDDING_MODEL_STORAGE_KEY, value), { deep: true, flush: 'sync' })
  watch(modelContextOverrides, value => writeJsonStorage(MODEL_CONTEXT_STORAGE_KEY, value), { deep: true, flush: 'sync' })
  watch(toolWorkflowSettings, value => writeJsonStorage(TOOL_WORKFLOW_SETTINGS_STORAGE_KEY, value), { deep: true, flush: 'sync' })

  function applyOverridesToProvider(provider: ProviderConfig) {
    applyModelContextOverridesToProvider(modelContextOverrides.value, provider)
  }

  function applyModelContextOverrides() {
    for (const provider of providers.value) {
      applyOverridesToProvider(provider)
    }
  }

  function reapplyModelContextOverridesForProvider(providerId: string) {
    const provider = getProviderById(providerId)
    if (!provider) return false
    applyOverridesToProvider(provider)
    return true
  }

  function normalizeProviderModels(provider: ProviderConfig) {
    const customModels = provider.models.filter(model => model.source === 'custom')
    const merged = mergeModelSets(
      provider.models.filter(model => model.source !== 'custom'),
      customModels
    )
    provider.models = merged
  }

  function getUniqueProviderIdForName(name: string) {
    const baseId = createProviderIdFromName(name)
    const usedIds = new Set(providers.value.map(provider => provider.id))
    return uniqueProviderId(baseId, usedIds)
  }

  function addProvider(data: { type: ProviderType; apiKey?: string | null; baseUrl: string; models?: ModelConfig[]; name?: string }) {
    const name = data.name?.trim()
    if (!name) {
      throw new Error('Provider name is required')
    }

    const baseId = createProviderIdFromName(name)
    const id = getUniqueProviderIdForName(name)
    if (id !== baseId) {
      providerWarnings.value = [...providerWarnings.value, `Provider ID "${baseId}" already exists. Saved as "${id}" instead.`]
    }

    const provider: ProviderConfig = {
      id,
      type: data.type,
      name,
      apiKey: data.apiKey ?? '',
      baseUrl: data.baseUrl,
      models: data.models?.length ? data.models.map(cloneModel) : [],
      isActive: true,
      lastSyncedAt: null,
    }

    providers.value.push(provider)
    ensureAgentModelBindings()
    ensureEmbeddingModelBinding()
    applyOverridesToProvider(provider)
    persistProvidersNow()
    return provider
  }

  function updateProviderName(providerId: string, name: string) {
    const provider = getProviderById(providerId)
    if (!provider) throw new Error('Provider not found')

    const nextName = name.trim()
    if (!nextName) throw new Error('Provider name cannot be empty')

    provider.name = nextName
    return provider
  }

  function updateProviderConfig(
    providerId: string,
    data: {
      type: ProviderType
      name: string
      apiKey?: string | null
      baseUrl: string
      models: ModelConfig[]
    }
  ) {
    const provider = getProviderById(providerId)
    if (!provider) throw new Error('Provider not found')

    const nextName = data.name.trim()
    if (!nextName) throw new Error('Provider name cannot be empty')
    if (!data.models.length) throw new Error('Provider must have at least one model')

    provider.type = data.type
    provider.name = nextName
    provider.apiKey = data.apiKey ?? ''
    provider.baseUrl = data.baseUrl.trim() || defaultBaseUrls[data.type]
    provider.models = data.models.map(model => sanitizeModel(model, model.source))

    for (const model of provider.models) {
      const key = contextOverrideKey(provider.id, model.id)
      if (model.contextTokensSource === 'manual' && model.contextTokens) {
        modelContextOverrides.value[key] = model.contextTokens
      } else {
        delete modelContextOverrides.value[key]
      }
    }

    applyOverridesToProvider(provider)
    ensureAgentModelBindings()
    ensureEmbeddingModelBinding()
    persistProvidersNow()
    persistModelContextOverridesNow()
    return provider
  }

  function removeProvider(id: string) {
    const index = providers.value.findIndex(provider => provider.id === id)
    if (index === -1) return
    providers.value.splice(index, 1)
    for (const key of Object.keys(modelContextOverrides.value)) {
      if (key.startsWith(`${id}::`)) {
        delete modelContextOverrides.value[key]
      }
    }
    for (const role of Object.keys(agentModelBindings.value) as AgentType[]) {
      const binding = agentModelBindings.value[role]
      if (binding?.providerId === id) {
        agentModelBindings.value[role] = pickModelRefForRole(providers.value, role)
      }
    }
    ensureAgentModelBindings()
    ensureEmbeddingModelBinding()
    persistProvidersNow()
    persistModelContextOverridesNow()
  }

  function getProviderForTier(tier: 'expert' | 'standard'): ProviderConfig | null {
    return providers.value.find(provider => provider.isActive && provider.models.some(model => model.tier === tier)) ?? null
  }

  function getProviderById(providerId: string) {
    return providers.value.find(provider => provider.id === providerId) ?? null
  }

  function getModelByRef(ref: ProviderModelRef | null) {
    if (!ref) return null
    const provider = getProviderById(ref.providerId)
    if (!provider) return null
    const model = findModelForRef(provider, ref)
    if (!model) return null
    return { provider, model }
  }

  function getModelLabel(ref: ProviderModelRef | null) {
    const match = getModelByRef(ref)
    if (!match) return ''
    return formatModelLabel(match.provider.id, match.model.name)
  }

  function isActiveChatModelRef(ref: ProviderModelRef | null) {
    return isUsableChatModelRef(providers.value, ref)
  }

  function getAgentModelBinding(role: AgentType) {
    return agentModelBindings.value[role] ?? null
  }

  function setAgentModelBinding(role: AgentType, ref: ProviderModelRef | null) {
    agentModelBindings.value[role] = ref
    persistAgentBindingsNow()
  }

  function getEmbeddingModelBinding() {
    return embeddingModelBinding.value
  }

  function setEmbeddingModelBinding(ref: ProviderModelRef | null) {
    embeddingModelBinding.value = ref
    persistEmbeddingBindingNow()
  }

  function ensureAgentModelBindings() {
    let changed = false
    for (const role of Object.keys(agentModelBindings.value) as AgentType[]) {
      if (!isValidModelRef(providers.value, agentModelBindings.value[role])) {
        agentModelBindings.value[role] = pickModelRefForRole(providers.value, role)
        changed = true
      }
    }

    if (changed) {
      persistAgentBindingsNow()
    }
  }

  function ensureEmbeddingModelBinding() {
    if (isValidEmbeddingModelRef(providers.value, embeddingModelBinding.value)) {
      return
    }

    embeddingModelBinding.value = pickEmbeddingModelRef(providers.value)
    persistEmbeddingBindingNow()
  }

  function getModelOptionsForRole(role: AgentType) {
    const preferred = getAgentModelBinding(role)
    return modelOptions.value.map(option => ({
      ...option,
      selected: preferred?.providerId === option.providerId && preferred?.modelId === option.modelId,
    }))
  }

  function getEmbeddingModelOptions() {
    const preferred = getEmbeddingModelBinding()
    return embeddingModelOptions.value.map(option => ({
      ...option,
      selected: preferred?.providerId === option.providerId && preferred?.modelId === option.modelId,
    }))
  }

  async function refreshProviderModels(providerId: string) {
    const provider = getProviderById(providerId)
    if (!provider) throw new Error('Provider not found')

    if (!syncingProviderIds.value.includes(providerId)) {
      syncingProviderIds.value.push(providerId)
    }

    try {
      const remoteModels = await requestModelList(provider)
      if (!remoteModels.length) {
        throw new Error(`${provider.name} returned no models`)
      }

      const customModels = provider.models.filter(model => model.source === 'custom')
      provider.models = mergeRefreshedModels(provider.models, remoteModels, customModels)
      applyOverridesToProvider(provider)
      provider.lastSyncedAt = new Date().toISOString()
      ensureAgentModelBindings()
      ensureEmbeddingModelBinding()
      persistProvidersNow()
      return provider.models
    } catch (error) {
      normalizeProviderModels(provider)
      throw error
    } finally {
      syncingProviderIds.value = syncingProviderIds.value.filter(id => id !== providerId)
    }
  }

  async function refreshAllProviderModels() {
    const results = await Promise.allSettled(
      providers.value.map(provider => refreshProviderModels(provider.id))
    )

    return results
  }

  function addCustomModel(providerId: string, model: Partial<ModelConfig> & { id: string; name: string }) {
    const provider = getProviderById(providerId)
    if (!provider) throw new Error('Provider not found')

    const nextModel = sanitizeModel({
      ...model,
      source: 'custom',
      reasoning: model.reasoning ?? defaultReasoningConfig(),
    }, 'custom')

    const index = provider.models.findIndex(item => item.id === nextModel.id)
    if (index === -1) {
      provider.models.push(nextModel)
    } else {
      provider.models[index] = nextModel
    }

    provider.lastSyncedAt = provider.lastSyncedAt ?? new Date().toISOString()
    ensureAgentModelBindings()
    ensureEmbeddingModelBinding()
    applyOverridesToProvider(provider)
    persistProvidersNow()
    return nextModel
  }

  function getDefaultModelRefForRole(role: AgentType) {
    return pickModelRefForRole(providers.value, role)
  }

  function selectedChatModelRef(): ProviderModelRef | null {
    try {
      const ui = useUiStore()
      const ref = decodeProviderModelRef(ui.vibeModelRef)
      return isUsableChatModelRef(providers.value, ref) ? ref : null
    } catch {
      return null
    }
  }

  function getAvailableModelRefForRole(role: AgentType, preferred?: ProviderModelRef | null) {
    if (isUsableChatModelRef(providers.value, preferred ?? null)) {
      return preferred ?? null
    }

    const selected = selectedChatModelRef()
    if (selected) return selected

    return getDefaultModelRefForRole(role)
  }

  function requireAgentModelRef(role: AgentType) {
    const selected = selectedChatModelRef()
    if (selected) return selected

    const fallback = getDefaultModelRefForRole(role)
    if (!fallback) {
      throw new Error(`No model available for ${role}. Please configure a provider first.`)
    }
    return fallback
  }

  function resolveModelRef(value: string | ProviderModelRef | null | undefined) {
    if (!value) return null
    if (typeof value === 'string') return decodeProviderModelRef(value)
    return value
  }

  function isRefreshingProvider(providerId: string) {
    return syncingProviderIds.value.includes(providerId)
  }

  function setModelContextTokens(providerId: string, modelId: string, contextTokens: number | null) {
    const provider = getProviderById(providerId)
    if (!provider) return false
    if (!setManualContextToken(provider, modelContextOverrides.value, modelId, contextTokens)) {
      return false
    }
    if (import.meta.env.DEV) {
      console.debug('[providerStore] setModelContextTokens', { providerId, modelId, contextTokens })
    }
    persistProvidersNow()
    persistModelContextOverridesNow()
    return true
  }

  function clearModelContextTokens(providerId: string, modelId: string) {
    const provider = getProviderById(providerId)
    if (!provider) return false
    if (!revertModelContextToken(provider, modelContextOverrides.value, modelId)) {
      return false
    }
    if (import.meta.env.DEV) {
      console.debug('[providerStore] clearModelContextTokens', { providerId, modelId })
    }
    persistProvidersNow()
    persistModelContextOverridesNow()
    return true
  }

  function setModelLimits(
    providerId: string,
    modelId: string,
    patch: {
      contextTokens?: number | null
      maxTokens?: number | null
      inputTypes?: ModelConfig['inputTypes']
      reasoning?: ModelConfig['reasoning']
    },
  ) {
    const provider = getProviderById(providerId)
    if (!provider) return false
    if (!setManualModelLimits(provider, modelContextOverrides.value, modelId, patch)) return false
    persistProvidersNow()
    persistModelContextOverridesNow()
    return true
  }

  /** Clears manual overrides and pulls the upstream values again. */
  async function revertModelLimits(providerId: string, modelId: string) {
    const provider = getProviderById(providerId)
    const model = provider?.models.find(item => item.id === modelId)
    if (!provider || !model) return false
    revertModelContextToken(provider, modelContextOverrides.value, modelId)
    model.maxTokensSource = null
    model.inputTypesSource = null
    persistProvidersNow()
    persistModelContextOverridesNow()
    try {
      await refreshProviderModels(providerId)
    } catch {
      // Keep the cleared manual flags; the next sync fills upstream values.
    }
    return true
  }

  function setMaxToolCallRounds(rounds: number) {
    toolWorkflowSettings.value = {
      ...toolWorkflowSettings.value,
      maxToolCallRounds: normalizeMaxToolCallRounds(rounds),
    }
  }

  function setMinIssueSeverity(severity: IssueSeverityThreshold) {
    toolWorkflowSettings.value = {
      ...toolWorkflowSettings.value,
      minIssueSeverity: normalizeIssueSeverityThreshold(severity),
    }
  }

  function setInlineMaxOutputTokens(tokens: number) {
    toolWorkflowSettings.value = {
      ...toolWorkflowSettings.value,
      inlineMaxOutputTokens: normalizeInlineMaxOutputTokens(tokens),
    }
  }

  function setInlineContextTokens(tokens: number) {
    toolWorkflowSettings.value = {
      ...toolWorkflowSettings.value,
      inlineContextTokens: normalizeInlineContextTokens(tokens),
    }
  }

  function setChapterMinWords(words: number) {
    toolWorkflowSettings.value = {
      ...toolWorkflowSettings.value,
      chapterMinWords: normalizeChapterMinWords(words),
    }
  }

  function setChapterPipeline(pipeline: ChapterPipeline) {
    toolWorkflowSettings.value = {
      ...toolWorkflowSettings.value,
      chapterPipeline: normalizeChapterPipeline(pipeline),
    }
  }

  ensureAgentModelBindings()
  ensureEmbeddingModelBinding()
  applyModelContextOverrides()

  return {
    providers,
    agentModelBindings,
    embeddingModelBinding,
    toolWorkflowSettings,
    syncingProviderIds,
    providerWarnings,
    modelOptions,
    embeddingModelOptions,
    addProvider,
    getUniqueProviderIdForName,
    updateProviderName,
    updateProviderConfig,
    removeProvider,
    getProviderForTier,
    getProviderById,
    getModelByRef,
    getModelLabel,
    isActiveChatModelRef,
    getAgentModelBinding,
    setAgentModelBinding,
    getEmbeddingModelBinding,
    setEmbeddingModelBinding,
    ensureAgentModelBindings,
    ensureEmbeddingModelBinding,
    reapplyModelContextOverridesForProvider,
    getModelOptionsForRole,
    getEmbeddingModelOptions,
    refreshProviderModels,
    refreshAllProviderModels,
    previewModelList,
    addCustomModel,
    getDefaultModelRefForRole,
    getAvailableModelRefForRole,
    requireAgentModelRef,
    resolveModelRef,
    isRefreshingProvider,
    setModelContextTokens,
    clearModelContextTokens,
    setModelLimits,
    revertModelLimits,
    setMaxToolCallRounds,
    setMinIssueSeverity,
    setInlineMaxOutputTokens,
    setInlineContextTokens,
    setChapterMinWords,
    setChapterPipeline,
  }
})
