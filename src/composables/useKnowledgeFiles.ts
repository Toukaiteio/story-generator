import { ref } from 'vue'
import {
  useKnowledgeLibrary,
  buildKnowledgeBaseFileName,
  parseKnowledgeBaseFile,
  serializeKnowledgeBaseFile,
  convertKnowledgeDocumentToMarkdown,
} from '@/app'
import { useToast } from '@/composables/useToast'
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

function decodeBase64(base64: string) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

/**
 * Knowledge base import/export works through Electron file dialogs when they
 * are available and falls back to hidden <input type="file"> elements in the
 * browser, so both input refs must stay bound in the page template.
 */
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

    const savedPath = await window.electronAPI?.dialog?.saveFile?.({
      defaultPath: filename,
      filters: [{ name: 'Knowledge Base File', extensions: ['json'] }],
    })

    if (savedPath && window.electronAPI?.file?.write) {
      await window.electronAPI.file.write(savedPath, content)
      toast.success(`Exported "${base.name}"`)
      return
    }

    if (savedPath === null || savedPath === undefined) {
      return
    }

    downloadTextFile(filename, content)
    toast.success(`Exported "${base.name}"`)
  }

  async function handleImportBaseFileContent(content: string) {
    const raw = parseKnowledgeBaseFile(content)
    const kb = knowledgeStore.importKnowledgeBase(raw)
    toast.success(`Imported knowledge base "${kb.name}"`)
    knowledgeStore.setActiveKnowledgeBase(kb.id)
  }

  function openImportBaseDialog() {
    if (window.electronAPI?.dialog?.openFile) {
      void handleImportBaseFile()
      return
    }
    baseImportInputRef.value?.click()
  }

  async function handleImportBaseFile() {
    if (window.electronAPI?.dialog?.openFile && window.electronAPI?.file?.read) {
      const filePath = await window.electronAPI.dialog.openFile({
        filters: [{ name: 'Knowledge Base File', extensions: ['json'] }],
      })
      if (!filePath) return
      const content = await window.electronAPI.file.read(filePath)
      if (!content) throw new Error('Unable to read knowledge base file')
      await handleImportBaseFileContent(content)
      return
    }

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

  function openDocumentImportDialog() {
    if (!options.activeBase.value) {
      toast.warning('Create or select a knowledge base first')
      return
    }

    if (window.electronAPI?.dialog?.openFiles) {
      void handleDocumentImportFiles()
      return
    }

    documentImportInputRef.value?.click()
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

    if (window.electronAPI?.dialog?.openFiles && window.electronAPI?.file?.readBinary) {
      const filePaths = await window.electronAPI.dialog.openFiles({
        filters: [
          { name: 'Documents', extensions: ['txt', 'md', 'markdown', 'html', 'htm', 'rtf', 'doc', 'docx'] },
        ],
      })
      if (!filePaths?.length) return

      for (const filePath of filePaths) {
        const fileName = filePath.split(/[\\/]/).pop() || filePath
        const base64 = await window.electronAPI.file.readBinary(filePath)
        if (!base64) continue
        await importDocumentFromBytes(fileName, decodeBase64(base64))
      }
      return
    }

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
