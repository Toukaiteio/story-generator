import { providerManager } from '@/services/provider'
import { useModelCatalog } from './data'
import type { AgentType } from '@/types/agent'
import type { ProviderModelRef } from '@/types/provider'

export function resolveModel(role: AgentType, preferred?: ProviderModelRef | null) {
  const catalog = useModelCatalog()
  providerManager.setProviders(catalog.providers)
  const modelRef = catalog.getAvailableModelRefForRole(role, preferred ?? null)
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
