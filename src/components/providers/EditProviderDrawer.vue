<script setup lang="ts">
import { ref, watch } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useToast } from '@/composables/useToast'
import { useModelCatalog, defaultBaseUrls } from '@/app'
import {
  useProviderModelDrafts,
  buildModelsFromDrafts,
  createDraftFromModel,
} from '@/composables/useProviderModelDrafts'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { X, Key } from 'lucide-vue-next'
import type { ProviderType } from '@/types/provider'
import ProviderModelDraftsEditor from './ProviderModelDraftsEditor.vue'
import { providerTypeOptions } from './providerOptions'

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

const emptyForm = () => ({
  providerId: '',
  type: 'openai' as ProviderType,
  name: '',
  apiKey: '',
  baseUrl: '',
})

const editingProviderForm = ref(emptyForm())

const {
  drafts,
  addDraftModel,
  removeDraftModel,
  syncDraftModels,
} = useProviderModelDrafts(() => ({
  type: editingProviderForm.value.type,
  apiKey: editingProviderForm.value.apiKey,
  baseUrl: editingProviderForm.value.baseUrl,
}))

function loadProvider(providerId: string | null) {
  const provider = providerId ? providerStore.getProviderById(providerId) : undefined
  if (!provider) return

  editingProviderForm.value = {
    providerId: provider.id,
    type: provider.type,
    name: provider.name,
    apiKey: provider.apiKey ?? '',
    baseUrl: provider.baseUrl ?? '',
  }
  drafts.value = provider.models.map(model => createDraftFromModel(model))
}

function syncEditDraftModels() {
  void syncDraftModels()
}

watch(() => props.modelValue, (open) => {
  if (open) {
    loadProvider(props.providerId)
  } else {
    editingProviderForm.value = emptyForm()
    drafts.value = []
  }
})

watch(
  () => editingProviderForm.value.type,
  (type) => {
    if (props.modelValue) {
      void syncDraftModels(
        {
          type,
          apiKey: editingProviderForm.value.apiKey,
          baseUrl: editingProviderForm.value.baseUrl,
        },
        true
      )
    }
  }
)

function saveEditedProvider() {
  const providerId = editingProviderForm.value.providerId
  const provider = providerStore.getProviderById(providerId)
  if (!provider) {
    toast.error('Provider not found')
    return
  }

  const name = editingProviderForm.value.name.trim()
  if (!name) {
    toast.error('Provider name is required')
    return
  }

  const models = buildModelsFromDrafts(drafts.value)
  if (!models.length) {
    toast.warning('Please keep at least one model')
    return
  }

  try {
    const updatedProvider = providerStore.updateProviderConfig(providerId, {
      type: editingProviderForm.value.type,
      name,
      apiKey: editingProviderForm.value.apiKey,
      baseUrl: editingProviderForm.value.baseUrl || defaultBaseUrls[editingProviderForm.value.type],
      models,
    })

    emit('update:modelValue', false)
    drafts.value = []
    toast.success(`Provider ${updatedProvider.name} updated`)
  } catch (error: any) {
    toast.error(error?.message || 'Failed to update provider')
  }
}
</script>

<template>
  <Transition name="backdrop">
    <div
      v-if="modelValue"
      class="fixed inset-0 z-[105] bg-black/60"
      @mousedown.self="close"
    >
      <Transition name="slide-right" appear>
        <div
          v-if="modelValue"
          class="app-drawer absolute right-0 top-0 flex h-full w-[min(460px,100vw)] flex-col"
        >
          <div class="app-drawer-header flex shrink-0 items-center justify-between">
            <h2 class="text-base font-semibold text-text-primary">{{ tr('Edit Provider') }}</h2>
            <button
              class="app-icon-button"
              @click="close"
            >
              <X :size="16" />
            </button>
          </div>
          <div class="app-drawer-body flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
            <BaseSelect
              v-model="editingProviderForm.type"
              label="Provider"
              :options="providerTypeOptions"
            />
            <BaseInput
              v-model="editingProviderForm.name"
              label="Provider Name"
              placeholder="e.g. Production OpenAI"
            />
            <p class="text-xs text-text-muted -mt-2">
              {{ tr('Provider ID:') }}
              <span class="font-mono text-text-primary">{{ editingProviderForm.providerId }}</span>
            </p>
            <BaseInput
              v-model="editingProviderForm.apiKey"
              label="API Key (optional)"
              type="password"
              placeholder="Leave empty if not needed"
              :icon="Key"
            />
            <BaseInput
              v-model="editingProviderForm.baseUrl"
              label="Base URL (optional)"
              :placeholder="defaultBaseUrls[editingProviderForm.type] || ''"
            />
            <p
              v-if="(editingProviderForm.type === 'openai' || editingProviderForm.type === 'openai-responses') && editingProviderForm.baseUrl && !editingProviderForm.baseUrl.includes('/v1')"
              class="text-xs text-warning leading-relaxed"
            >
              {{ tr('Reminder: this URL does not contain /v1. Keep it unchanged if your provider or proxy uses a root-level API.') }}
            </p>
            <ProviderModelDraftsEditor
              :drafts="drafts"
              subtitle="Edit the provider's actual models and sync new ones if needed."
              @sync="syncEditDraftModels"
              @add="addDraftModel(editingProviderForm.type)"
              @remove="removeDraftModel"
            />
          </div>
          <div class="app-drawer-footer flex shrink-0 justify-end gap-2">
            <BaseButton variant="ghost" size="sm" @click="close">{{ tr('Cancel') }}</BaseButton>
            <BaseButton
              variant="primary"
              size="sm"
              :disabled="!editingProviderForm.name.trim()"
              @click="saveEditedProvider"
            >
              {{ tr('Save Changes') }}
            </BaseButton>
          </div>
        </div>
      </Transition>
    </div>
  </Transition>
</template>
