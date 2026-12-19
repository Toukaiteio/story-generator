import type { AgentType } from '@/types/agent'
import type { ModelConfig, ProviderConfig, ProviderModelRef, ProviderType } from '@/types/provider'
import { readJsonStorage } from '@/lib/storage'
import {
  builtinModels,
  createProviderIdFromName,
  decodeProviderModelRef,
  defaultBaseUrls,
  defaultProviderNames,
  encodeProviderModelRef,
  normalizeFetchedModels,
  normalizeInputTypes,
  normalizeReasoningConfig,
} from '@/services/provider/catalog'

export const PROVIDER_STORAGE_KEY = 'story-generator.providers.v2'
export const AGENT_MODEL_STORAGE_KEY = 'story-generator.agent-model-bindings.v2'
export const EMBEDDING_MODEL_STORAGE_KEY = 'story-generator.embedding-model-binding.v1'
export const MODEL_CONTEXT_STORAGE_KEY = 'story-generator.model-context-overrides.v1'
export const TOOL_WORKFLOW_SETTINGS_STORAGE_KEY = 'story-generator.tool-workflow-settings.v1'
const DEFAULT_MAX_TOOL_CALL_ROUNDS = 16
export const DEFAULT_MAX_OUTPUT_TOKENS = 64000
export const DEFAULT_INLINE_MAX_OUTPUT_TOKENS = DEFAULT_MAX_OUTPUT_TOKENS
export const DEFAULT_INLINE_CONTEXT_TOKENS = 128000

export type IssueSeverityThreshold = 'low' | 'medium' | 'high'

const roleDefaults: Record<AgentType, 'expert' | 'standard'> = {
  outline: 'expert',
  detailer: 'expert',
  character: 'expert',
  storyPlanner: 'expert',
  chapterPlanner: 'expert',
  chapterTitlePlanner: 'expert',
  writer: 'expert',
  editingAI: 'expert',
  proofreader: 'standard',
  polisher: 'standard',
  relationshipTracker: 'standard',
  skillAgent: 'expert',
  studioAgent: 'expert',
}

export function cloneModel(model: ModelConfig): ModelConfig {
  return { ...model }
}

export function sanitizeModel(model: Partial<ModelConfig> & { id: string }, fallbackSource: ModelConfig['source']): ModelConfig {
  const maxTokens = Number(model.maxTokens)
  const contextTokens = model.contextTokens != null ? Number(model.contextTokens) : null
  return {
    id: model.id,
    name: model.name?.trim() || model.id,
    tier: model.tier === 'standard' ? 'standard' : 'expert',
    maxTokens: Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : DEFAULT_MAX_OUTPUT_TOKENS,
    maxTokensSource: model.maxTokensSource ?? null,
    contextTokens: contextTokens && Number.isFinite(contextTokens) && contextTokens > 0 ? contextTokens : null,
    contextTokensSource: model.contextTokensSource ?? null,
    inputTypes: normalizeInputTypes(model.inputTypes),
    inputTypesSource: model.inputTypesSource ?? null,
    supportsStreaming: model.supportsStreaming ?? true,
    supportsEmbeddings: model.supportsEmbeddings ?? false,
    embeddingDimensions: model.supportsEmbeddings
      ? (Number.isFinite(model.embeddingDimensions) && Number(model.embeddingDimensions) > 0
        ? Number(model.embeddingDimensions)
        : null)
      : null,
    source: model.source ?? fallbackSource,
    reasoning: normalizeReasoningConfig(model.reasoning),
  }
}

function normalizeProviderType(type?: string): ProviderType {
  if (type === 'anthropic' || type === 'google' || type === 'openai-responses') return type
  return 'openai'
}

function sanitizeProvider(provider: Partial<ProviderConfig>): ProviderConfig {
  const type = normalizeProviderType(provider.type)
  const builtinIds = new Set(builtinModels[type].map(model => model.id))
  const models = Array.isArray(provider.models) && provider.models.length
    ? provider.models.map(model => sanitizeModel(model, builtinIds.has(model.id) ? 'builtin' : 'custom'))
    : []

  return {
    id: provider.id?.trim() || createProviderIdFromName(provider.name?.trim() || defaultProviderNames[type]),
    type,
    name: provider.name?.trim() || defaultProviderNames[type],
    apiKey: provider.apiKey ?? '',
    baseUrl: provider.baseUrl?.trim() || defaultBaseUrls[type],
    models,
    isActive: provider.isActive ?? true,
    lastSyncedAt: provider.lastSyncedAt ?? null,
  }
}

