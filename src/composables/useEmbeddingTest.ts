import { ref } from 'vue'
import { useModelCatalog, useProviderRuntime } from '@/app'
import { useToast } from '@/composables/useToast'

export function useEmbeddingTest() {
  const providerStore = useModelCatalog()
  const providerManager = useProviderRuntime()
  const toast = useToast()

  const loading = ref(false)
  const result = ref<{ ok: boolean; dimensions?: number; error?: string; modelLabel?: string } | null>(null)

  async function test() {
    const binding = providerStore.getEmbeddingModelBinding()
    if (!binding) {
      toast.warning('No embedding model selected')
      return
    }

    loading.value = true
    result.value = null

    providerManager.setProviders(providerStore.providers)
    const provider = providerManager.getModelConfigForRef(binding)
    if (!provider) {
      result.value = { ok: false, error: 'Provider not found or inactive' }
      loading.value = false
      return
    }

    const modelLabel = `${provider.provider.id}/${provider.model.name}`
    const baseUrl = provider.provider.baseUrl.replace(/\/+$/, '')
    const apiKey = provider.provider.apiKey ?? ''
    const providerType = provider.provider.type

    try {
      let response: Response
      if (providerType === 'google') {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        if (apiKey) headers['x-goog-api-key'] = apiKey
        response = await fetch(`${baseUrl}/v1beta/models/${binding.modelId}:embedContent`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ content: { parts: [{ text: 'Hello, world!' }] } }),
        })
      } else {
        response = await fetch(`${baseUrl}/embeddings`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: apiKey ? `Bearer ${apiKey}` : '',
          },
          body: JSON.stringify({
            model: binding.modelId,
            input: 'Hello, world!',
          }),
        })
      }

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'Unknown error')
        throw new Error(`${response.status} ${errorText}`)
      }

      const payload = await response.json()
      let embedding: unknown
      if (providerType === 'google') {
        embedding = payload?.embedding?.values
      } else {
        embedding = payload?.data?.[0]?.embedding
      }
      if (!Array.isArray(embedding)) {
        throw new Error('API response did not contain embedding data')
      }

      result.value = {
        ok: true,
        dimensions: embedding.length,
        modelLabel,
      }
      toast.success(`Test successful — ${embedding.length} dimensions`)
    } catch (error: any) {
      result.value = {
        ok: false,
        error: error?.message || 'Embedding test failed',
        modelLabel,
      }
      toast.error(`Embedding test failed: ${error?.message || 'Unknown error'}`)
    } finally {
      loading.value = false
    }
  }

  function clearResult() {
    result.value = null
  }

  return {
    loading,
    result,
    test,
    clearResult,
  }
}
