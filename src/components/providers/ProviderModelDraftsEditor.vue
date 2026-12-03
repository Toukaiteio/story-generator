<script setup lang="ts">
import { useUiStore } from '@/stores/ui'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { RefreshCw, Plus, Trash2, Server } from 'lucide-vue-next'
import type { ModelDraft } from '@/composables/useProviderModelDrafts'
import { tierOptions, reasoningEffortOptions } from './providerOptions'

defineProps<{
  drafts: ModelDraft[]
  subtitle: string
}>()

defineEmits<{
  sync: []
  add: []
  remove: [index: number]
}>()

const ui = useUiStore()

function tr(value: string) {
  return ui.text(value)
}
</script>

<template>
  <div class="mt-1 flex-1 min-h-0 flex flex-col">
    <div class="flex items-center justify-between gap-2 mb-2">
      <div>
        <p class="text-xs font-medium text-text-secondary">{{ tr('Model Drafts') }}</p>
        <p class="text-meta text-text-muted mt-0.5">
          {{ tr(subtitle) }}
        </p>
      </div>
      <div class="flex items-center gap-2">
        <BaseButton type="button" variant="secondary" size="sm" @click="$emit('sync')">
          <RefreshCw :size="14" />
          <span>{{ tr('Sync') }}</span>
        </BaseButton>
        <BaseButton type="button" variant="secondary" size="sm" @click="$emit('add')">
          <Plus :size="14" />
          <span>{{ tr('Add') }}</span>
        </BaseButton>
      </div>
    </div>

    <div class="flex-1 min-h-0 space-y-3 overflow-y-auto pr-1">
      <div
        v-for="(model, index) in drafts"
        :key="`${model.id || 'draft'}-${index}`"
        class="app-subpanel p-3"
      >
        <div class="flex items-start justify-between gap-2 mb-3">
          <div>
            <p class="text-sm font-medium text-text-primary">
              {{ model.name || model.id || tr('New model') }}
            </p>
            <p class="text-xs text-text-muted mt-0.5">
              {{ model.id || tr('Model ID required') }}
            </p>
          </div>
          <button
            class="app-icon-button app-icon-button--danger"
            @click="$emit('remove', index)"
          >
            <Trash2 :size="14" />
          </button>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <BaseInput v-model="model.id" label="Model ID" placeholder="e.g. gpt-4o-mini" />
          <BaseInput v-model="model.name" label="Display Name" placeholder="e.g. GPT-4o Mini" />
        </div>

        <div class="grid grid-cols-2 gap-2 mt-2">
          <BaseSelect
            v-model="model.tier"
            label="Tier"
            :options="tierOptions"
          />
          <BaseInput v-model="model.maxTokens" label="Max Tokens" type="number" min="1" />
        </div>

        <div class="mt-2">
          <p class="text-xs font-medium text-text-secondary mb-1.5">{{ tr('Streaming') }}</p>
          <div class="flex gap-2">
            <button
              type="button"
              class="flex-1 h-9 rounded-md border text-sm transition-colors duration-100"
              :class="model.supportsStreaming
                ? 'border-accent bg-accent-subtle text-accent'
                : 'border-surface-4 bg-surface-1 text-text-secondary hover:border-surface-5'"
              @click="model.supportsStreaming = true"
            >
              {{ tr('Supported') }}
            </button>
            <button
              type="button"
              class="flex-1 h-9 rounded-md border text-sm transition-colors duration-100"
              :class="!model.supportsStreaming
                ? 'border-accent bg-accent-subtle text-accent'
                : 'border-surface-4 bg-surface-1 text-text-secondary hover:border-surface-5'"
              @click="model.supportsStreaming = false"
            >
              {{ tr('Disabled') }}
            </button>
          </div>
        </div>

        <div class="mt-2">
          <p class="text-xs font-medium text-text-secondary mb-1.5">{{ tr('Embedding') }}</p>
          <div class="flex gap-2">
            <button
              type="button"
              class="flex-1 h-9 rounded-md border text-sm transition-colors duration-100"
              :class="model.supportsEmbeddings
                ? 'border-accent bg-accent-subtle text-accent'
                : 'border-surface-4 bg-surface-1 text-text-secondary hover:border-surface-5'"
              @click="model.supportsEmbeddings = true"
            >
              {{ tr('Supported') }}
            </button>
            <button
              type="button"
              class="flex-1 h-9 rounded-md border text-sm transition-colors duration-100"
              :class="!model.supportsEmbeddings
                ? 'border-accent bg-accent-subtle text-accent'
                : 'border-surface-4 bg-surface-1 text-text-secondary hover:border-surface-5'"
              @click="model.supportsEmbeddings = false"
            >
              {{ tr('Disabled') }}
            </button>
          </div>
          <BaseInput
            v-if="model.supportsEmbeddings"
            v-model="model.embeddingDimensions"
            label="Embedding Dimensions"
            type="number"
            min="1"
            placeholder="e.g. 1536"
            class="mt-2"
          />
        </div>

        <div class="app-subpanel app-subpanel--muted mt-3 p-3">
          <div class="flex items-center justify-between gap-2 mb-2">
            <div>
              <p class="text-xs font-medium text-text-secondary">{{ tr('Reasoning') }}</p>
              <p class="text-meta text-text-muted mt-0.5">
                {{ tr('Optional reasoning profile for this model.') }}
              </p>
            </div>
            <button
              type="button"
              class="px-2.5 h-7 rounded-md border text-xs transition-colors duration-100"
              :class="model.reasoning.enabled
                ? 'border-accent bg-accent-subtle text-accent'
                : 'border-surface-4 bg-surface-1 text-text-secondary hover:border-surface-5'"
              @click="model.reasoning.enabled = !model.reasoning.enabled"
            >
              {{ tr(model.reasoning.enabled ? 'Enabled' : 'Disabled') }}
            </button>
          </div>

          <BaseSelect
            v-model="model.reasoning.effort"
            label="Effort"
            :disabled="!model.reasoning.enabled"
            :options="reasoningEffortOptions"
          />
        </div>
      </div>

      <EmptyState
        v-if="!drafts.length"
        :icon="Server"
        title="No models drafted"
        description="Open this panel and wait for the auto-sync, or click Sync to fetch the model list."
      />
    </div>
  </div>
</template>
