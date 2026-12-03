<script setup lang="ts">
import { useUiStore } from '@/stores/ui'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import BaseTag from '@/components/ui/BaseTag.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import { RefreshCw, Upload, Plus, FileText, FileDown, Save } from 'lucide-vue-next'
import type { KnowledgeBase } from '@/types/knowledge'
import type { KnowledgeBaseFormState } from '@/composables/useKnowledgeBaseForm'
import { formatDate } from './formatDate'

defineProps<{
  base: KnowledgeBase
  form: KnowledgeBaseFormState
  embeddingOptions: { label: string; value: string }[]
}>()

defineEmits<{
  reindex: []
  upload: []
  'add-text': []
  edit: []
  export: []
  save: []
}>()

const ui = useUiStore()

const knowledgeModeOptions = [
  { label: 'Keyword', value: 'keyword' },
  { label: 'Vector', value: 'vector' },
  { label: 'Hybrid', value: 'hybrid' },
]
</script>

<template>
  <section class="app-panel p-4">
    <div class="flex items-start justify-between gap-4">
      <div class="min-w-0">
        <div class="flex items-center gap-2 flex-wrap">
          <h2 class="text-base font-semibold text-text-primary truncate">{{ base.name }}</h2>
          <BaseTag size="sm">{{ base.documents.length }} {{ ui.text('docs') }}</BaseTag>
          <BaseTag size="sm">{{ ui.text(base.mode) }}</BaseTag>
        </div>
        <p class="text-xs text-text-secondary mt-1">
          {{ ui.text('Updated') }} {{ formatDate(base.updatedAt) }}
        </p>
        <p class="text-xs text-text-secondary mt-1">
          {{ ui.text(base.indexingStatus === 'ready' ? 'Indexed' : base.indexingStatus === 'indexing' ? 'Indexing' : base.mode === 'keyword' ? 'Keyword only' : 'Needs indexing') }}
          <span v-if="base.lastIndexedAt"> · {{ ui.text('Last indexed') }} {{ formatDate(base.lastIndexedAt) }}</span>
        </p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <BaseButton v-if="base.mode !== 'keyword'" variant="secondary" size="sm" @click="$emit('reindex')">
          <RefreshCw :size="14" />
          <span>{{ ui.text('Reindex') }}</span>
        </BaseButton>
        <BaseButton variant="secondary" size="sm" @click="$emit('upload')">
          <Upload :size="14" />
          <span>{{ ui.text('Upload') }}</span>
        </BaseButton>
        <BaseButton variant="secondary" size="sm" @click="$emit('add-text')">
          <Plus :size="14" />
          <span>{{ ui.text('Add Text') }}</span>
        </BaseButton>
        <BaseButton variant="ghost" size="sm" @click="$emit('edit')">
          <FileText :size="14" />
          <span>{{ ui.text('Edit') }}</span>
        </BaseButton>
        <BaseButton variant="primary" size="sm" @click="$emit('export')">
          <FileDown :size="14" />
          <span>{{ ui.text('Export') }}</span>
        </BaseButton>
      </div>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
      <BaseInput v-model="form.name" label="Base Name" />
      <BaseTextarea
        v-model="form.description"
        label="Description"
        :rows="3"
        :auto-resize="true"
      />
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
      <BaseSelect v-model="form.mode" label="Mode" :options="knowledgeModeOptions" />
      <BaseSelect
        v-model="form.embeddingRef"
        label="Embedding Model"
        :options="embeddingOptions"
        :disabled="form.mode === 'keyword'"
        placeholder="Choose an embedding model"
      />
    </div>
    <p class="text-xs text-text-secondary mt-2">
      {{ ui.text('Keyword mode uses the built-in text search. Vector and hybrid modes require an embedding model and reindexing.') }}
    </p>

    <div class="mt-4 flex justify-end">
      <BaseButton variant="primary" size="sm" @click="$emit('save')">
        <Save :size="14" />
        <span>{{ ui.text('Save Base') }}</span>
      </BaseButton>
    </div>
  </section>
</template>
