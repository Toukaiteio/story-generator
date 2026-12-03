<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useToast } from '@/composables/useToast'
import { useModelCatalog } from '@/app'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { X } from 'lucide-vue-next'
import type { ReasoningEffort } from '@/types/provider'
import { tierOptions, reasoningEffortOptions } from './providerOptions'

const props = defineProps<{
  modelValue: boolean
  providerId: string | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const ui = useUiStore()
const providerStore = useModelCatalog()
const toast = useToast()

function tr(value: string) {
  return ui.text(value)
}

function close() {
  emit('update:modelValue', false)
}

const providerOptions = computed(() =>
  providerStore.providers.map(provider => ({
    label: `${provider.name} (${provider.id})`,
    value: provider.id,
  }))
)

const customModelForm = reactive({
  providerId: '',
  id: '',
  name: '',
  tier: 'standard' as 'expert' | 'standard',
  maxTokens: '8192',
  supportsStreaming: true,
  supportsEmbeddings: false,
  embeddingDimensions: '',
  reasoningEnabled: false,
  reasoningEffort: 'medium' as ReasoningEffort,
})

watch(() => props.modelValue, (open) => {
  if (!open) return
  customModelForm.providerId = props.providerId ?? ''
  customModelForm.id = ''
  customModelForm.name = ''
  customModelForm.tier = 'standard'
  customModelForm.maxTokens = '8192'
  customModelForm.supportsStreaming = true
  customModelForm.supportsEmbeddings = false
  customModelForm.embeddingDimensions = ''
  customModelForm.reasoningEnabled = false
  customModelForm.reasoningEffort = 'medium'
})

function saveCustomModel() {
  if (!customModelForm.providerId || !customModelForm.id.trim()) {
    toast.warning('Model id is required')
    return
  }

  providerStore.addCustomModel(customModelForm.providerId, {
    id: customModelForm.id.trim(),
    name: customModelForm.name.trim() || customModelForm.id.trim(),
    tier: customModelForm.tier,
    maxTokens: Number(customModelForm.maxTokens) || 8192,
    supportsStreaming: customModelForm.supportsStreaming,
    supportsEmbeddings: customModelForm.supportsEmbeddings,
    embeddingDimensions: customModelForm.supportsEmbeddings
      ? (Number(customModelForm.embeddingDimensions) || null)
      : null,
    source: 'custom',
    reasoning: {
      enabled: customModelForm.reasoningEnabled,
      effort: customModelForm.reasoningEffort,
    },
  })

  providerStore.ensureAgentModelBindings()
  emit('update:modelValue', false)
  toast.success('Custom model added')
}
</script>

<template>
  <Transition name="backdrop">
    <div
      v-if="modelValue"
      class="fixed inset-0 z-[110] bg-black/60"
      @mousedown.self="close"
    >
      <Transition name="slide-right" appear>
        <div
          v-if="modelValue"
          class="app-drawer absolute right-0 top-0 flex h-full w-[min(460px,100vw)] flex-col"
        >
          <div class="app-drawer-header flex shrink-0 items-center justify-between">
            <h2 class="text-base font-semibold text-text-primary">{{ tr('Add Custom Model') }}</h2>
            <button
              class="app-icon-button"
              @click="close"
            >
              <X :size="16" />
            </button>
          </div>

          <div class="app-drawer-body flex flex-1 flex-col gap-4 overflow-y-auto">
            <BaseSelect
              v-model="customModelForm.providerId"
              label="Provider"
              :options="providerOptions"
              placeholder="Choose provider"
            />
            <BaseInput
              v-model="customModelForm.id"
              label="Model ID"
              placeholder="e.g. gpt-4.1-mini"
            />
            <BaseInput
              v-model="customModelForm.name"
              label="Display Name"
              placeholder="e.g. GPT-4.1 Mini"
            />
            <BaseSelect
              v-model="customModelForm.tier"
              label="Tier"
              :options="tierOptions"
            />
            <BaseInput
              v-model="customModelForm.maxTokens"
              label="Max Tokens"
              type="number"
              min="1"
            />
            <div class="flex flex-col gap-1.5">
              <label class="text-xs font-medium text-text-secondary">{{ tr('Streaming') }}</label>
              <div class="flex gap-2">
                <button
                  type="button"
                  class="flex-1 h-9 rounded-md border text-sm transition-colors duration-100"
                  :class="customModelForm.supportsStreaming
                    ? 'border-accent bg-accent-subtle text-accent'
                    : 'border-surface-4 bg-surface-1 text-text-secondary hover:border-surface-5'"
                  @click="customModelForm.supportsStreaming = true"
                >
                  {{ tr('Supported') }}
                </button>
                <button
                  type="button"
                  class="flex-1 h-9 rounded-md border text-sm transition-colors duration-100"
                  :class="!customModelForm.supportsStreaming
                    ? 'border-accent bg-accent-subtle text-accent'
                    : 'border-surface-4 bg-surface-1 text-text-secondary hover:border-surface-5'"
                  @click="customModelForm.supportsStreaming = false"
                >
                  {{ tr('Disabled') }}
                </button>
              </div>
            </div>

            <div class="flex flex-col gap-1.5">
              <label class="text-xs font-medium text-text-secondary">{{ tr('Embedding') }}</label>
              <div class="flex gap-2">
                <button
                  type="button"
                  class="flex-1 h-9 rounded-md border text-sm transition-colors duration-100"
                  :class="customModelForm.supportsEmbeddings
                    ? 'border-accent bg-accent-subtle text-accent'
                    : 'border-surface-4 bg-surface-1 text-text-secondary hover:border-surface-5'"
                  @click="customModelForm.supportsEmbeddings = true"
                >
                  {{ tr('Supported') }}
                </button>
                <button
                  type="button"
                  class="flex-1 h-9 rounded-md border text-sm transition-colors duration-100"
                  :class="!customModelForm.supportsEmbeddings
                    ? 'border-accent bg-accent-subtle text-accent'
                    : 'border-surface-4 bg-surface-1 text-text-secondary hover:border-surface-5'"
                  @click="customModelForm.supportsEmbeddings = false"
                >
                  {{ tr('Disabled') }}
                </button>
              </div>
              <BaseInput
                v-if="customModelForm.supportsEmbeddings"
                v-model="customModelForm.embeddingDimensions"
                label="Embedding Dimensions"
                type="number"
                min="1"
                placeholder="e.g. 1536"
              />
            </div>

            <div class="app-subpanel p-3">
              <div class="flex items-center justify-between gap-2 mb-2">
                <div>
                  <p class="text-xs font-medium text-text-secondary">{{ tr('Reasoning') }}</p>
                  <p class="text-meta text-text-muted mt-0.5">
                    {{ tr('Configure an optional reasoning profile for this model.') }}
                  </p>
                </div>
                <button
                  type="button"
                  class="px-2.5 h-7 rounded-md border text-xs transition-colors duration-100"
                  :class="customModelForm.reasoningEnabled
                    ? 'border-accent bg-accent-subtle text-accent'
                    : 'border-surface-4 bg-surface-1 text-text-secondary hover:border-surface-5'"
                  @click="customModelForm.reasoningEnabled = !customModelForm.reasoningEnabled"
                >
                  {{ tr(customModelForm.reasoningEnabled ? 'Enabled' : 'Disabled') }}
                </button>
              </div>
              <BaseSelect
                v-model="customModelForm.reasoningEffort"
                label="Effort"
                :disabled="!customModelForm.reasoningEnabled"
                :options="reasoningEffortOptions"
              />
            </div>
          </div>

          <div class="app-drawer-footer flex shrink-0 justify-end gap-2">
            <BaseButton variant="ghost" size="sm" @click="close">{{ tr('Cancel') }}</BaseButton>
            <BaseButton
              variant="primary"
              size="sm"
              :disabled="!customModelForm.providerId || !customModelForm.id.trim()"
              @click="saveCustomModel"
            >
              {{ tr('Save Model') }}
            </BaseButton>
          </div>
        </div>
      </Transition>
    </div>
  </Transition>
</template>
