import { useProviderStore } from '@/stores/provider'
import { providerManager } from '@/services/provider'
import { fitMessagesToContextSmart, fitToContext } from '@/services/context'
import type { AgentType } from '@/types/agent'
import type { ChatMessage, ProviderModelRef } from '@/types/provider'

export function getModelContextTokens(modelRef: ProviderModelRef): number | null {
  return providerManager.getModelConfigForRef(modelRef)?.model.contextTokens ?? null
}

export function fitMessagesForModel(messages: ChatMessage[], modelRef: ProviderModelRef, maxTokens: number): ChatMessage[] {
  return fitToContext(messages, getModelContextTokens(modelRef), maxTokens).messages
}

export function fitToolMessagesForModel(messages: ChatMessage[], modelRef: ProviderModelRef, maxTokens: number): ChatMessage[] {
  return fitMessagesToContextSmart(messages, getModelContextTokens(modelRef), maxTokens, {
    threshold: 0.6,
    preserveRecentGroups: 4,
  }).messages
}

export function getUsableAgentModelRef(role: AgentType, preferred?: ProviderModelRef | null): ProviderModelRef {
  const providerStore = useProviderStore()
  providerManager.setProviders(providerStore.providers)
  const modelRef = providerStore.getAvailableModelRefForRole(role, preferred)
  if (!modelRef) {
    throw new Error(`No model available for ${role}. Please configure an active provider first.`)
  }
  return modelRef
}
