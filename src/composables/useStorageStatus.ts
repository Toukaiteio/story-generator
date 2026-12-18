import { computed } from 'vue'
import {
  ensureStorageInitialized,
  exportWorkspaceArchive,
  importWorkspaceArchive,
  linkLocalFolder,
  reconnectLocalFolder,
  storageState,
  unlinkLocalFolder,
} from '@/lib/storageManager'
import { saveFileWithUserPicker, openFilesWithUserPicker } from '@/lib/fileAccess'
import { useStoryProject } from '@/app'
import { useToast } from '@/composables/useToast'
import { translatePhrase } from '@/i18n'

export function useStorageStatus() {
  const projectStore = useStoryProject()
  const toast = useToast()
  const tr = translatePhrase

  const modeLabel = computed(() => {
    if (storageState.mode.value === 'local-folder') {
      return storageState.folderName.value
        ? `${tr('Local folder')} · ${storageState.folderName.value}`
        : tr('Local folder')
    }
    if (storageState.mode.value === 'opfs') {
      return tr('Browser File System')
    }
    return tr('Browser Storage')
  })

  const needsReconnect = computed(() =>
    storageState.permissionState.value === 'prompt' && Boolean(storageState.folderName.value),
  )

  async function linkFolder() {
    try {
      const result = await linkLocalFolder(projectStore.projects)
      if (!result.linked) return false
      if (result.projects) {
        projectStore.applyExternalProjects(result.projects)
      }
      toast.success(tr('Local folder linked'))
      return true
    } catch (error: any) {
      toast.error(error?.message || tr('Failed to link local folder'))
      return false
    }
  }

  async function reconnectFolder() {
    try {
      const result = await reconnectLocalFolder(projectStore.projects)
      if (!result.reconnected) return false
      if (result.projects) {
        projectStore.applyExternalProjects(result.projects)
      }
      toast.success(tr('Local folder reconnected'))
      return true
    } catch (error: any) {
      toast.error(error?.message || tr('Failed to reconnect local folder'))
      return false
    }
  }

  async function unlinkFolder() {
    await unlinkLocalFolder()
    toast.info(tr('Local folder unlinked'))
  }

  async function exportBackupZip() {
    try {
      const { filename, data } = await exportWorkspaceArchive(projectStore.projects)
      const saved = await saveFileWithUserPicker(filename, data, 'application/zip', 'zip')
      if (saved) toast.success(tr('Workspace backup exported'))
    } catch (error: any) {
      toast.error(error?.message || tr('Backup export failed'))
    }
  }

  async function importBackupFile(file: File) {
    try {
      const projects = await importWorkspaceArchive(await file.arrayBuffer())
      for (const project of projects) {
        await projectStore.importProject(project)
      }
      await projectStore.loadProjects()
      toast.success(tr('Workspace backup restored'))
    } catch (error: any) {
      toast.error(error?.message || tr('Backup restore failed'))
    }
  }

  async function pickAndImportBackup(fallbackInput?: HTMLInputElement | null) {
    const files = await openFilesWithUserPicker({
      multiple: false,
      description: 'ZIP Backup',
      accept: { 'application/zip': ['.zip'] },
    })
    if (files === null) {
      fallbackInput?.click()
      return
    }
    if (!files.length) return
    await importBackupFile(files[0])
  }

  return {
    ...storageState,
    modeLabel,
    needsReconnect,
    ensureInitialized: ensureStorageInitialized,
    linkFolder,
    reconnectFolder,
    unlinkFolder,
    exportBackupZip,
    importBackupFile,
    pickAndImportBackup,
  }
}