export function uniqueProviderId(baseId: string, usedIds: Set<string>) {
  const normalizedBase = baseId.trim() || 'provider'
  if (!usedIds.has(normalizedBase)) return normalizedBase

  let suffix = 2
  let candidate = `${normalizedBase}_${suffix}`
  while (usedIds.has(candidate)) {
    suffix += 1
    candidate = `${normalizedBase}_${suffix}`
  }
  return candidate
}

function normalizeLoadedProviders(rawProviders: ProviderConfig[]) {
  const usedIds = new Set<string>()
  const warnings: string[] = []

  const providers = rawProviders.map((provider) => {
    const baseId = provider.id?.trim() || createProviderIdFromName(provider.name)
    const id = uniqueProviderId(baseId, usedIds)
    if (id !== baseId) {
      warnings.push(`Duplicate provider ID "${baseId}" detected. It was renamed to "${id}" to keep model labels unique.`)
    }
    usedIds.add(id)
    return { ...provider, id }
  })

  return { providers, warnings }
}

export function loadProviders() {
  const raw = readJsonStorage<Partial<ProviderConfig>[]>(PROVIDER_STORAGE_KEY, [])
  const sanitized = raw.map(provider => sanitizeProvider(provider))
  return normalizeLoadedProviders(sanitized)
}

export function loadAgentBindings(): Record<AgentType, ProviderModelRef | null> {
  const raw = readJsonStorage<Record<string, ProviderModelRef | string | null>>(AGENT_MODEL_STORAGE_KEY, {
    outline: null,
    detailer: null,
    character: null,
    storyPlanner: null,
    chapterPlanner: null,
    chapterTitlePlanner: null,
    'story-planner': null,
    writer: null,
    editingAI: null,
    proofreader: null,
    polisher: null,
    relationshipTracker: null,
    skillAgent: null,
    studioAgent: null,
  })

  return {
    outline: typeof raw.outline === 'string' ? decodeProviderModelRef(raw.outline) : raw.outline,
    detailer: typeof raw.detailer === 'string' ? decodeProviderModelRef(raw.detailer) : raw.detailer,
    character: typeof raw.character === 'string' ? decodeProviderModelRef(raw.character) : raw.character,
    storyPlanner: typeof raw.storyPlanner === 'string'
      ? decodeProviderModelRef(raw.storyPlanner)
      : typeof raw['story-planner'] === 'string'
        ? decodeProviderModelRef(raw['story-planner'])
        : raw.storyPlanner ?? raw['story-planner'] ?? null,
    chapterPlanner: typeof raw.chapterPlanner === 'string'
      ? decodeProviderModelRef(raw.chapterPlanner)
      : raw.chapterPlanner ?? null,
    chapterTitlePlanner: typeof raw.chapterTitlePlanner === 'string'
      ? decodeProviderModelRef(raw.chapterTitlePlanner)
      : (raw.chapterTitlePlanner as any) ?? null,
    writer: typeof raw.writer === 'string' ? decodeProviderModelRef(raw.writer) : raw.writer,
    editingAI: typeof raw.editingAI === 'string' ? decodeProviderModelRef(raw.editingAI) : raw.editingAI ?? null,
    proofreader: typeof raw.proofreader === 'string' ? decodeProviderModelRef(raw.proofreader) : raw.proofreader,
    polisher: typeof raw.polisher === 'string' ? decodeProviderModelRef(raw.polisher) : raw.polisher,
    relationshipTracker: typeof raw.relationshipTracker === 'string'
      ? decodeProviderModelRef(raw.relationshipTracker)
      : raw.relationshipTracker ?? null,
    skillAgent: typeof raw.skillAgent === 'string' ? decodeProviderModelRef(raw.skillAgent) : raw.skillAgent ?? null,
    studioAgent: typeof raw.studioAgent === 'string' ? decodeProviderModelRef(raw.studioAgent) : raw.studioAgent ?? null,
  }
}

export function loadEmbeddingModelBinding(): ProviderModelRef | null {
  const raw = readJsonStorage<ProviderModelRef | string | null>(EMBEDDING_MODEL_STORAGE_KEY, null)
  if (typeof raw === 'string') {
    return decodeProviderModelRef(raw)
  }
  return raw
}

