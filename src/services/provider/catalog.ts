import type { ModelConfig, ModelInputType, ProviderModelRef, ProviderType, ReasoningConfig, ReasoningEffort } from '@/types/provider'

export const defaultProviderNames: Record<ProviderType, string> = {
  openai: 'OpenAI',
  'openai-responses': 'OpenAI Responses',
  anthropic: 'Anthropic',
  google: 'Google GenAI',
}

export const defaultBaseUrls: Record<ProviderType, string> = {
  openai: 'https://api.openai.com/v1',
  'openai-responses': 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  google: 'https://generativelanguage.googleapis.com',
}

function builtinModel(
  id: string,
  name: string,
  tier: ModelConfig['tier'],
  maxTokens: number,
  overrides: Partial<ModelConfig> = {},
): ModelConfig {
  return {
    id,
    name,
    tier,
    maxTokens,
    maxTokensSource: 'fallback',
    inputTypes: ['text'],
    inputTypesSource: 'fallback',
    supportsStreaming: true,
    supportsEmbeddings: false,
    source: 'builtin',
    reasoning: defaultReasoningConfig(),
    ...overrides,
  }
}

export const builtinModels: Record<ProviderType, ModelConfig[]> = {
  openai: [
    builtinModel('gpt-4o', 'GPT-4o', 'expert', 16384, { inputTypes: ['text', 'image'] }),
    builtinModel('gpt-4o-mini', 'GPT-4o Mini', 'standard', 16384, { inputTypes: ['text', 'image'] }),
    builtinModel('text-embedding-3-small', 'Text Embedding 3 Small', 'standard', 8192, { supportsStreaming: false, supportsEmbeddings: true, embeddingDimensions: 1536 }),
    builtinModel('text-embedding-3-large', 'Text Embedding 3 Large', 'expert', 8192, { supportsStreaming: false, supportsEmbeddings: true, embeddingDimensions: 3072 }),
  ],
  'openai-responses': [
    builtinModel('gpt-4o', 'GPT-4o', 'expert', 16384, { inputTypes: ['text', 'image'] }),
    builtinModel('gpt-4o-mini', 'GPT-4o Mini', 'standard', 16384, { inputTypes: ['text', 'image'] }),
    builtinModel('text-embedding-3-small', 'Text Embedding 3 Small', 'standard', 8192, { supportsStreaming: false, supportsEmbeddings: true, embeddingDimensions: 1536 }),
    builtinModel('text-embedding-3-large', 'Text Embedding 3 Large', 'expert', 8192, { supportsStreaming: false, supportsEmbeddings: true, embeddingDimensions: 3072 }),
  ],
  anthropic: [
    builtinModel('claude-sonnet-4-20250514', 'Claude Sonnet 4', 'expert', 8192, { inputTypes: ['text', 'image'] }),
    builtinModel('claude-haiku-4-20250414', 'Claude Haiku 4', 'standard', 8192, { inputTypes: ['text', 'image'] }),
  ],
  google: [
    builtinModel('gemini-2.5-pro', 'Gemini 2.5 Pro', 'expert', 65536, { inputTypes: ['text', 'image'] }),
    builtinModel('gemini-2.5-flash', 'Gemini 2.5 Flash', 'standard', 65536, { inputTypes: ['text', 'image'] }),
    builtinModel('gemini-2.0-flash', 'Gemini 2.0 Flash', 'standard', 8192, { inputTypes: ['text', 'image'] }),
    builtinModel('text-embedding-004', 'Text Embedding 004', 'standard', 2048, { supportsStreaming: false, supportsEmbeddings: true, embeddingDimensions: 768 }),
  ],
}

export function formatModelLabel(providerName: string, modelName: string) {
  return `${providerName}/${modelName}`
}

