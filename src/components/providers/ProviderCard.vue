<script setup lang="ts">
import { ref } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useModelCatalog, formatModelLabel, MODEL_INPUT_TYPES } from '@/app'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseTag from '@/components/ui/BaseTag.vue'
import { Zap, RefreshCw, Pencil, Plus, Trash2, ChevronDown } from 'lucide-vue-next'
import type { ModelConfig, ModelFieldSource, ModelInputType, ProviderConfig } from '@/types/provider'
import type { ModelEditState } from '@/composables/useModelEdit'

const props = defineProps<{
  provider: ProviderConfig
  editing: ModelEditState | null
}>()

const emit = defineEmits<{
  refresh: []
  edit: []
  'add-custom': []
  delete: []
  'start-edit': [model: ModelConfig]
  'save-edit': []
  'cancel-edit': []
  'revert-auto': []
  'toggle-input': [type: ModelInputType]
}>()

const ui = useUiStore()
const providerStore = useModelCatalog()

function tr(value: string) {
  return ui.text(value)
}

const expanded = ref(false)

function formatTokens(tokens: number | null | undefined): string {
  if (!tokens) return 'Unknown'
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`
  return String(tokens)
}

function sourceLabel(source: ModelFieldSource): string {
  if (source === 'api') return 'API'
  if (source === 'manual') return 'Manual'
  if (source === 'fallback') return 'Fallback'
  return ''
}

function sourceVariant(source: ModelFieldSource): 'accent' | 'warning' | 'success' | 'default' {
  if (source === 'api') return 'success'
  if (source === 'manual') return 'warning'
  if (source === 'fallback') return 'accent'
  return 'default'
}

function modelTagVariant(source: string) {
  if (source === 'custom') return 'warning'
  if (source === 'remote') return 'accent'
  return 'success'
}

function formatSyncedTime(value?: string | null) {
  if (!value) return 'Never synced'
  return new Date(value).toLocaleString()
}

function isEditing(model: ModelConfig): boolean {
  return props.editing?.providerId === props.provider.id && props.editing?.modelId === model.id
}

function hasManualField(model: ModelConfig): boolean {
  return model.contextTokensSource === 'manual'
    || model.maxTokensSource === 'manual'
    || model.inputTypesSource === 'manual'
}
</script>

<template>
  <BaseCard padding="md">
    <div class="flex flex-col gap-4">
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-center gap-3">
          <div class="app-icon-tile flex h-10 w-10 items-center justify-center">
            <Zap :size="18" class="text-accent" />
          </div>
          <div>
            <h3 class="text-sm font-semibold text-text-primary">{{ provider.name }}</h3>
            <p class="text-xs text-text-muted">
              ID: {{ provider.id }} · {{ provider.type }} · {{ provider.models.length }} models
            </p>
            <p class="text-xs text-text-muted mt-0.5">
              Synced: {{ formatSyncedTime(provider.lastSyncedAt) }}
            </p>
            <p class="text-xs text-text-muted mt-0.5 break-all">
              Base URL: {{ provider.baseUrl }}
            </p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <BaseTag :variant="provider.isActive ? 'success' : 'default'" size="sm">
            {{ tr(provider.isActive ? 'Active' : 'Inactive') }}
          </BaseTag>
          <BaseButton
            variant="secondary"
            size="sm"
            :loading="providerStore.isRefreshingProvider(provider.id)"
            @click="emit('refresh')"
          >
            <RefreshCw :size="14" />
            <span>{{ tr('Sync') }}</span>
          </BaseButton>
          <BaseButton variant="secondary" size="sm" @click="emit('edit')">
            <Pencil :size="14" />
            <span>{{ tr('Edit Config') }}</span>
          </BaseButton>
          <BaseButton variant="secondary" size="sm" @click="emit('add-custom')">
            <Plus :size="14" />
            <span>{{ tr('Custom Model') }}</span>
          </BaseButton>
          <button class="app-icon-button app-icon-button--danger" @click="emit('delete')">
            <Trash2 :size="14" />
          </button>
        </div>
      </div>

      <div v-if="provider.models.length" class="app-subpanel overflow-hidden">
        <button
          type="button"
          class="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-surface-2 transition-colors duration-100"
          @click="expanded = !expanded"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium text-text-primary">{{ tr('Models') }}</p>
            <p class="text-xs text-text-muted">
              {{ provider.models.length }} {{ tr('configured model(s)') }}
            </p>
          </div>
          <ChevronDown
            :size="16"
            class="shrink-0 text-text-muted transition-transform"
            :class="expanded ? 'rotate-180' : ''"
          />
        </button>

        <div v-if="expanded" class="grid gap-2 border-t border-surface-4 p-3 md:grid-cols-2">
          <div
            v-for="model in provider.models"
            :key="model.id"
            class="app-subpanel app-subpanel--muted px-3 py-2"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <p class="text-sm font-medium text-text-primary truncate">
                  {{ formatModelLabel(provider.id, model.name) }}
                </p>
                <p class="text-xs text-text-muted mt-0.5 truncate">{{ model.id }}</p>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <BaseTag :variant="model.tier === 'expert' ? 'accent' : 'default'" size="sm">
                  {{ model.tier }}
                </BaseTag>
                <BaseTag :variant="modelTagVariant(model.source)" size="sm">
                  {{ model.source }}
                </BaseTag>
                <BaseTag v-if="model.reasoning?.enabled" variant="warning" size="sm">
                  reasoning {{ model.reasoning.effort }}
                </BaseTag>
              </div>
            </div>

            <div class="mt-2 space-y-1.5 border-t border-surface-4/50 pt-2">
              <div v-if="isEditing(model)" class="space-y-2">
                <label class="flex items-center gap-2">
                  <span class="w-16 shrink-0 text-meta text-text-muted">{{ tr('Context') }}</span>
                  <input
                    v-model="props.editing!.contextTokens"
                    type="number"
                    min="1"
                    placeholder="128000"
                    class="h-7 min-w-0 flex-1 rounded border border-surface-4 bg-surface-2 px-2 text-xs text-text-primary outline-none focus:border-accent"
                    @keydown.enter="emit('save-edit')"
                    @keydown.escape="emit('cancel-edit')"
                  />
                </label>
                <label class="flex items-center gap-2">
                  <span class="w-16 shrink-0 text-meta text-text-muted">{{ tr('Max output') }}</span>
                  <input
                    v-model="props.editing!.maxTokens"
                    type="number"
                    min="1"
                    placeholder="64000"
                    class="h-7 min-w-0 flex-1 rounded border border-surface-4 bg-surface-2 px-2 text-xs text-text-primary outline-none focus:border-accent"
                    @keydown.enter="emit('save-edit')"
                    @keydown.escape="emit('cancel-edit')"
                  />
                </label>
                <div class="flex items-start gap-2">
                  <span class="w-16 shrink-0 pt-1 text-meta text-text-muted">{{ tr('Input') }}</span>
                  <div class="flex flex-wrap gap-1">
                    <button
                      v-for="type in MODEL_INPUT_TYPES"
                      :key="type"
                      type="button"
                      class="rounded-full border px-2 py-0.5 text-meta transition-colors"
                      :class="props.editing!.inputTypes.includes(type)
                        ? 'border-accent bg-accent-subtle text-accent'
                        : 'border-surface-4 text-text-muted hover:text-text-secondary'"
                      @click="emit('toggle-input', type)"
                    >
                      {{ tr(type) }}
                    </button>
                  </div>
                </div>
                <div class="flex justify-end gap-2">
                  <button
                    type="button"
                    class="h-7 rounded border border-surface-4 px-2 text-meta text-text-secondary hover:bg-surface-3"
                    @click="emit('cancel-edit')"
                  >
                    {{ tr('Cancel') }}
                  </button>
                  <button
                    type="button"
                    class="h-7 rounded bg-accent px-2 text-meta font-medium text-white hover:bg-accent/80"
                    @click="emit('save-edit')"
                  >
                    {{ tr('Save') }}
                  </button>
                </div>
              </div>

              <template v-else>
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5">
                    <span class="text-meta text-text-muted">{{ tr('Context') }}:</span>
                    <span class="text-meta font-medium text-text-primary">{{ formatTokens(model.contextTokens) }}</span>
                    <BaseTag v-if="model.contextTokensSource" :variant="sourceVariant(model.contextTokensSource)" size="sm">
                      {{ sourceLabel(model.contextTokensSource) }}
                    </BaseTag>
                  </div>
                  <div class="flex items-center gap-1">
                    <button type="button" class="text-meta text-accent hover:underline" @click="emit('start-edit', model)">
                      {{ tr('Edit') }}
                    </button>
                    <button
                      v-if="hasManualField(model)"
                      type="button"
                      class="text-meta text-text-muted hover:text-text-secondary hover:underline"
                      @click="emit('revert-auto')"
                    >
                      {{ tr('Auto') }}
                    </button>
                  </div>
                </div>
                <div class="flex items-center gap-1.5">
                  <span class="text-meta text-text-muted">{{ tr('Max output') }}:</span>
                  <span class="text-meta font-medium text-text-primary">{{ formatTokens(model.maxTokens) }}</span>
                  <BaseTag v-if="model.maxTokensSource" :variant="sourceVariant(model.maxTokensSource)" size="sm">
                    {{ sourceLabel(model.maxTokensSource) }}
                  </BaseTag>
                </div>
                <div class="flex items-center gap-1.5">
                  <span class="text-meta text-text-muted">{{ tr('Input') }}:</span>
                  <span class="text-meta font-medium text-text-primary">{{ model.inputTypes.map(type => tr(type)).join(', ') }}</span>
                  <BaseTag v-if="model.inputTypesSource" :variant="sourceVariant(model.inputTypesSource)" size="sm">
                    {{ sourceLabel(model.inputTypesSource) }}
                  </BaseTag>
                </div>
              </template>

              <div v-if="model.supportsEmbeddings && model.embeddingDimensions" class="flex items-center gap-1.5">
                <span class="text-meta text-text-muted">{{ tr('Dimensions') }}:</span>
                <span class="text-meta font-medium text-text-primary">{{ model.embeddingDimensions }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </BaseCard>
</template>