export function loadModelContextOverrides(): Record<string, number> {
  const raw = readJsonStorage<Record<string, number | string | null>>(MODEL_CONTEXT_STORAGE_KEY, {})
  const overrides: Record<string, number> = {}

  for (const [key, value] of Object.entries(raw)) {
    const tokens = Number(value)
    if (Number.isFinite(tokens) && tokens > 0) {
      overrides[key] = tokens
    }
  }

  return overrides
}

export function normalizeMaxToolCallRounds(value: unknown) {
  const rounds = Number(value)
  if (!Number.isFinite(rounds)) return DEFAULT_MAX_TOOL_CALL_ROUNDS
  return Math.max(1, Math.min(Math.trunc(rounds), 64))
}

export function normalizeIssueSeverityThreshold(value: unknown): IssueSeverityThreshold {
  return value === 'medium' || value === 'high' ? value : 'low'
}

export function normalizeInlineMaxOutputTokens(value: unknown) {
  const tokens = Number(value)
  if (!Number.isFinite(tokens)) return DEFAULT_INLINE_MAX_OUTPUT_TOKENS
  return Math.max(1024, Math.min(Math.trunc(tokens), 200000))
}

export function normalizeInlineContextTokens(value: unknown) {
  const tokens = Number(value)
  if (!Number.isFinite(tokens)) return DEFAULT_INLINE_CONTEXT_TOKENS
  return Math.max(4096, Math.min(Math.trunc(tokens), 1000000))
}

export const DEFAULT_CHAPTER_MIN_WORDS = 2000

export function normalizeChapterMinWords(value: unknown) {
  const words = Number(value)
  if (!Number.isFinite(words)) return DEFAULT_CHAPTER_MIN_WORDS
  return Math.max(300, Math.min(Math.trunc(words), 20000))
}

export function loadToolWorkflowSettings() {
  const raw = readJsonStorage<{
    maxToolCallRounds?: number | string
    minIssueSeverity?: string
    inlineMaxOutputTokens?: number | string
    inlineContextTokens?: number | string
    chapterMinWords?: number | string
  }>(TOOL_WORKFLOW_SETTINGS_STORAGE_KEY, {})
  return {
    maxToolCallRounds: normalizeMaxToolCallRounds(raw.maxToolCallRounds),
    minIssueSeverity: normalizeIssueSeverityThreshold(raw.minIssueSeverity),
    inlineMaxOutputTokens: normalizeInlineMaxOutputTokens(raw.inlineMaxOutputTokens),
    inlineContextTokens: normalizeInlineContextTokens(raw.inlineContextTokens),
    chapterMinWords: normalizeChapterMinWords(raw.chapterMinWords),
  }
}

export function mergeModelSets(remoteModels: ModelConfig[], customModels: ModelConfig[]) {
  const merged = new Map<string, ModelConfig>()

  for (const model of remoteModels) {
    merged.set(model.id, cloneModel(model))
  }

  for (const model of customModels) {
    merged.set(model.id, cloneModel(model))
  }

  return [...merged.values()]
}

export function mergeRefreshedModels(existingModels: ModelConfig[], remoteModels: ModelConfig[], customModels: ModelConfig[]) {
  const existingById = new Map(existingModels.map(model => [model.id, model]))

  const mergedRemote = remoteModels.map((model) => {
    const existing = existingById.get(model.id)
    if (!existing) return cloneModel(model)

    // Preserve local user-edited model settings when refreshing remote metadata.
    // Remote sync should not silently reset configured tier/tokens/reasoning.
    return cloneModel({
      ...model,
      name: existing.name || model.name,
      tier: existing.tier || model.tier,
      maxTokens: existing.maxTokensSource === 'manual' && Number.isFinite(existing.maxTokens) && existing.maxTokens > 0
        ? existing.maxTokens
        : model.maxTokens,
      maxTokensSource: existing.maxTokensSource === 'manual' ? 'manual' : model.maxTokensSource,
      supportsStreaming: typeof existing.supportsStreaming === 'boolean' ? existing.supportsStreaming : model.supportsStreaming,
      supportsEmbeddings: typeof existing.supportsEmbeddings === 'boolean' ? existing.supportsEmbeddings : model.supportsEmbeddings,
      embeddingDimensions: existing.supportsEmbeddings
        ? (Number.isFinite(existing.embeddingDimensions) && Number(existing.embeddingDimensions) > 0
          ? Number(existing.embeddingDimensions)
          : model.embeddingDimensions)
        : model.embeddingDimensions,
      reasoning: normalizeReasoningConfig(existing.reasoning ?? model.reasoning),
      contextTokens: existing.contextTokensSource === 'manual' ? existing.contextTokens : model.contextTokens,
      contextTokensSource: existing.contextTokensSource === 'manual'
        ? 'manual'
        : model.contextTokensSource,
      inputTypes: existing.inputTypesSource === 'manual' ? existing.inputTypes : model.inputTypes,
      inputTypesSource: existing.inputTypesSource === 'manual' ? 'manual' : model.inputTypesSource,
    })
  })

  return mergeModelSets(mergedRemote, customModels)
}