export function normalizeProviderId(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function createProviderIdFromName(name: string) {
  const normalized = normalizeProviderId(name)
  return normalized || 'provider'
}

export function encodeProviderModelRef(ref: ProviderModelRef) {
  return `${ref.providerId}::${ref.modelId}`
}

export function decodeProviderModelRef(value: string): ProviderModelRef | null {
  const [providerId, ...rest] = value.split('::')
  const modelId = rest.join('::')
  if (!providerId || !modelId) return null
  return { providerId, modelId }
}

function normalizeDisplayName(modelId: string, displayName?: string | null) {
  const name = displayName?.trim()
  return name || modelId
}

function inferTier(providerType: ProviderType, modelId: string): 'expert' | 'standard' {
  const id = modelId.toLowerCase()

  if (providerType === 'openai' || providerType === 'openai-responses') {
    if (id.includes('mini') || id.includes('nano') || id.includes('light')) return 'standard'
    return 'expert'
  }

  if (providerType === 'google') {
    if (id.includes('pro')) return 'expert'
    return 'standard'
  }

  if (id.includes('haiku') || id.includes('mini') || id.includes('small')) return 'standard'
  return 'expert'
}

function inferSupportsEmbeddings(providerType: ProviderType, modelId: string): boolean {
  const id = modelId.toLowerCase()

  if (providerType === 'anthropic') {
    return false
  }

  if (providerType === 'google') {
    return id.includes('embedding')
  }

  if (
    id.includes('embedding') ||
    id.includes('text-embedding') ||
    id.includes('embed') ||
    id.includes('bge') ||
    id.includes('e5') ||
    id.includes('nomic')
  ) {
    return true
  }

  return false
}

function inferEmbeddingDimensions(modelId: string, apiDimensions?: number | null): number | null {
  if (apiDimensions != null && Number.isFinite(apiDimensions) && apiDimensions > 0) {
    return apiDimensions
  }

  const knownDimensions: Record<string, number> = {
    'text-embedding-3-large': 3072,
    'text-embedding-3-small': 1536,
    'text-embedding-ada-002': 1536,
    'text-embedding-004': 768,
    'embedding-001': 768,
  }

  const id = modelId.toLowerCase()
  if (knownDimensions[id]) return knownDimensions[id]
  if (id.includes('bge-m3')) return 1024
  if (id.includes('bge-large')) return 1024
  if (id.includes('bge-small') || id.includes('bge-base')) return 768
  if (id.includes('nomic-embed-text')) return 768
  if (id.includes('e5-mistral') || id.includes('e5-large')) return 1024
  if (id.includes('e5-base') || id.includes('e5-small')) return 768

  return null
}

function inferSupportsStreaming(providerType: ProviderType, modelId: string): boolean {
  return !inferSupportsEmbeddings(providerType, modelId)
}

function inferMaxTokens(providerType: ProviderType, modelId: string): number {
  const id = modelId.toLowerCase()

  if (providerType === 'openai' || providerType === 'openai-responses') {
    if (id.includes('mini') || id.includes('nano')) return 16384
    if (id.includes('gpt-5') || id.includes('4.1')) return 32768
    return 65536
  }

  if (providerType === 'google') {
    if (id.includes('pro')) return 65536
    return 8192
  }

  if (id.includes('haiku') || id.includes('mini')) return 8192
  if (id.includes('sonnet') || id.includes('opus')) return 8192
  return 8192
}

const openaiContextFallback: Record<string, number> = {
  'gpt-4o': 128000,
  'gpt-4o-mini': 128000,
  'gpt-4-turbo': 128000,
  'gpt-4': 8192,
  'gpt-4-32k': 32768,
  'gpt-3.5-turbo': 16385,
  'gpt-3.5-turbo-16k': 16385,
  'o1': 200000,
  'o1-mini': 128000,
  'o1-pro': 200000,
  'o3': 200000,
  'o3-mini': 200000,
  'o4-mini': 200000,
  'gpt-4.1': 1047576,
  'gpt-4.1-mini': 1047576,
  'gpt-4.1-nano': 1047576,
  'gpt-5': 1047576,
  'gpt-5-mini': 1047576,
  'gpt-5-nano': 1047576,
}

const anthropicContextFallback: Record<string, number> = {
  'claude-opus-4-20250514': 200000,
  'claude-sonnet-4-20250514': 200000,
  'claude-haiku-4-20250414': 200000,
  'claude-3-5-sonnet-20241022': 200000,
  'claude-3-5-haiku-20241022': 200000,
  'claude-3-opus-20240229': 200000,
  'claude-3-sonnet-20240229': 200000,
  'claude-3-haiku-20240307': 200000,
}

const googleContextFallback: Record<string, number> = {
  'gemini-2.5-pro': 1048576,
  'gemini-2.5-flash': 1048576,
  'gemini-2.0-flash': 1048576,
  'gemini-2.0-flash-lite': 1048576,
  'gemini-1.5-pro': 2097152,
  'gemini-1.5-flash': 1048576,
}

function inferContextTokens(providerType: ProviderType, modelId: string): { tokens: number | null; source: 'fallback' | null } {
  const id = modelId.toLowerCase()
  const table = providerType === 'openai' || providerType === 'openai-responses' ? openaiContextFallback : providerType === 'google' ? googleContextFallback : anthropicContextFallback

  // Exact match
  if (table[id]) return { tokens: table[id], source: 'fallback' }

  // Pattern match for OpenAI
  if (providerType === 'openai' || providerType === 'openai-responses') {
    if (id.includes('gpt-4.1') || id.includes('gpt-5')) return { tokens: 1047576, source: 'fallback' }
    if (id.includes('gpt-4o') || id.includes('gpt-4-turbo')) return { tokens: 128000, source: 'fallback' }
    if (id.includes('o1') || id.includes('o3') || id.includes('o4')) return { tokens: 200000, source: 'fallback' }
    if (id.includes('gpt-4')) return { tokens: 8192, source: 'fallback' }
    if (id.includes('gpt-3.5')) return { tokens: 16385, source: 'fallback' }
  }

  // Pattern match for Anthropic
  if (providerType === 'anthropic') {
    if (id.includes('claude')) return { tokens: 200000, source: 'fallback' }
  }

  // Pattern match for Google
  if (providerType === 'google') {
    if (id.includes('gemini-2.5') || id.includes('gemini-2.0')) return { tokens: 1048576, source: 'fallback' }
    if (id.includes('gemini-1.5-pro')) return { tokens: 2097152, source: 'fallback' }
    if (id.includes('gemini-1.5')) return { tokens: 1048576, source: 'fallback' }
    if (id.includes('gemini')) return { tokens: 1048576, source: 'fallback' }
  }

  return { tokens: 131072, source: 'fallback' }
}

export function defaultReasoningConfig(): ReasoningConfig {
  // Models are treated as reasoning-capable unless reasoning is turned off explicitly.
  return {
    enabled: true,
    effort: 'medium',
  }
}

export const MODEL_INPUT_TYPES: ModelInputType[] = ['text', 'image', 'audio', 'video', 'file']

export function normalizeInputTypes(value: unknown): ModelInputType[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[\s,]+/)
      : []
  const result: ModelInputType[] = []
  for (const item of raw) {
    const key = String(item).trim().toLowerCase() as ModelInputType
    if (MODEL_INPUT_TYPES.includes(key) && !result.includes(key)) result.push(key)
  }
  return result.length ? result : ['text']
}

