<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Upload, FileText, Plus, BookOpen } from 'lucide-vue-next'
import { useUiStore } from '@/stores/ui'
import { useToast } from '@/composables/useToast'
import { useKnowledgeLibrary, useModelCatalog, useProviderRuntime } from '@/app'
import BaseButton from '@/components/ui/BaseButton.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import { useKnowledgeBaseForm } from '@/composables/useKnowledgeBaseForm'
import { useKnowledgeFiles } from '@/composables/useKnowledgeFiles'
import KnowledgeBaseSidebar from '@/components/knowledge/KnowledgeBaseSidebar.vue'
import KnowledgeBasePanel from '@/components/knowledge/KnowledgeBasePanel.vue'
import KnowledgeDocumentList from '@/components/knowledge/KnowledgeDocumentList.vue'
import KnowledgeDocumentEditor from '@/components/knowledge/KnowledgeDocumentEditor.vue'
import KnowledgeBaseFormDrawer from '@/components/knowledge/KnowledgeBaseFormDrawer.vue'
import KnowledgeTextDrawer from '@/components/knowledge/KnowledgeTextDrawer.vue'

type DeleteTarget =
  | { type: 'base'; id: string }
  | { type: 'document'; id: string }

const ui = useUiStore()
const knowledgeStore = useKnowledgeLibrary()
const providerStore = useModelCatalog()
const providerManager = useProviderRuntime()
const toast = useToast()

const searchQuery = ref('')
const showTextDrawer = ref(false)
const showDeleteConfirm = ref(false)
const deleteTarget = ref<DeleteTarget | null>(null)
const selectedDocumentId = ref<string | null>(null)

const textForm = reactive({
  name: '',
  content: '',
})

const documentForm = reactive({
  name: '',
  content: '',
})

const activeBase = computed(() => knowledgeStore.activeKnowledgeBase)
const documentList = computed(() => activeBase.value?.documents ?? [])

const filteredDocuments = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  if (!query) return documentList.value

  return documentList.value.filter(doc =>
    [doc.name, doc.sourceName ?? '', doc.fileType ?? '', doc.content]
      .some(value => value.toLowerCase().includes(query))
  )
})

const selectedDocument = computed(() =>
  documentList.value.find(doc => doc.id === selectedDocumentId.value) ?? null
)

const searchMatches = computed(() => {
  const query = searchQuery.value.trim()
  if (!query || !activeBase.value) return []
  return knowledgeStore.searchResults
})

const deleteDialogTitle = computed(() => deleteTarget.value?.type === 'document' ? 'Delete Document' : 'Delete Knowledge Base')
const deleteDialogMessage = computed(() => {
  if (deleteTarget.value?.type === 'document') {
    return 'This will permanently delete the selected document from the knowledge base.'
  }
  return 'This will permanently delete the selected knowledge base and all of its documents. This action cannot be undone.'
})

const {
  showBaseDrawer,
  baseForm,
  embeddingModelOptions,
  baseDialogTitle,
  baseDialogConfirm,
  syncBaseForm,
  openCreateBaseDrawer,
  openEditBaseDrawer,
  saveBase,
} = useKnowledgeBaseForm(activeBase)

function syncDocumentForm(document = selectedDocument.value) {
  documentForm.name = document?.name ?? ''
  documentForm.content = document?.content ?? ''
}

async function refreshSearchResults() {
  const query = searchQuery.value.trim()
  if (!activeBase.value || !query) {
    knowledgeStore.search('', '')
    return
  }

  await knowledgeStore.searchAsync(activeBase.value.id, query)
}

watch(activeBase, (base) => {
  syncBaseForm(base ?? undefined)

  if (!base) {
    selectedDocumentId.value = null
    syncDocumentForm(null)
    refreshSearchResults()
    return
  }

  if (!base.documents.some(doc => doc.id === selectedDocumentId.value)) {
    selectedDocumentId.value = base.documents[0]?.id ?? null
  }

  if (!base.documents.length) {
    selectedDocumentId.value = null
  }

  refreshSearchResults()
}, { immediate: true })

