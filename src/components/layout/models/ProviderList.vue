<script setup lang="ts">
import { ref } from 'vue'
import { ChevronDown, ChevronRight, Pencil, Plus, RefreshCw, Server, Trash2 } from 'lucide-vue-next'
import BaseTag from '@/components/ui/BaseTag.vue'
import ModelSettingsPanel from './ModelSettingsPanel.vue'
import { formatModelLabel, formatTokenLimit, useModelCatalog } from '@/app'
import { useModelEdit } from '@/composables/useModelEdit'
import { useToast } from '@/composables/useToast'
import { translatePhrase } from '@/i18n'
import type { ProviderConfig, ProviderType } from '@/types/provider'

const props = defineProps<{
  providers: ProviderConfig[]
}>()

const emit = defineEmits<{
  create: [type?: ProviderType]
  edit: [providerId: string]
  sync: [providerId: string]
  delete: [providerId: string]
}>()

const tr = translatePhrase
const store = useModelCatalog()
const toast = useToast()

const {
  editing: editingModel,
  startEdit: startModelEdit,
  saveEdit: saveModelEdit,
  cancelEdit: cancelModelEdit,
  revertToAuto: revertModelLimits,
} = useModelEdit()

const presets: Array<{ type: ProviderType; title: string; subtitle: string }> = [
  { type: 'openai', title: 'OpenAI', subtitle: 'OpenAI-compatible relays and GPT models' },
  { type: 'openai-responses', title: 'OpenAI Responses', subtitle: 'OpenAI Responses API endpoint' },
  { type: 'anthropic', title: 'Anthropic', subtitle: 'Claude Messages API' },
  { type: 'google', title: 'Google GenAI', subtitle: 'Gemini GenAI API' },
]

const expandedIds = ref<string[]>([])
const customProviderId = ref<string | null>(null)
const customModelId = ref('')
const customModelName = ref('')

function toggleExpanded(id: string) {
  expandedIds.value = expandedIds.value.includes(id)
    ? expandedIds.value.filter(item => item !== id)
    : [...expandedIds.value, id]
}

function openCustomModel(providerId: string) {
  customProviderId.value = providerId
  customModelId.value = ''
  customModelName.value = ''
  if (!expandedIds.value.includes(providerId)) {
    expandedIds.value = [...expandedIds.value, providerId]
  }
}

function addCustomModel() {
  if (!customProviderId.value || !customModelId.value.trim()) return
  store.addCustomModel(customProviderId.value, {
    id: customModelId.value.trim(),
    name: customModelName.value.trim() || customModelId.value.trim(),
    tier: 'standard',
    maxTokens: 64000,
    supportsStreaming: true,
    supportsEmbeddings: false,
    embeddingDimensions: null,
    source: 'custom',
    reasoning: { enabled: true, effort: 'medium' },
  })
  store.ensureAgentModelBindings()
  customProviderId.value = null
  toast.success('Custom model added')
}
</script>