export function normalizeReasoningConfig(reasoning?: Partial<ReasoningConfig> | null): ReasoningConfig {
  const effortSet: ReasoningEffort[] = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max']
  // Records saved while the factory default was "reasoning off" carry exactly
  // { enabled: false, effort: 'medium' }; treat that shape as unset so those
  // models pick up the new reasoning-on default. Deliberate opt-outs use a
  // different effort level and are preserved.
  const isLegacyOffDefault = reasoning?.enabled === false
    && (reasoning?.effort === undefined || reasoning?.effort === 'medium')
  const rawEffort = reasoning?.effort as ReasoningEffort | undefined
  const effort = rawEffort === 'minimal'
    ? 'low'
    : effortSet.includes(rawEffort as ReasoningEffort) ? (rawEffort as ReasoningEffort) : 'medium'
  return {
    enabled: isLegacyOffDefault ? true : reasoning?.enabled ?? true,
    effort,
  }
}

export function inferModelConfig(
  providerType: ProviderType,
  modelId: string,
  displayName?: string | null,
  source: ModelConfig['source'] = 'remote',
  apiContextTokens?: number | null,
  apiEmbeddingDimensions?: number | null,
  apiMaxOutputTokens?: number | null,
  apiInputTypes?: unknown
): ModelConfig {
  const name = normalizeDisplayName(modelId, displayName)
  const fallback = inferContextTokens(providerType, modelId)
  const maxOutput = Number(apiMaxOutputTokens)
  const hasApiMaxOutput = Number.isFinite(maxOutput) && maxOutput > 0
  const hasApiInputTypes = apiInputTypes != null
  return {
    id: modelId,
    name,
    tier: inferTier(providerType, modelId),
    maxTokens: hasApiMaxOutput ? Math.trunc(maxOutput) : inferMaxTokens(providerType, modelId),
    maxTokensSource: hasApiMaxOutput ? 'api' : 'fallback',
    contextTokens: apiContextTokens ?? fallback.tokens ?? null,
    contextTokensSource: apiContextTokens ? 'api' : fallback.source ?? null,
    inputTypes: hasApiInputTypes ? normalizeInputTypes(apiInputTypes) : ['text'],
    inputTypesSource: hasApiInputTypes ? 'api' : 'fallback',
    supportsStreaming: inferSupportsStreaming(providerType, modelId),
    supportsEmbeddings: inferSupportsEmbeddings(providerType, modelId),
    embeddingDimensions: inferEmbeddingDimensions(modelId, apiEmbeddingDimensions),
    source,
    reasoning: defaultReasoningConfig(),
  }
}

