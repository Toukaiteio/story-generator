import { providerManager } from '@/services/provider'
import type { ProviderModelRef } from '@/types/provider'

export interface EmbeddingRequest {
  text: string
  model: ProviderModelRef
}

function normalizeVector(values: number[]) {
  const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0))
  if (!norm) return values.map(() => 0)
  return values.map(value => value / norm)
}

function hashTextToVector(text: string, dimensions = 64) {
  const vector = new Array(dimensions).fill(0)
  const normalized = text.toLowerCase()
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i)
    const index = (code + i * 31) % dimensions
    vector[index] += ((code % 37) + 1) / 37
  }
  return normalizeVector(vector)
}

export async function createTextEmbedding({ text, model }: EmbeddingRequest): Promise<number[]> {
  const provider = providerManager.getModelConfigForRef(model)
  if (!provider) {
    return hashTextToVector(text)
  }

  const providerType = provider.provider.type
  const baseUrl = provider.provider.baseUrl.replace(/\/+$/, '')
  const apiKey = provider.provider.apiKey ?? ''

  try {
    if (providerType === 'openai' || providerType === 'openai-responses') {
      const endpoints = [
        `${baseUrl}/embeddings`,
        baseUrl.endsWith('/v1') ? `${baseUrl.replace(/\/v1$/, '')}/v1/embeddings` : `${baseUrl}/v1/embeddings`,
      ]
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      }
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`

      for (const endpoint of [...new Set(endpoints)]) {
        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model: model.modelId,
              input: text,
            }),
          })

          if (response.ok) {
            const payload = await response.json()
            const embedding = payload?.data?.[0]?.embedding
            if (Array.isArray(embedding)) {
              return embedding.map((value: any) => Number(value)).filter(Number.isFinite)
            }
          }
        } catch {
          // Try next endpoint variant.
        }
      }
    }

    if (providerType === 'google') {
      const endpoint = `${baseUrl}/v1beta/models/${model.modelId}:embedContent`
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      }
      if (apiKey) {
        headers['x-goog-api-key'] = apiKey
      }
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          content: { parts: [{ text }] },
        }),
      })
      if (response.ok) {
        const payload = await response.json()
        const values = payload?.embedding?.values
        if (Array.isArray(values)) {
          return values.map((value: any) => Number(value)).filter(Number.isFinite)
        }
      }
    }

    if (providerType === 'anthropic') {
      return hashTextToVector(text)
    }
  } catch {
    // Fall through to local fallback embedding.
  }

  return hashTextToVector(text)
}