watch(selectedDocument, (document) => {
  syncDocumentForm(document ?? undefined)
}, { immediate: true })

watch(searchQuery, () => { void refreshSearchResults() })

function handleBaseSelect(baseId: string) {
  knowledgeStore.setActiveKnowledgeBase(baseId)
  selectedDocumentId.value = null
}

function openDeleteBaseConfirm(baseId: string) {
  deleteTarget.value = { type: 'base', id: baseId }
  showDeleteConfirm.value = true
}

function openDeleteDocumentConfirm(documentId: string) {
  deleteTarget.value = { type: 'document', id: documentId }
  showDeleteConfirm.value = true
}

async function confirmDelete() {
  const target = deleteTarget.value
  if (!target) return

  if (target.type === 'base') {
    const base = knowledgeStore.getKnowledgeBaseById(target.id)
    await knowledgeStore.removeKnowledgeBase(target.id)
    toast.success(`Knowledge base "${base?.name ?? 'Untitled'}" deleted`)
    selectedDocumentId.value = null
  } else {
    const base = activeBase.value
    const document = base?.documents.find(doc => doc.id === target.id)
    knowledgeStore.removeDocument(base?.id ?? '', target.id)
    toast.success(`Document "${document?.name ?? 'Untitled'}" deleted`)
    if (selectedDocumentId.value === target.id) {
      selectedDocumentId.value = base?.documents.find(doc => doc.id !== target.id)?.id ?? null
    }
    refreshSearchResults()
  }

  deleteTarget.value = null
  showDeleteConfirm.value = false
}

function cancelDelete() {
  deleteTarget.value = null
}

function reindexActiveBase() {
  if (!activeBase.value) return
  if (activeBase.value.mode === 'keyword') {
    toast.warning('Keyword mode does not require reindexing')
    return
  }
  if (!activeBase.value.embedding.providerModelRef) {
    toast.warning('Select an embedding model first')
    return
  }
  void knowledgeStore.reindexKnowledgeBase(activeBase.value.id)
    .then(() => toast.success('Knowledge base reindexed'))
    .catch((error: any) => toast.error(error?.message || 'Failed to reindex'))
}

function openAddTextDrawer() {
  if (!activeBase.value) {
    toast.warning('Create or select a knowledge base first')
    return
  }
  textForm.name = ''
  textForm.content = ''
  showTextDrawer.value = true
}

function saveTextDocument() {
  if (!activeBase.value) return
  const name = textForm.name.trim()
  const content = textForm.content.trim()
  if (!name || !content) {
    toast.error('Document name and content are required')
    return
  }

  const doc = knowledgeStore.addDocument(activeBase.value.id, name, content, 'manual')
  if (!doc) {
    toast.error('Failed to add document')
    return
  }

  selectedDocumentId.value = doc.id
  showTextDrawer.value = false
  toast.success(`Document "${doc.name}" added`)
  refreshSearchResults()
}

function saveSelectedDocument() {
  if (!activeBase.value || !selectedDocument.value) return

  const updated = knowledgeStore.updateDocument(activeBase.value.id, selectedDocument.value.id, {
    name: documentForm.name.trim(),
    content: documentForm.content,
  })

  if (!updated) {
    toast.error('Failed to save document')
    return
  }

  refreshSearchResults()
  toast.success(`Document "${updated.name}" saved`)
}

function deleteSelectedDocument() {
  if (!activeBase.value || !selectedDocument.value) return
  openDeleteDocumentConfirm(selectedDocument.value.id)
}

function selectDocument(documentId: string) {
  selectedDocumentId.value = documentId
}

const {
  baseImportInputRef,
  documentImportInputRef,
  exportKnowledgeBase,
  openImportBaseDialog,
  openDocumentImportDialog,
  handleBaseImportInputChange,
  handleDocumentImportInputChange,
} = useKnowledgeFiles({
  activeBase,
  selectDocument,
  refreshSearchResults,
})

onMounted(() => ui.navigateTo('knowledge'))

