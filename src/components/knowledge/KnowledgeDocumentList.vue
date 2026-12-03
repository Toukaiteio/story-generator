<script setup lang="ts">
import { useUiStore } from '@/stores/ui'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseTag from '@/components/ui/BaseTag.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { Search, FileText } from 'lucide-vue-next'
import type { KnowledgeDocument, SearchResult } from '@/types/knowledge'
import { formatDate } from './formatDate'

defineProps<{
  documents: KnowledgeDocument[]
  selectedId: string | null
  searchQuery: string
  matches: SearchResult[]
}>()

defineEmits<{
  'update:searchQuery': [value: string]
  select: [id: string]
}>()

const ui = useUiStore()
</script>

<template>
  <div class="app-panel flex min-h-0 flex-col overflow-hidden">
    <div class="app-panel-header">
      <BaseInput
        :model-value="searchQuery"
        placeholder="Search documents..."
        :icon="Search"
        @update:model-value="$emit('update:searchQuery', $event)"
      />
    </div>

    <div class="flex-1 overflow-y-auto p-3 space-y-2">
      <button
        v-for="doc in documents"
        :key="doc.id"
        class="app-list-item p-3"
        :class="selectedId === doc.id ? 'app-list-item--active' : ''"
        @click="$emit('select', doc.id)"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-sm font-semibold text-text-primary truncate">{{ doc.name }}</div>
            <div class="text-meta text-text-secondary mt-0.5 line-clamp-2">
              {{ doc.sourceName || doc.fileType || ui.text(doc.source === 'manual' ? 'Manual entry' : 'Uploaded document') }}
            </div>
          </div>
          <div class="shrink-0">
            <BaseTag size="sm">{{ doc.source }}</BaseTag>
          </div>
        </div>
        <div class="flex items-center gap-1.5 mt-3 flex-wrap">
          <BaseTag v-if="doc.fileType" size="sm">{{ doc.fileType }}</BaseTag>
          <BaseTag size="sm">{{ doc.chunks.length }} {{ ui.text('chunks') }}</BaseTag>
          <BaseTag size="sm">{{ formatDate(doc.updatedAt) }}</BaseTag>
        </div>
      </button>

      <EmptyState
        v-if="!documents.length"
        :icon="FileText"
        :title="ui.text('No documents')"
        :description="searchQuery.trim() ? ui.text('No documents matched your search.') : ui.text('Upload files or add text to populate this knowledge base.')"
      />
    </div>

    <div v-if="searchQuery.trim() && matches.length" class="border-t border-surface-4 p-3 space-y-2">
      <p class="text-xs font-medium text-text-secondary uppercase tracking-wider">{{ ui.text('Content Matches') }}</p>
      <div class="space-y-2 max-h-48 overflow-y-auto">
        <div
          v-for="result in matches.slice(0, 5)"
          :key="result.chunk.id"
          class="app-subpanel p-2"
        >
          <div class="text-meta font-medium text-text-secondary mb-1">{{ ui.text('Score') }} {{ result.score }}</div>
          <div class="text-xs text-text-primary line-clamp-4 whitespace-pre-wrap">{{ result.highlight }}</div>
        </div>
      </div>
    </div>
  </div>
</template>