export function contextOverrideKey(providerId: string, modelId: string) {
  return encodeProviderModelRef({ providerId, modelId })
}

export function applyModelContextOverridesToProvider(overrides: Record<string, number>, provider: ProviderConfig) {
  const prefix = `${provider.id}::`
  const validModelIds = new Set(provider.models.map(model => model.id))
  for (const key of Object.keys(overrides)) {
    if (!key.startsWith(prefix)) continue
    const modelId = key.slice(prefix.length)
    if (!validModelIds.has(modelId)) {
      delete overrides[key]
    }
  }

  for (const model of provider.models) {
    const tokens = overrides[contextOverrideKey(provider.id, model.id)]
    if (Number.isFinite(tokens) && tokens > 0) {
      model.contextTokens = tokens
      model.contextTokensSource = 'manual'
    }
  }
}

export function setManualContextToken(
  provider: ProviderConfig,
  overrides: Record<string, number>,
  modelId: string,
  contextTokens: number | null
) {
  const model = provider.models.find(m => m.id === modelId)
  if (!model) return false
  if (contextTokens && contextTokens > 0) {
    model.contextTokens = contextTokens
    model.contextTokensSource = 'manual'
    overrides[contextOverrideKey(provider.id, modelId)] = contextTokens
  } else {
    delete overrides[contextOverrideKey(provider.id, modelId)]
    model.contextTokens = null
    model.contextTokensSource = null
  }
  return true
}

export function revertModelContextToken(provider: ProviderConfig, overrides: Record<string, number>, modelId: string) {
  const model = provider.models.find(m => m.id === modelId)
  if (!model) return false
  const fallback = inferContextTokensForModel(provider.type, modelId)
  delete overrides[contextOverrideKey(provider.id, modelId)]
  model.contextTokens = fallback
  model.contextTokensSource = fallback ? 'fallback' : null
  return true
}

/** Applies user-edited context, output budget, and input modalities to one model. */
export function setManualModelLimits(
  provider: ProviderConfig,
  overrides: Record<string, number>,
  modelId: string,
  patch: {
    contextTokens?: number | null
    maxTokens?: number | null
    inputTypes?: ModelConfig['inputTypes']
    reasoning?: ModelConfig['reasoning']
  },
) {
  const model = provider.models.find(m => m.id === modelId)
  if (!model) return false
  if (patch.contextTokens !== undefined) {
    setManualContextToken(provider, overrides, modelId, patch.contextTokens)
  }
  if (patch.maxTokens !== undefined) {
    if (patch.maxTokens && patch.maxTokens > 0) {
      model.maxTokens = Math.trunc(patch.maxTokens)
      model.maxTokensSource = 'manual'
    } else {
      model.maxTokensSource = null
    }
  }
  if (patch.inputTypes !== undefined) {
    model.inputTypes = normalizeInputTypes(patch.inputTypes)
    model.inputTypesSource = 'manual'
  }
  if (patch.reasoning !== undefined) {
    model.reasoning = normalizeReasoningConfig(patch.reasoning)
  }
  return true
}

