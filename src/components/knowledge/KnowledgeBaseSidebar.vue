<script setup lang="ts">
import { useUiStore } from '@/stores/ui'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseDropdown from '@/components/ui/BaseDropdown.vue'
import BaseTag from '@/components/ui/BaseTag.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { BookOpen, FileDown, FileText, MoreVertical, Plus, Trash2 } from 'lucide-vue-next'
import type { KnowledgeBase } from '@/types/knowledge'
import { formatDate } from './formatDate'

defineProps<{
  bases: KnowledgeBase[]
  activeBaseId: string | null
}>()

const emit = defineEmits<{
  select: [id: string]
  create: []
  edit: [id: string]
  export: [id: string]
  delete: [id: string]
}>()

const ui = useUiStore()

function getBaseDropdownItems(baseId: string) {
  return [
    { label: 'Edit', icon: FileText, action: () => emit('edit', baseId) },
    { label: 'Export', icon: FileDown, action: () => emit('export', baseId) },
    { divider: true },
    { label: 'Delete', icon: Trash2, danger: true, action: () => emit('delete', baseId) },
  ]
}
</script>

<template>
  <aside class="app-panel flex min-h-0 flex-col overflow-hidden">
    <div class="app-panel-header flex items-center justify-between gap-3">
      <div>
        <p class="app-section-title">{{ ui.text('Knowledge Bases') }}</p>
        <p class="mt-1 text-xs app-muted">{{ bases.length }} {{ ui.text('total') }}</p>
      </div>
      <BaseButton variant="ghost" size="sm" @click="$emit('create')">
        <Plus :size="14" />
        <span>{{ ui.text('New') }}</span>
      </BaseButton>
    </div>

    <div class="flex-1 overflow-y-auto p-3 space-y-2">
      <button
        v-for="base in bases"
        :key="base.id"
        class="app-list-item p-3"
        :class="activeBaseId === base.id ? 'app-list-item--active' : ''"
        @click="$emit('select', base.id)"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-sm font-semibold text-text-primary truncate">{{ base.name }}</div>
            <div class="text-meta text-text-secondary mt-0.5 line-clamp-2">{{ base.description || ui.text('No description') }}</div>
          </div>
          <div class="flex items-center gap-1 shrink-0" @click.stop>
            <BaseDropdown :items="getBaseDropdownItems(base.id)">
              <template #trigger>
                <div class="w-6 h-6 flex items-center justify-center rounded text-text-muted hover:text-text-secondary hover:bg-surface-4">
                  <MoreVertical :size="14" />
                </div>
              </template>
            </BaseDropdown>
          </div>
        </div>
        <div class="flex items-center gap-2 mt-3">
          <BaseTag size="sm">{{ base.documents.length }} {{ ui.text('docs') }}</BaseTag>
          <BaseTag size="sm">{{ formatDate(base.updatedAt) }}</BaseTag>
        </div>
      </button>

      <EmptyState
        v-if="!bases.length"
        :icon="BookOpen"
        :title="ui.text('No knowledge bases yet')"
        :description="ui.text('Create a base, import a bundle, or upload documents to start building reference material.')"
      >
        <template #action>
          <BaseButton variant="primary" size="sm" @click="$emit('create')">
            <Plus :size="14" />
            <span>{{ ui.text('Create Base') }}</span>
          </BaseButton>
        </template>
      </EmptyState>
    </div>
  </aside>
</template>
