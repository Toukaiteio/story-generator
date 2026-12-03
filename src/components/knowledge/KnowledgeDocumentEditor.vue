<script setup lang="ts">
import { useUiStore } from '@/stores/ui'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseTag from '@/components/ui/BaseTag.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { FileText, Save, Trash2 } from 'lucide-vue-next'
import type { KnowledgeDocument } from '@/types/knowledge'

defineProps<{
  document: KnowledgeDocument | null
  form: { name: string; content: string }
}>()

defineEmits<{
  delete: []
  save: []
}>()

const ui = useUiStore()
</script>

<template>
  <div class="app-panel min-h-0 overflow-y-auto p-4">
    <template v-if="document">
      <div class="flex items-start justify-between gap-4 mb-4">
        <div class="min-w-0">
          <h3 class="text-sm font-semibold text-text-primary truncate">{{ document.name }}</h3>
          <div class="flex items-center gap-2 mt-2 flex-wrap">
            <BaseTag size="sm">{{ document.source }}</BaseTag>
            <BaseTag v-if="document.fileType" size="sm">{{ document.fileType }}</BaseTag>
            <BaseTag v-if="document.sourceName" size="sm">{{ document.sourceName }}</BaseTag>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <BaseButton variant="danger" size="sm" @click="$emit('delete')">
            <Trash2 :size="14" />
            <span>{{ ui.text('Delete') }}</span>
          </BaseButton>
          <BaseButton variant="primary" size="sm" @click="$emit('save')">
            <Save :size="14" />
            <span>{{ ui.text('Save') }}</span>
          </BaseButton>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <BaseInput v-model="form.name" label="Document Name" />
        <div class="app-subpanel px-3 py-2">
          <p class="text-xs font-medium text-text-secondary">{{ ui.text('Content Format') }}</p>
          <p class="text-sm text-text-primary mt-1">{{ ui.text('Stored as markdown text inside the knowledge base') }}</p>
        </div>
      </div>

      <BaseTextarea
        v-model="form.content"
        class="mt-4"
        label="Markdown Content"
        :rows="22"
        :auto-resize="true"
      />
    </template>

    <EmptyState
      v-else
      :icon="FileText"
      :title="ui.text('Select a document')"
      :description="ui.text('Pick a document to inspect or edit its markdown content.')"
    />
  </div>
</template>