function inferContextTokensForModel(providerType: ProviderType, modelId: string): number | null {
  const openaiTable: Record<string, number> = {
    'gpt-6.3-astra': 1050000, 'gpt-6.2-astra': 1050000, 'gpt-6.2-sol': 1050000,
    'gpt-6.1-sol': 1050000, 'gpt-6.1-terra': 1050000, 'gpt-6-luna': 1050000,
    'gpt-6-astra': 1050000, 'gpt-6-sol': 1050000,
    'gpt-4o': 128000, 'gpt-4o-mini': 128000, 'gpt-4-turbo': 128000,
    'gpt-4': 8192, 'gpt-4-32k': 32768, 'gpt-3.5-turbo': 16385,
    'o1': 200000, 'o1-mini': 128000, 'o1-pro': 200000,
    'o3': 200000, 'o3-mini': 200000, 'o4-mini': 200000,
    'gpt-4.1': 1047576, 'gpt-4.1-mini': 1047576, 'gpt-4.1-nano': 1047576,
    'gpt-5': 1047576, 'gpt-5-mini': 1047576, 'gpt-5-nano': 1047576,
    'text-embedding-3-small': 8192, 'text-embedding-3-large': 8192,
  }
  const anthropicTable: Record<string, number> = {
    'claude-fable-5-2': 1000000, 'claude-fable-5-1': 1000000, 'claude-fable-5': 1000000,
    'claude-opus-5-5': 1000000, 'claude-opus-5': 1000000,
    'claude-sonnet-5-5': 1000000, 'claude-sonnet-5': 1000000, 'claude-haiku-5-5': 1000000,
    'claude-opus-4-20250514': 200000, 'claude-sonnet-4-20250514': 200000,
    'claude-haiku-4-20250414': 200000, 'claude-3-5-sonnet-20241022': 200000,
    'claude-3-5-haiku-20241022': 200000, 'claude-3-opus-20240229': 200000,
  }
  const id = modelId.toLowerCase()
  const googleTable: Record<string, number> = {
    'gemini-4-carbon': 1048576, 'gemini-4-neon': 1048576, 'gemini-4-hydrogen': 1048576,
    'gemini-4-argon': 1048576, 'gemini-3.8-flash': 1048576,
    'gemini-2.5-pro': 1048576, 'gemini-2.5-flash': 1048576,
    'gemini-2.0-flash': 1048576, 'gemini-2.0-flash-lite': 1048576,
    'gemini-1.5-pro': 2097152, 'gemini-1.5-flash': 1048576,
    'gemini-embedding-2': 8192, 'gemini-embedding-001': 2048, 'text-embedding-004': 2048,
  }
  const table = providerType === 'openai' || providerType === 'openai-responses' ? openaiTable : providerType === 'google' ? googleTable : anthropicTable
  if (table[id]) return table[id]
  if (id.includes('embedding')) return null
  if (providerType === 'openai' || providerType === 'openai-responses') {
    if (id.includes('gpt-6')) return 1050000
    if (id.includes('gpt-4.1') || id.includes('gpt-5')) return 1047576
    if (id.includes('gpt-4o') || id.includes('gpt-4-turbo')) return 128000
    if (id.includes('o1') || id.includes('o3') || id.includes('o4')) return 200000
    if (id.includes('gpt-4')) return 8192
    if (id.includes('gpt-3.5')) return 16385
  }
  if (providerType === 'anthropic') {
    if (/claude-(fable|opus|sonnet|haiku)-5(?:-|$)/.test(id)) return 1000000
    if (id.includes('claude')) return 200000
  }
  if (providerType === 'google') {
    if (id.includes('gemini-4')) return 1048576
    if (id.includes('gemini')) return 1048576
  }
  return null
}

export function findModelForRef(provider: ProviderConfig, ref: ProviderModelRef | null) {
  if (!ref) return null
  return provider.models.find(model =>
    model.id === ref.modelId ||
    model.id === `${ref.providerId}/${ref.modelId}` ||
    (ref.modelId.includes('/') && model.id === ref.modelId.split('/').pop()) ||
    model.id.split('/').pop() === ref.modelId
  ) ?? null
}

export function isValidModelRef(providers: ProviderConfig[], ref: ProviderModelRef | null) {
  if (!ref) return false
  const provider = providers.find(item => item.id === ref.providerId && item.isActive)
  return !!provider && !!findModelForRef(provider, ref)
}

export function isUsableChatModelRef(providers: ProviderConfig[], ref: ProviderModelRef | null) {
  if (!ref) return false
  const provider = providers.find(item => item.id === ref.providerId && item.isActive)
  const model = provider ? findModelForRef(provider, ref) : null
  return !!model && !model.supportsEmbeddings
}

