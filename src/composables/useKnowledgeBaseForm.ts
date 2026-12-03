import { computed, reactive, ref } from 'vue'
import { useKnowledgeLibrary, useModelCatalog, decodeProviderModelRef, encodeProviderModelRef } from '@/app'
import { useToast } from '@/composables/useToast'
import type { ComputedRef } from 'vue'
import type { KnowledgeBase, KnowledgeBaseMode } from '@/types/knowledge'

export interface KnowledgeBaseFormState {
  name: string
  description: string
  mode: KnowledgeBaseMode
  embeddingRef: string
}

export function useKnowledgeBaseForm(activeBase: ComputedRef<KnowledgeBase | null>) {
  const knowledgeStore = useKnowledgeLibrary()
  const providerStore = useModelCatalog()
  const toast = useToast()

  const showBaseDrawer = ref(false)
  const editingBaseId = ref<string | null>(null)

  const baseForm = reactive({
    name: '',
    description: '',
    mode: 'keyword' as KnowledgeBaseMode,
    embeddingRef: '',
  })

  const defaultEmbeddingModelRef = computed(() => providerStore.getEmbeddingModelBinding())

  const embeddingModelOptions = computed(() =>
    providerStore.modelOptions
      .filter(option => option.supportsEmbeddings)
      .map(option => ({
        label: option.label,
        value: option.value,
      }))
  )

  const baseDialogTitle = computed(() => editingBaseId.value ? 'Edit Knowledge Base' : 'New Knowledge Base')
  const baseDialogConfirm = computed(() => editingBaseId.value ? 'Save' : 'Create')

  function syncBaseForm(base = activeBase.value) {
    baseForm.name = base?.name ?? ''
    baseForm.description = base?.description ?? ''
    baseForm.mode = base?.mode ?? 'keyword'
    baseForm.embeddingRef = base?.embedding.providerModelRef
      ? encodeProviderModelRef(base.embedding.providerModelRef)
      : (base?.mode === 'vector' || base?.mode === 'hybrid') && defaultEmbeddingModelRef.value
        ? encodeProviderModelRef(defaultEmbeddingModelRef.value)
      : ''
  }

  function openCreateBaseDrawer() {
    editingBaseId.value = null
    syncBaseForm(null)
    showBaseDrawer.value = true
  }

  function openEditBaseDrawer(baseId: string) {
    const base = knowledgeStore.getKnowledgeBaseById(baseId)
    if (!base) return
    editingBaseId.value = base.id
    syncBaseForm(base)
    showBaseDrawer.value = true
  }

  function saveBase() {
    const name = baseForm.name.trim()
    if (!name) {
      toast.error('Knowledge base name is required')
      return
    }

    let embeddingRef = baseForm.embeddingRef ? decodeProviderModelRef(baseForm.embeddingRef) : null
    if ((baseForm.mode === 'vector' || baseForm.mode === 'hybrid') && !embeddingRef) {
      embeddingRef = defaultEmbeddingModelRef.value
    }
    if ((baseForm.mode === 'vector' || baseForm.mode === 'hybrid') && !embeddingRef) {
      toast.error('Vector mode requires an embedding model')
      return
    }

    let dimensions: number | null = null
    if (embeddingRef) {
      const match = providerStore.getModelByRef(embeddingRef)
      dimensions = match?.model.embeddingDimensions ?? null
    }

    if (editingBaseId.value) {
      const updated = knowledgeStore.updateKnowledgeBase(editingBaseId.value, {
        name,
        description: baseForm.description.trim(),
        mode: baseForm.mode,
        embedding: { providerModelRef: embeddingRef, dimensions },
      })
      if (updated) {
        toast.success(`Knowledge base "${updated.name}" updated`)
        knowledgeStore.setActiveKnowledgeBase(updated.id)
        if (updated.mode !== 'keyword' && updated.embedding.providerModelRef) {
          void knowledgeStore.reindexKnowledgeBase(updated.id)
        }
      }
    } else {
      const created = knowledgeStore.createKnowledgeBase(name, baseForm.description.trim())
      knowledgeStore.updateKnowledgeBase(created.id, {
        mode: baseForm.mode,
        embedding: { providerModelRef: embeddingRef, dimensions },
      })
      toast.success(`Knowledge base "${created.name}" created`)
      knowledgeStore.setActiveKnowledgeBase(created.id)
      if (baseForm.mode !== 'keyword' && embeddingRef) {
        void knowledgeStore.reindexKnowledgeBase(created.id)
      }
    }

    showBaseDrawer.value = false
    editingBaseId.value = null
  }

  return {
    showBaseDrawer,
    editingBaseId,
    baseForm,
    embeddingModelOptions,
    baseDialogTitle,
    baseDialogConfirm,
    syncBaseForm,
    openCreateBaseDrawer,
    openEditBaseDrawer,
    saveBase,
  }
}
