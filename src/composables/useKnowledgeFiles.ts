import { ref } from 'vue'
import {
  useKnowledgeLibrary,
  buildKnowledgeBaseFileName,
  parseKnowledgeBaseFile,
  serializeKnowledgeBaseFile,
  convertKnowledgeDocumentToMarkdown,
} from '@/app'
import { useToast } from '@/composables/useToast'
import { openFilesWithUserPicker, saveFileWithUserPicker } from '@/lib/fileAccess'
import type { ComputedRef } from 'vue'
import type { KnowledgeBase } from '@/types/knowledge'

interface KnowledgeFilesOptions {
  activeBase: ComputedRef<KnowledgeBase | null>
  selectDocument: (id: string) => void
  refreshSearchResults: () => void
}

function stripExtension(fileName: string) {
  return fileName.replace(/\.[^.]+$/, '')
}

function getFileExtension(fileName: string) {
  const parts = fileName.split('.')
  return (parts.length > 1 ? parts.pop() : '')?.toLowerCase() || ''
}

export function useKnowledgeFiles(options: KnowledgeFilesOptions) {
  const knowledgeStore = useKnowledgeLibrary()
  const toast = useToast()

  const baseImportInputRef = ref<HTMLInputElement | null>(null)
  const documentImportInputRef = ref<HTMLInputElement | null>(null)

  async function exportKnowledgeBase(baseId: string) {
    const base = knowledgeStore.getKnowledgeBaseById(baseId)
    if (!base) return

    const filename = buildKnowledgeBaseFileName(base)
    const content = serializeKnowledgeBaseFile(base)
    const saved = await saveFileWithUserPicker(filename, content, 'application/json', 'json')
    if (saved) toast.success(`Exported "${base.name}"`)
  }

  async function handleImportBaseFileContent(content: string) {
    const raw = parseKnowledgeBaseFile(content)
    const kb = knowledgeStore.importKnowledgeBase(raw)
    toast.success(`Imported knowledge base "${kb.name}"`)
    knowledgeStore.setActiveKnowledgeBase(kb.id)
  }

  async function openImportBaseDialog() {
    const picked = await openFilesWithUserPicker({
      multiple: false,
      description: 'Knowledge Base File',
      accept: { 'application/json': ['.json'] },
    })
    if (picked === null) {
      baseImportInputRef.value?.click()
      return
    }
    const file = picked[0]
    if (!file) return
    await handleImportBaseFileContent(await file.text())
  }

  async function handleImportBaseFile() {
    const input = baseImportInputRef.value
    const file = input?.files?.[0]
    if (!file) return
    const content = await file.text()
    if (input) input.value = ''
    await handleImportBaseFileContent(content)
  }

  function handleBaseImportInputChange() {
    void handleImportBaseFile()
  }

  async function openDocumentImportDialog() {
    if (!options.activeBase.value) {
      toast.warning('Create or select a knowledge base first')
      return
    }

    const picked = await openFilesWithUserPicker({
      multiple: true,
      description: 'Documents',
      accept: {
        'text/*': ['.txt', '.md', '.markdown', '.html', '.htm', '.rtf'],
        'application/msword': ['.doc'],
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      },
    })
    if (picked === null) {
      documentImportInputRef.value?.click()
      return
    }
    for (const file of picked) {
      await importDocumentFromBytes(file.name, await file.arrayBuffer())
    }
  }

  async function importDocumentFromBytes(fileName: string, bytes: Uint8Array | ArrayBuffer) {
    if (!options.activeBase.value) return

    const extension = getFileExtension(fileName)
    const result = await convertKnowledgeDocumentToMarkdown({
      fileName,
      extension,
      bytes,
    })

    const markdown = result.markdown.trim()
    if (!markdown) {
      throw new Error(`"${fileName}" produced no usable content`)
    }

    const docName = stripExtension(fileName) || 'Imported Document'
    const doc = knowledgeStore.addDocument(options.activeBase.value.id, docName, markdown, 'upload', {
      fileType: extension,
      sourceName: fileName,
    })

    if (!doc) {
      throw new Error(`Failed to import "${fileName}"`)
    }

    options.selectDocument(doc.id)
    if (result.warnings.length) {
      toast.warning(result.warnings.join('; '))
    }
    options.refreshSearchResults()
  }

  async function handleDocumentImportFiles() {
    if (!options.activeBase.value) return

    const input = documentImportInputRef.value
    const files = Array.from(input?.files ?? [])
    if (!files.length) return

    for (const file of files) {
      await importDocumentFromBytes(file.name, await file.arrayBuffer())
    }

    if (input) input.value = ''
  }

  function handleDocumentImportInputChange() {
    void handleDocumentImportFiles()
  }

  return {
    baseImportInputRef,
    documentImportInputRef,
    exportKnowledgeBase,
    openImportBaseDialog,
    openDocumentImportDialog,
    handleBaseImportInputChange,
    handleDocumentImportInputChange,
  }
}
