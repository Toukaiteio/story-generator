<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useToast } from '@/composables/useToast'
import { useModelCatalog } from '@/app'
import { useModelEdit } from '@/composables/useModelEdit'
import BaseButton from '@/components/ui/BaseButton.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import { Plus, RefreshCw, Server } from 'lucide-vue-next'
import AgentMappingPanel from '@/components/providers/AgentMappingPanel.vue'
import ProviderCard from '@/components/providers/ProviderCard.vue'
import AddProviderDrawer from '@/components/providers/AddProviderDrawer.vue'
import EditProviderDrawer from '@/components/providers/EditProviderDrawer.vue'
import CustomModelDrawer from '@/components/providers/CustomModelDrawer.vue'

const ui = useUiStore()
const providerStore = useModelCatalog()
const toast = useToast()

function tr(value: string) {
  return ui.text(value)
}

onMounted(() => {
  ui.navigateTo('providers')
  void syncProviderModels()
})

const activeProviderTab = ref<'providers' | 'mapping'>('providers')

const providerTabOptions = [
  { id: 'providers', label: 'Providers', description: 'Manage provider connections and model lists' },
  { id: 'mapping', label: 'Agent Binding', description: 'Bind role models and the default embedding model' },
]

const showAddDrawer = ref(false)
const showEditProviderDrawer = ref(false)
const showCustomModelDrawer = ref(false)
const editingProviderId = ref<string | null>(null)
const customModelProviderId = ref<string | null>(null)
const showDeleteConfirm = ref(false)
const pendingDeleteId = ref<string | null>(null)

const chatModelCount = computed(() =>
  providerStore.modelOptions.filter(option => !option.supportsEmbeddings).length
)

const {
  editing,
  startEdit,
  saveEdit,
  cancelEdit,
  revertToAuto,
  toggleInputType,
} = useModelEdit()

async function syncProviderModels(providerId?: string) {
  const targets = providerId
    ? providerStore.providers.filter(provider => provider.id === providerId)
    : providerStore.providers

  if (!targets.length) return { failures: 0 }

  const results = await Promise.allSettled(
    targets.map(provider => providerStore.refreshProviderModels(provider.id))
  )

  const failures = results.filter(result => result.status === 'rejected')
  if (failures.length) {
    toast.warning(`Model sync completed with ${failures.length} failed provider(s).`)
  } else if (providerId) {
    toast.success('Model list refreshed')
  }

  return { failures: failures.length }
}

async function refreshProvider(providerId: string) {
  try {
    await syncProviderModels(providerId)
  } catch (error: any) {
    toast.error(error?.message || 'Failed to refresh provider models')
  }
}

function openEditProviderDrawer(providerId: string) {
  editingProviderId.value = providerId
  showAddDrawer.value = false
  showCustomModelDrawer.value = false
  showEditProviderDrawer.value = true
}

function openCustomModelDrawer(providerId: string) {
  customModelProviderId.value = providerId
  showCustomModelDrawer.value = true
}

function handleDelete(id: string) {
  pendingDeleteId.value = id
  showDeleteConfirm.value = true
}

function confirmDelete() {
  if (pendingDeleteId.value) {
    providerStore.removeProvider(pendingDeleteId.value)
    pendingDeleteId.value = null
    toast.success('Provider removed')
  }
}
</script>

<template>
  <div class="app-page flex flex-col">
    <div class="app-toolbar">
      <div>
        <h1 class="app-toolbar-title">{{ tr('Providers') }}</h1>
        <p class="app-toolbar-meta">{{ providerStore.providers.length }} {{ tr('providers configured') }} · {{ chatModelCount }} {{ tr('models available') }}</p>
      </div>
      <div class="flex items-center gap-2">
        <BaseButton
          variant="secondary"
          size="sm"
          :loading="providerStore.syncingProviderIds.length > 0"
          :disabled="!providerStore.providers.length"
          @click="syncProviderModels()"
        >
          <RefreshCw :size="14" />
          <span>{{ tr('Sync Models') }}</span>
        </BaseButton>
        <BaseButton variant="primary" size="sm" @click="showAddDrawer = true">
          <Plus :size="14" />
          <span>{{ tr('Add Provider') }}</span>
        </BaseButton>
      </div>
    </div>

    <div class="app-content">
      <div class="mx-auto max-w-6xl space-y-4">
        <div
          v-if="providerStore.providerWarnings.length"
          class="rounded-lg border border-warning/30 bg-warning-subtle/60 px-4 py-3 text-xs text-warning"
        >
          <p class="font-medium">{{ tr('Duplicate provider IDs were detected and renamed automatically.') }}</p>
          <p class="mt-1">
            {{ tr('Model labels use `ProviderID/Model`, so the affected providers were adjusted to keep labels unique.') }}
          </p>
        </div>

        <div class="flex justify-end">
          <div class="app-toolbar-pill flex items-center gap-1">
            <button
              v-for="tab in providerTabOptions"
              :key="tab.id"
              type="button"
              class="min-w-[132px] rounded px-3 py-2 text-center transition-colors duration-150"
              :class="activeProviderTab === tab.id
                ? 'bg-accent/12 text-accent'
                : 'text-text-secondary hover:bg-white/[0.05] hover:text-text-primary'"
              @click="activeProviderTab = tab.id as 'providers' | 'mapping'"
            >
              <div class="text-sm font-semibold">{{ tr(tab.label) }}</div>
            </button>
          </div>
        </div>

        <AgentMappingPanel
          v-if="activeProviderTab === 'mapping'"
          @add="showAddDrawer = true"
        />

        <template v-else>
          <EmptyState
            v-if="!providerStore.providers.length"
            :icon="Server"
            title="No providers configured"
            description="Add a provider, sync its model list, and then map models to your story agents."
          >
            <template #action>
              <BaseButton variant="primary" size="sm" @click="showAddDrawer = true">
                <Plus :size="14" />
                <span>{{ tr('Add Provider') }}</span>
              </BaseButton>
            </template>
          </EmptyState>

          <div v-else class="space-y-3">
            <ProviderCard
              v-for="provider in providerStore.providers"
              :key="provider.id"
              :provider="provider"
              :editing="editing"
              @refresh="refreshProvider(provider.id)"
              @edit="openEditProviderDrawer(provider.id)"
              @add-custom="openCustomModelDrawer(provider.id)"
              @delete="handleDelete(provider.id)"
              @start-edit="model => startEdit(provider.id, model)"
              @save-edit="saveEdit"
              @cancel-edit="cancelEdit"
              @revert-auto="revertToAuto"
              @toggle-input="toggleInputType"
            />
          </div>
        </template>
      </div>
    </div>

    <AddProviderDrawer v-model="showAddDrawer" />
    <EditProviderDrawer v-model="showEditProviderDrawer" :provider-id="editingProviderId" />
    <CustomModelDrawer v-model="showCustomModelDrawer" :provider-id="customModelProviderId" />

    <ConfirmDialog
      v-model="showDeleteConfirm"
      title="Remove Provider"
      message="This will remove the provider and all its model configurations. You can add it back later."
      confirm-text="Remove"
      variant="danger"
      @confirm="confirmDelete"
    />
  </div>
</template>
