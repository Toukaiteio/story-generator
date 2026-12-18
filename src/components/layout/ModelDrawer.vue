<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowLeft, Plus, RefreshCw } from 'lucide-vue-next'
import BaseDrawer from '@/components/ui/BaseDrawer.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import ProviderList from './models/ProviderList.vue'
import ProviderEditor from './models/ProviderEditor.vue'
import AgentBindingsPanel from './models/AgentBindingsPanel.vue'
import { useModelCatalog } from '@/app'
import { useProviderEditorDraft } from '@/composables/useProviderEditorDraft'
import { useToast } from '@/composables/useToast'
import { translatePhrase } from '@/i18n'
import type { ProviderType } from '@/types/provider'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const tr = translatePhrase
const store = useModelCatalog()
const toast = useToast()
const { draft: providerDraft, beginNew, beginEdit, clearDraft } = useProviderEditorDraft()

const open = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

const tab = ref<'providers' | 'binding'>('providers')
const editorOpen = ref(providerDraft.value !== null)
const pendingDeleteId = ref<string | null>(null)
const syncingAll = ref(false)

const drawerTitle = computed(() => {
  if (!editorOpen.value) return 'Models'
  return providerDraft.value?.editingId ? 'Edit provider' : 'Add provider'
})

const chatCount = computed(() =>
  store.modelOptions.filter(option => !option.supportsEmbeddings).length,
)

function openCreate(type?: ProviderType) {
  beginNew(type)
  editorOpen.value = true
}

function openEdit(providerId: string) {
  if (!beginEdit(providerId)) return
  editorOpen.value = true
}

function backToProviders() {
  editorOpen.value = false
}

function closeEditor() {
  clearDraft()
  editorOpen.value = false
}

async function syncProvider(providerId: string) {
  try {
    await store.refreshProviderModels(providerId)
    toast.success('Model list refreshed')
  } catch (error: any) {
    toast.error(error?.message || 'Sync failed')
  }
}

async function syncAll() {
  if (syncingAll.value || !store.providers.length) return
  syncingAll.value = true
  try {
    const results = await Promise.allSettled(
      store.providers.map(provider => store.refreshProviderModels(provider.id)),
    )
    const failures = results.filter(result => result.status === 'rejected').length
    if (failures) toast.warning(`Sync finished, ${failures} failed`)
    else toast.success('Model list refreshed')
  } finally {
    syncingAll.value = false
  }
}

function confirmDeleteProvider() {
  if (!pendingDeleteId.value) return
  store.removeProvider(pendingDeleteId.value)
  pendingDeleteId.value = null
  toast.success('Provider removed')
}

watch(open, value => {
  if (!value) pendingDeleteId.value = null
})
</script>

<template>
  <BaseDrawer v-model="open" :title="drawerTitle" width="480px" flush :close-on-backdrop="!editorOpen">
    <div class="flex h-full min-h-0 flex-col bg-surface-0">
      <div
        v-if="!editorOpen"
        class="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-surface-1 px-4 py-2"
      >
        <div class="inline-flex items-center gap-0.5">
          <button
            type="button"
            class="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-meta font-medium transition-colors"
            :class="tab === 'providers' ? 'bg-surface-2 text-text-primary' : 'text-text-secondary hover:bg-surface-2/60 hover:text-text-primary'"
            @click="tab = 'providers'"
          >
            <span>{{ tr('Providers') }}</span>
            <span class="rounded bg-surface-1 px-1 text-2xs text-text-muted">{{ store.providers.length }}</span>
          </button>
          <button
            type="button"
            class="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-meta font-medium transition-colors"
            :class="tab === 'binding' ? 'bg-surface-2 text-text-primary' : 'text-text-secondary hover:bg-surface-2/60 hover:text-text-primary'"
            @click="tab = 'binding'"
          >
            <span>{{ tr('Agent binding') }}</span>
            <span v-if="chatCount" class="rounded bg-surface-1 px-1 text-2xs text-text-muted">{{ chatCount }}</span>
          </button>
        </div>

        <div v-if="tab === 'providers'" class="flex shrink-0 items-center gap-1">
          <button
            v-if="store.providers.length"
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
            :title="tr('Sync models')"
            :aria-label="tr('Sync models')"
            @click="syncAll"
          >
            <RefreshCw :size="14" :class="syncingAll ? 'animate-spin text-accent' : ''" />
          </button>
          <button
            type="button"
            class="app-key-action h-7 gap-1 px-2.5 text-meta"
            @click="openCreate()"
          >
            <Plus :size="13" />
            <span>{{ tr('Add provider') }}</span>
          </button>
        </div>
      </div>

      <div
        v-else
        class="flex shrink-0 items-center justify-between border-b border-line bg-surface-1 px-4 py-2"
      >
        <button
          type="button"
          class="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-meta font-medium text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
          @click="backToProviders"
        >
          <ArrowLeft :size="14" />
          <span>{{ tr('Back') }}</span>
        </button>
      </div>

      <ProviderEditor
        v-if="editorOpen && providerDraft"
        class="min-h-0 flex-1"
        :draft="providerDraft"
        @cancel="closeEditor"
        @saved="closeEditor"
      />

      <div v-else class="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <ProviderList
          v-if="tab === 'providers'"
          :providers="store.providers"
          @create="openCreate"
          @edit="openEdit"
          @sync="syncProvider"
          @delete="pendingDeleteId = $event"
        />
        <AgentBindingsPanel v-else />
      </div>
    </div>

    <ConfirmDialog
      :model-value="!!pendingDeleteId"
      :title="tr('Delete provider')"
      :message="tr('Its models and role bindings are removed too.')"
      :confirm-text="tr('Delete')"
      variant="danger"
      @update:model-value="value => { if (!value) pendingDeleteId = null }"
      @confirm="confirmDeleteProvider"
    />
  </BaseDrawer>
</template>