export function isValidEmbeddingModelRef(providers: ProviderConfig[], ref: ProviderModelRef | null) {
  if (!ref) return false
  const provider = providers.find(item => item.id === ref.providerId && item.isActive)
  return !!provider?.models.some(model => model.id === ref.modelId && model.supportsEmbeddings)
}

export function pickModelRefForRole(providers: ProviderConfig[], role: AgentType): ProviderModelRef | null {
  const preferredTier = roleDefaults[role]
  const activeProviders = providers.filter(provider => provider.isActive)

  const preferredProvider = activeProviders.find(provider => provider.models.some(model => model.tier === preferredTier))
    ?? activeProviders.find(provider => provider.models.length > 0)

  if (!preferredProvider) return null

  const preferredModel = preferredProvider.models.find(model => model.tier === preferredTier)
    ?? preferredProvider.models[0]

  if (!preferredModel) return null

  return {
    providerId: preferredProvider.id,
    modelId: preferredModel.id,
  }
}

export function pickEmbeddingModelRef(providers: ProviderConfig[]): ProviderModelRef | null {
  const activeProviders = providers.filter(provider => provider.isActive)
  const preferredProvider = activeProviders.find(provider => provider.models.some(model => model.supportsEmbeddings))
  if (!preferredProvider) return null

  const preferredModel = preferredProvider.models.find(model => model.supportsEmbeddings)
  if (!preferredModel) return null

  return {
    providerId: preferredProvider.id,
    modelId: preferredModel.id,
  }
}

function buildModelListEndpoints(type: ProviderType, baseUrl: string) {
  const normalizedBase = baseUrl.replace(/\/+$/, '')
  const endpoints = type === 'anthropic'
    ? [
        normalizedBase.endsWith('/v1') ? `${normalizedBase}/models` : `${normalizedBase}/v1/models`,
        normalizedBase.endsWith('/v1') ? `${normalizedBase.replace(/\/v1$/, '')}/v1/models` : `${normalizedBase}/models`,
      ]
    : type === 'google'
      ? [
          `${normalizedBase}/v1beta/models`,
          `${normalizedBase}/v1/models`,
        ]
      : [
          `${normalizedBase}/models`,
          normalizedBase.endsWith('/v1') ? `${normalizedBase.replace(/\/v1$/, '')}/v1/models` : `${normalizedBase}/v1/models`,
        ]

  return [...new Set(endpoints.filter(Boolean))]
}

async function fetchDirectModelList(provider: ProviderConfig) {
  const baseUrl = provider.baseUrl.replace(/\/+$/, '')
  const apiKey = provider.apiKey || ''
  if (!baseUrl) {
    throw new Error('Base URL is required')
  }

  const headers: Record<string, string> = {}
  if ((provider.type === 'openai' || provider.type === 'openai-responses') && apiKey) {
    headers.Authorization = `Bearer ${apiKey}`
  } else if (provider.type === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01'
    headers['anthropic-dangerous-direct-browser-access'] = 'true'
    if (apiKey) headers['x-api-key'] = apiKey
  } else if (provider.type === 'google' && apiKey) {
    headers['x-goog-api-key'] = apiKey
  }

  const endpoints = buildModelListEndpoints(provider.type, baseUrl)
  let lastError: Error | null = null

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, { method: 'GET', headers })
      const bodyText = await response.text()
      let payload: any = null
      try {
        payload = bodyText ? JSON.parse(bodyText) : null
      } catch {
        payload = { error: bodyText }
      }

      if (response.ok) return payload
      lastError = new Error(payload?.error?.message || payload?.error || `${provider.name} API error: ${response.status}`)
    } catch (error: any) {
      lastError = error instanceof Error ? error : new Error(String(error))
    }
  }

  throw lastError ?? new Error(`${provider.name} model sync failed`)
}

export async function requestModelList(provider: ProviderConfig) {
  const payload = await fetchDirectModelList(provider)
  return normalizeFetchedModels(provider.type, payload)
}

export async function previewModelList(request: { type: ProviderType; apiKey?: string | null; baseUrl: string }) {
  const type = normalizeProviderType(request.type)
  const provider: ProviderConfig = {
    id: 'preview-provider',
    type,
    name: defaultProviderNames[type],
    apiKey: request.apiKey ?? '',
    baseUrl: request.baseUrl,
    models: [],
    isActive: true,
    lastSyncedAt: null,
  }

  return requestModelList(provider)
}
