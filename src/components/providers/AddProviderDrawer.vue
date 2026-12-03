<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useToast } from '@/composables/useToast'
import { useModelCatalog, createProviderIdFromName, defaultBaseUrls } from '@/app'
import { useProviderModelDrafts, buildModelsFromDrafts } from '@/composables/useProviderModelDrafts'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { X, Key } from 'lucide-vue-next'
import type { ProviderType } from '@/types/provider'
import ProviderModelDraftsEditor from './ProviderModelDraftsEditor.vue'
import { providerTypeOptions } from './providerOptions'

const props = defineProps<{
  modelValue: boolean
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

const newProvider = ref({
  type: 'openai' as ProviderType,
  name: '',
  apiKey: '',
  baseUrl: '',
})

const previewProviderId = computed(() => providerStore.getUniqueProviderIdForName(newProvider.value.name))
const baseProviderId = computed(() => createProviderIdFromName(newProvider.value.name))
const providerIdCollision = computed(() =>
  !!newProvider.value.name.trim() && previewProviderId.value !== baseProviderId.value
)

const {
  drafts,
  addDraftModel,
  removeDraftModel,
  syncDraftModels,
  resetDraftModels,
  clearDrafts,
} = useProviderModelDrafts(() => ({
  type: newProvider.value.type,
  apiKey: newProvider.value.apiKey,
  baseUrl: newProvider.value.baseUrl,
}))

watch(
  () => newProvider.value.type,
  (type) => {
    if (props.modelValue) {
      resetDraftModels(type)
    }
  }
)

watch(() => props.modelValue, (open) => {
  if (open) {
    resetDraftModels(newProvider.value.type)
  }
})

function addProvider() {
  const models = buildModelsFromDrafts(drafts.value)

  if (!models.length) {
    toast.warning('Please add at least one model before saving')
    return
  }

  const provider = providerStore.addProvider({
    type: newProvider.value.type,
    name: newProvider.value.name,
    apiKey: newProvider.value.apiKey,
    baseUrl: newProvider.value.baseUrl || defaultBaseUrls[newProvider.value.type],
    models,
  })

  newProvider.value = { type: 'openai', name: '', apiKey: '', baseUrl: '' }
  clearDrafts()
  emit('update:modelValue', false)
  toast.success(`Provider ${provider.name} added`)
}
</script>

<template>
  <Transition name="backdrop">
    <div
      v-if="modelValue"
      class="fixed inset-0 z-[100] bg-black/60"
      @mousedown.self="close"
    >
      <Transition name="slide-right" appear>
        <div
          v-if="modelValue"
          class="app-drawer absolute right-0 top-0 flex h-full w-[min(460px,100vw)] flex-col"
        >
          <div class="app-drawer-header flex shrink-0 items-center justify-between">
            <h2 class="text-base font-semibold text-text-primary">{{ tr('Add Provider') }}</h2>
            <button
              class="app-icon-button"
              @click="close"
            >
              <X :size="16" />
            </button>
          </div>
          <div class="app-drawer-body flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
            <BaseSelect
              v-model="newProvider.type"
              label="Provider"
              :options="providerTypeOptions"
            />
            <BaseInput
              v-model="newProvider.name"
              label="Provider Name"
              placeholder="e.g. Production OpenAI"
            />
            <p class="text-xs text-text-muted -mt-2">
              {{ tr('Required. Generated Provider ID:') }}
              <span class="font-mono text-text-primary">{{ previewProviderId }}</span>
            </p>
            <p v-if="providerIdCollision" class="text-xs text-warning -mt-2 leading-relaxed">
              {{ tr('This ID already exists, so a suffix will be appended automatically to keep model labels unique.') }}
            </p>
            <BaseInput
              v-model="newProvider.apiKey"
              label="API Key (optional)"
              type="password"
              placeholder="Leave empty if not needed"
              :icon="Key"
            />
            <BaseInput
              v-model="newProvider.baseUrl"
              label="Base URL (optional)"
              :placeholder="defaultBaseUrls[newProvider.type] || ''"
            />
            <p
              v-if="(newProvider.type === 'openai' || newProvider.type === 'openai-responses') && newProvider.baseUrl && !newProvider.baseUrl.includes('/v1')"
              class="text-xs text-warning leading-relaxed"
            >
              {{ tr('Reminder: this URL does not contain /v1. Keep it unchanged if your provider or proxy uses a root-level API.') }}
            </p>
            <ProviderModelDraftsEditor
              :drafts="drafts"
              subtitle="Auto-sync a first draft, then edit the actual models you want to save."
              @sync="syncDraftModels()"
              @add="addDraftModel()"
              @remove="removeDraftModel"
            />
          </div>
          <div class="app-drawer-footer flex shrink-0 justify-end gap-2">
            <BaseButton variant="ghost" size="sm" @click="close">{{ tr('Cancel') }}</BaseButton>
            <BaseButton
              variant="primary"
              size="sm"
              :disabled="!newProvider.name.trim()"
              @click="addProvider"
            >
              {{ tr('Add Provider') }}
            </BaseButton>
          </div>
        </div>
      </Transition>
    </div>
  </Transition>
</template>