watch(
  () => providerStore.providers,
  (providers) => {
    providerManager.setProviders(providers)
  },
  { deep: true, immediate: true }
)
</script>

<template>
  <div class="app-page flex flex-col">
    <div class="app-toolbar">
      <div>
        <h1 class="app-toolbar-title">{{ ui.text('Knowledge Base') }}</h1>
        <p class="app-toolbar-meta">{{ knowledgeStore.sortedKnowledgeBases.length }} {{ ui.text('total') }}</p>
      </div>
      <div class="flex items-center gap-2">
        <BaseButton variant="secondary" size="sm" @click="openImportBaseDialog">
          <Upload :size="14" />
          <span>{{ ui.text('Import Base') }}</span>
        </BaseButton>
        <BaseButton variant="secondary" size="sm" @click="openDocumentImportDialog">
          <FileText :size="14" />
          <span>{{ ui.text('Upload Docs') }}</span>
        </BaseButton>
        <BaseButton variant="primary" size="sm" @click="openCreateBaseDrawer">
          <Plus :size="14" />
          <span>{{ ui.text('New Base') }}</span>
        </BaseButton>
      </div>
    </div>

    <div class="app-content grid grid-cols-1 gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
      <KnowledgeBaseSidebar
        :bases="knowledgeStore.sortedKnowledgeBases"
        :active-base-id="activeBase?.id ?? null"
        @select="handleBaseSelect"
        @create="openCreateBaseDrawer"
        @edit="openEditBaseDrawer"
        @export="exportKnowledgeBase"
        @delete="openDeleteBaseConfirm"
      />

      <main class="min-h-0 flex flex-col gap-4">
        <KnowledgeBasePanel
          v-if="activeBase"
          :base="activeBase"
          :form="baseForm"
          :embedding-options="embeddingModelOptions"
          @reindex="reindexActiveBase"
          @upload="openDocumentImportDialog"
          @add-text="openAddTextDrawer"
          @edit="openEditBaseDrawer(activeBase.id)"
          @export="exportKnowledgeBase(activeBase.id)"
          @save="saveBase"
        />

        <section v-if="activeBase" class="grid min-h-0 flex-1 grid-cols-1 gap-4 2xl:grid-cols-[320px_minmax(0,1fr)]">
          <KnowledgeDocumentList
            v-model:search-query="searchQuery"
            :documents="filteredDocuments"
            :selected-id="selectedDocumentId"
            :matches="searchMatches"
            @select="selectDocument"
          />

          <KnowledgeDocumentEditor
            :document="selectedDocument"
            :form="documentForm"
            @delete="deleteSelectedDocument"
            @save="saveSelectedDocument"
          />
        </section>

        <EmptyState
          v-else
          :icon="BookOpen"
          :title="ui.text('Select or create a knowledge base')"
          :description="ui.text('Knowledge bases hold the documents used as generation reference material.')"
        />
      </main>
    </div>

    <KnowledgeBaseFormDrawer
      v-model="showBaseDrawer"
      :title="baseDialogTitle"
      :confirm-text="baseDialogConfirm"
      :form="baseForm"
      @save="saveBase"
    />

    <KnowledgeTextDrawer
      v-model="showTextDrawer"
      :form="textForm"
      @save="saveTextDocument"
    />

    <input
      ref="baseImportInputRef"
      type="file"
      accept=".json,application/json"
      class="hidden"
      @change="handleBaseImportInputChange"
    />

    <input
      ref="documentImportInputRef"
      type="file"
      accept=".txt,.md,.markdown,.html,.htm,.rtf,.doc,.docx,text/plain,text/markdown,text/html"
      multiple
      class="hidden"
      @change="handleDocumentImportInputChange"
    />

    <ConfirmDialog
      v-model="showDeleteConfirm"
      :title="deleteDialogTitle"
      :message="deleteDialogMessage"
      confirm-text="Delete"
      variant="danger"
      @confirm="confirmDelete"
      @cancel="cancelDelete"
    />
  </div>
</template>
