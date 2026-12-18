import { useToast } from '@/composables/useToast'
import { saveFileWithUserPicker } from '@/lib/fileAccess'
import {
  buildProjectFileName,
  exportProject,
  exportProjectEpub,
  serializeProjectFile,
  type ExportFormat,
} from '@/app'
import type { StoryProject } from '@/types/project'

export const EXPORT_FORMATS: Array<{ id: ExportFormat; label: string; extension: string }> = [
  { id: 'markdown', label: 'Markdown', extension: 'md' },
  { id: 'json', label: 'JSON', extension: 'json' },
  { id: 'plaintext', label: 'Plain text', extension: 'txt' },
  { id: 'epub', label: 'EPUB', extension: 'epub' },
]

export function useProjectExport() {
  const toast = useToast()

  async function exportFormat(project: StoryProject, format: ExportFormat) {
    if (format === 'epub') {
      const { data, filename } = await exportProjectEpub(project)
      const saved = await saveFileWithUserPicker(filename, data, 'application/epub+zip', 'epub')
      if (saved) toast.success(`Exported "${project.name}" as EPUB`)
      return
    }

    const { content, filename, extension } = exportProject(project, format)
    const mime = format === 'json'
      ? 'application/json'
      : format === 'markdown'
        ? 'text/markdown'
        : 'text/plain'
    const saved = await saveFileWithUserPicker(filename, content, mime, extension.replace('.', ''))
    if (saved) toast.success(`Exported "${project.name}" as ${format}`)
  }

  async function exportProjectFile(project: StoryProject) {
    const saved = await saveFileWithUserPicker(
      buildProjectFileName(project),
      serializeProjectFile(project),
      'application/json',
      'json',
    )
    if (saved) toast.success(`Exported "${project.name}"`)
  }

  return { exportFormat, exportProjectFile }
}