export function createCustomModelDraft(
  providerType: ProviderType,
  id: string,
  name?: string,
  source: ModelConfig['source'] = 'custom'
): ModelConfig {
  return inferModelConfig(providerType, id, name, source)
}

export function normalizeFetchedModels(providerType: ProviderType, payload: any): ModelConfig[] {
  const rawModels = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.models)
        ? payload.models
        : []

  return rawModels
    .map((model: any) => {
      const id = typeof model === 'string' ? model : model?.id
      if (!id) return null
      const displayName = typeof model === 'object'
        ? model.display_name || model.displayName || model.name
        : undefined
      const apiContextTokens = typeof model === 'object'
        ? model.context_window ?? model.contextWindow ?? model.context_length ?? model.max_model_len ?? model.max_context_length ?? null
        : null
      const apiEmbeddingDimensions = typeof model === 'object'
        ? (model.dimension ?? model.dimensions ?? model.embedding_dimensions ?? null)
        : null
      const apiMaxOutputTokens = typeof model === 'object'
        ? (model.max_output_tokens
          ?? model.maxOutputTokens
          ?? model.max_completion_tokens
          ?? model.max_tokens
          ?? model.top_provider?.max_completion_tokens
          ?? model.limits?.output_tokens
          ?? null)
        : null
      const apiInputTypes = typeof model === 'object'
        ? (model.input_modalities
          ?? model.inputModalities
          ?? model.architecture?.input_modalities
          ?? model.modalities?.input
          ?? model.supported_input_types
          ?? null)
        : null
      return inferModelConfig(
        providerType,
        id,
        displayName,
        'remote',
        apiContextTokens,
        apiEmbeddingDimensions,
        apiMaxOutputTokens,
        apiInputTypes,
      )
    })
    .filter(Boolean) as ModelConfig[]
}
