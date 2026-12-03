import { ref } from 'vue'
import { useModelCatalog } from '@/app'
import { useToast } from '@/composables/useToast'
import type { ModelConfig, ModelInputType, ReasoningConfig, ReasoningEffort } from '@/types/provider'

export interface ModelEditState {
  providerId: string
  modelId: string
  contextTokens: string | number
  maxTokens: string | number
  inputTypes: ModelInputType[]
  reasoningEnabled: boolean
  reasoningEffort: ReasoningEffort
}

export const REASONING_EFFORT_OPTIONS: ReasoningEffort[] = ['low', 'medium', 'high', 'xhigh', 'max']

function parsePositive(value: string | number): number | null | undefined {
  const text = String(value ?? '').trim()
  if (!text) return null
  const number = Number(text)
  if (!Number.isFinite(number) || number <= 0) return undefined
  return Math.trunc(number)
}

export function useModelEdit() {
  const providerStore = useModelCatalog()
  const toast = useToast()
  const editing = ref<ModelEditState | null>(null)

  function startEdit(providerId: string, model: ModelConfig) {
    const reasoning = model.reasoning ?? { enabled: true, effort: 'medium' as ReasoningEffort }
    editing.value = {
      providerId,
      modelId: model.id,
      contextTokens: model.contextTokens ? String(model.contextTokens) : '',
      maxTokens: model.maxTokens ? String(model.maxTokens) : '',
      inputTypes: [...model.inputTypes],
      reasoningEnabled: reasoning.enabled,
      reasoningEffort: reasoning.effort,
    }
  }

  function toggleInputType(type: ModelInputType) {
    const state = editing.value
    if (!state) return
    state.inputTypes = state.inputTypes.includes(type)
      ? state.inputTypes.filter(item => item !== type)
      : [...state.inputTypes, type]
  }

  function setReasoningEnabled(enabled: boolean) {
    const state = editing.value
    if (!state) return
    state.reasoningEnabled = enabled
  }

  function setReasoningEffort(effort: ReasoningEffort) {
    const state = editing.value
    if (!state) return
    state.reasoningEffort = effort
    state.reasoningEnabled = true
  }

  function saveEdit() {
    const state = editing.value
    if (!state) return
    const contextTokens = parsePositive(state.contextTokens)
    const maxTokens = parsePositive(state.maxTokens)
    if (contextTokens === undefined || maxTokens === undefined) {
      toast.warning('Model limits must be positive numbers')
      return
    }
    const inputTypes: ModelInputType[] = state.inputTypes.length ? state.inputTypes : ['text']
    const reasoning: ReasoningConfig = {
      enabled: state.reasoningEnabled,
      effort: state.reasoningEnabled ? state.reasoningEffort : 'medium',
    }
    const updated = providerStore.setModelLimits(state.providerId, state.modelId, {
      contextTokens,
      maxTokens,
      inputTypes,
      reasoning,
    })
    if (!updated) {
      toast.error('Failed to update model settings')
      return
    }
    editing.value = null
    toast.success('Model settings updated')
  }

  async function revertToAuto() {
    const state = editing.value
    if (!state) return
    await providerStore.revertModelLimits(state.providerId, state.modelId)
    editing.value = null
    toast.success('Model settings synced from upstream')
  }

  function cancelEdit() {
    editing.value = null
  }

  return {
    editing,
    startEdit,
    toggleInputType,
    setReasoningEnabled,
    setReasoningEffort,
    saveEdit,
    cancelEdit,
    revertToAuto,
  }
}