<template>
  <div v-if="!props.providers.length" class="space-y-4">
    <div class="rounded-xl border border-line bg-surface-1 p-4">
      <div class="flex items-start gap-3">
        <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-subtle text-accent">
          <Server :size="17" />
        </span>
        <div class="min-w-0">
          <p class="text-caption font-semibold text-text-primary">{{ tr('No providers yet') }}</p>
        </div>
      </div>

      <div class="mt-3 divide-y divide-line/60 overflow-hidden rounded-lg border border-line">
        <button
          v-for="preset in presets"
          :key="preset.type"
          type="button"
          class="flex w-full items-center justify-between gap-3 bg-surface-1 px-3 py-2.5 text-left transition-colors hover:bg-surface-2/60"
          @click="emit('create', preset.type)"
        >
          <div class="min-w-0">
            <p class="text-caption font-medium text-text-primary">{{ tr(preset.title) }}</p>
            <p class="truncate text-meta text-text-muted">{{ tr(preset.subtitle) }}</p>
          </div>
          <ChevronRight :size="15" class="shrink-0 text-text-muted" />
        </button>
      </div>
    </div>
  </div>

  <div v-else class="space-y-3">
    <div
      v-for="provider in props.providers"
      :key="provider.id"
      class="overflow-hidden rounded-xl border border-line bg-surface-1"
    >
      <div class="flex items-center gap-2.5 px-3.5 py-3">
        <span
          class="h-2 w-2 shrink-0 rounded-full"
          :class="provider.isActive ? 'bg-success' : 'bg-text-muted/40'"
          :title="tr(provider.isActive ? 'Enabled' : 'Disabled')"
        />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <p class="truncate text-caption font-semibold text-text-primary">{{ provider.name }}</p>
            <span class="shrink-0 rounded-md bg-surface-2 px-1.5 py-0.5 text-2xs text-text-secondary">
              {{ provider.type }}
            </span>
          </div>
          <p class="mt-0.5 truncate text-meta text-text-muted">{{ provider.baseUrl }}</p>
        </div>

        <div class="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
            :title="tr('Fetch models')"
            :aria-label="tr('Fetch models')"
            @click="emit('sync', provider.id)"
          >
            <RefreshCw :size="14" :class="store.isRefreshingProvider(provider.id) ? 'animate-spin text-accent' : ''" />
          </button>
          <button
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
            :title="tr('Edit')"
            :aria-label="tr('Edit')"
            @click="emit('edit', provider.id)"
          >
            <Pencil :size="14" />
          </button>
          <button
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-danger-subtle hover:text-danger"
            :title="tr('Delete provider')"
            :aria-label="tr('Delete provider')"
            @click="emit('delete', provider.id)"
          >
            <Trash2 :size="14" />
          </button>
        </div>
      </div>

      <div class="flex items-center justify-between border-t border-line/60 bg-surface-2/30 px-3.5 py-1.5">
        <button
          type="button"
          class="flex items-center gap-1.5 text-meta font-medium text-text-secondary transition-colors hover:text-text-primary"
          @click="toggleExpanded(provider.id)"
        >
          <ChevronDown
            :size="13"
            class="transition-transform"
            :class="expandedIds.includes(provider.id) ? '' : '-rotate-90'"
          />
          <span>{{ provider.models.length }} {{ tr('models') }}</span>
        </button>

        <button
          type="button"
          class="inline-flex h-6 items-center gap-1 rounded-md px-2 text-2xs font-medium text-accent transition-colors hover:bg-accent-subtle"
          @click="openCustomModel(provider.id)"
        >
          <Plus :size="12" />
          <span>{{ tr('Custom model') }}</span>
        </button>
      </div>

      <div v-if="customProviderId === provider.id" class="border-t border-line/60 bg-surface-2/40 px-3.5 py-2.5">
        <div class="flex flex-col gap-1.5 sm:flex-row">
          <input
            v-model="customModelId"
            type="text"
            autocomplete="off"
            spellcheck="false"
            class="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface-1 px-2.5 text-caption text-text-primary outline-none focus:border-accent/50"
            :placeholder="tr('Model id')"
            @keydown.enter="addCustomModel"
          />
          <input
            v-model="customModelName"
            type="text"
            autocomplete="off"
            spellcheck="false"
            class="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface-1 px-2.5 text-caption text-text-primary outline-none focus:border-accent/50"
            :placeholder="tr('Display name')"
            @keydown.enter="addCustomModel"
          />
        </div>
        <div class="mt-2 flex justify-end gap-1.5">
          <button
            type="button"
            class="h-7 rounded-lg px-2.5 text-meta text-text-secondary hover:bg-surface-2"
            @click="customProviderId = null"
          >
            {{ tr('Cancel') }}
          </button>
          <button
            type="button"
            class="h-7 rounded-lg bg-accent px-3 text-meta font-medium text-text-inverse disabled:opacity-40"
            :disabled="!customModelId.trim()"
            @click="addCustomModel"
          >
            {{ tr('Add') }}
          </button>
        </div>
      </div>

      <div v-if="expandedIds.includes(provider.id)" class="divide-y divide-line/50 border-t border-line/60">
        <div v-for="model in provider.models" :key="model.id" class="px-3.5 py-2">
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <span class="truncate text-caption font-medium text-text-primary">{{ formatModelLabel(provider.id, model.name) }}</span>
                <BaseTag v-if="model.tier === 'expert'" variant="accent" size="sm">{{ model.tier }}</BaseTag>
                <BaseTag v-if="model.inputTypes.includes('image')" variant="success" size="sm">{{ tr('vision') }}</BaseTag>
              </div>
              <p class="mt-0.5 text-2xs text-text-muted">
                {{ formatTokenLimit(model.contextTokens) }} {{ tr('Context') }} · {{ formatTokenLimit(model.maxTokens) }} {{ tr('Max output') }} · {{ model.inputTypes.map(type => tr(type)).join(', ') }}
              </p>
            </div>
            <button
              v-if="editingModel?.providerId !== provider.id || editingModel?.modelId !== model.id"
              type="button"
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-2 hover:text-text-primary"
              :title="tr('Edit')"
              @click="startModelEdit(provider.id, model)"
            >
              <Pencil :size="13" />
            </button>
          </div>

          <div
            v-if="editingModel?.providerId === provider.id && editingModel?.modelId === model.id"
            class="mt-2 space-y-2 rounded-lg border border-line/80 bg-surface-2/40 p-2.5"
          >
            <ModelSettingsPanel :model="editingModel" />

            <div class="flex items-center justify-between pt-0.5">
              <button
                v-if="model.contextTokensSource === 'manual' || model.maxTokensSource === 'manual' || model.inputTypesSource === 'manual'"
                type="button"
                class="text-2xs text-text-muted hover:text-text-secondary hover:underline"
                @click="revertModelLimits"
              >
                {{ tr('Auto') }}
              </button>
              <span v-else />
              <div class="flex gap-1.5">
                <button type="button" class="h-7 rounded-lg px-2.5 text-meta text-text-secondary hover:bg-surface-2" @click="cancelModelEdit">
                  {{ tr('Cancel') }}
                </button>
                <button type="button" class="h-7 rounded-lg bg-accent px-2.5 text-meta font-medium text-text-inverse" @click="saveModelEdit">
                  {{ tr('Save') }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
