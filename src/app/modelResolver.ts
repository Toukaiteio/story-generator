import { providerManager } from '@/services/provider'
import { decodeProviderModelRef } from '@/services/provider/catalog'
import { useUiStore } from '@/stores/ui'
import { useModelCatalog } from './data'
import type { AgentType } from '@/types/agent'
import type { ProviderModelRef } from '@/types/provider'

function selectedChatModelRef(): ProviderModelRef | null {
  try {
    return decodeProviderModelRef(useUiStore().vibeModelRef)
  } catch {
    return null
  }
}

export function resolveModel(role: AgentType, preferred?: ProviderModelRef | null) {
  const catalog = useModelCatalog()
  providerManager.setProviders(catalog.providers)
  const chosen = preferred ?? selectedChatModelRef()
  const modelRef = (chosen && catalog.isActiveChatModelRef(chosen) ? chosen : null)
    ?? catalog.getDefaultModelRefForRole(role)
  if (!modelRef) {
    throw new Error('No model available. Configure an active provider first.')
  }
  const model = catalog.getModelByRef(modelRef)
  return {
    modelRef,
    contextTokens: model?.model.contextTokens ?? null,
    maxTokens: model?.model.maxTokens ?? null,
  }
}
