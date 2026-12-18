import { ref } from 'vue'
import {
  clearExportHandle,
  getStoredExportHandle,
  queryDirectoryPermission,
  requestDirectoryPermission,
  saveExportHandle,
  writeDirectoryText,
} from '@/lib/fileAccess'
import {
  PROJECT_EXPORT_SYNC_DELAY_MS,
  buildBoundProjectFileName,
  buildBoundProjectFilePath,
  readProjectExportBindings,
  readProjectExportBuffers,
  serializeProjectExport,
  writeProjectExportBindings,
  writeProjectExportBuffers,
  type ProjectExportBinding,
  type ProjectExportBuffer,
} from '@/services/projectExportSync'
import type { StoryProject } from '@/types/project'

/**
 * State machine that mirrors a project into its bound export directory:
 * each save buffers the serialized project, a debounced timer flushes the
 * buffer to disk once the project's updatedAt stops moving.
 */
export function createProjectExportSync(options: {
  listProjects: () => StoryProject[]
  getProjectById: (id: string) => StoryProject | null
}) {
  const bindings = ref<Record<string, ProjectExportBinding>>(readProjectExportBindings())
  const buffers = ref<Record<string, ProjectExportBuffer>>(readProjectExportBuffers())
  const syncingProjectIds = ref<string[]>([])
  const syncTimers = new Map<string, ReturnType<typeof setTimeout>>()

  function persistBindings() {
    writeProjectExportBindings(bindings.value)
  }

  function persistBuffers() {
    writeProjectExportBuffers(buffers.value)
  }

  function clearSyncTimer(projectId: string) {
    const timer = syncTimers.get(projectId)
    if (timer) {
      clearTimeout(timer)
      syncTimers.delete(projectId)
    }
  }

  function setBuffer(project: StoryProject) {
    buffers.value[project.id] = {
      serialized: serializeProjectExport(project),
      projectUpdatedAt: project.updatedAt,
      bufferedAt: new Date().toISOString(),
    }
    persistBuffers()
  }

  function getBinding(projectId: string) {
    const binding = bindings.value[projectId]
    if (!binding) return null
    return {
      ...binding,
      filePath: buildBoundProjectFilePath(binding),
    }
  }

  function buildBinding(project: StoryProject, directoryPath: string): ProjectExportBinding {
    return {
      directoryPath: directoryPath.trim(),
      fileName: buildBoundProjectFileName(project),
      linkedAt: new Date().toISOString(),
      lastSyncedAt: null,
      lastSyncedProjectUpdatedAt: null,
      lastError: null,
    }
  }

  function shouldSync(projectId: string) {
    const binding = bindings.value[projectId]
    const buffer = buffers.value[projectId]
    if (!binding || !buffer) return false
    return binding.lastSyncedProjectUpdatedAt !== buffer.projectUpdatedAt
  }

  async function flushBuffer(projectId: string, requestPermissionOnPrompt = false) {
    const project = options.getProjectById(projectId)
    const binding = bindings.value[projectId]
    const buffer = buffers.value[projectId]

    if (!project || !binding || !buffer) return false
    if (!shouldSync(projectId)) return false

    const handle = await getStoredExportHandle(projectId)
    if (!handle) {
      binding.lastError = 'Export directory handle is missing; please rebind'
      persistBindings()
      return false
    }

    let permission = await queryDirectoryPermission(handle)
    if (permission === 'prompt' && requestPermissionOnPrompt) {
      permission = await requestDirectoryPermission(handle)
    }
    if (permission !== 'granted') {
      binding.lastError = permission === 'prompt'
        ? 'Directory permission required; click Sync export now to grant'
        : 'Directory write permission denied'
      persistBindings()
      return false
    }

    try {
      const ok = await writeDirectoryText(handle, binding.fileName, buffer.serialized)
      if (!ok) throw new Error('Failed to write export file')
      binding.lastSyncedAt = new Date().toISOString()
      binding.lastSyncedProjectUpdatedAt = buffer.projectUpdatedAt
      binding.lastError = null
      delete buffers.value[projectId]
      persistBindings()
      persistBuffers()
      return true
    } catch (error: any) {
      binding.lastError = error?.message || 'Failed to sync project export'
      persistBindings()
      return false
    }
  }

  function scheduleSync(projectId: string, immediate = false) {
    if (!bindings.value[projectId] || !shouldSync(projectId)) return

    clearSyncTimer(projectId)

    const run = () => {
      syncingProjectIds.value = Array.from(new Set([...syncingProjectIds.value, projectId]))
      void flushBuffer(projectId).finally(() => {
        syncingProjectIds.value = syncingProjectIds.value.filter(id => id !== projectId)
      })
    }

    if (immediate) {
      run()
      return
    }

    const timer = setTimeout(run, PROJECT_EXPORT_SYNC_DELAY_MS)
    syncTimers.set(projectId, timer)
  }

  function scheduleForProject(project: StoryProject, immediate = false) {
    if (!bindings.value[project.id]) return
    setBuffer(project)
    scheduleSync(project.id, immediate)
  }

  function flushPending() {
    for (const project of options.listProjects()) {
      if (!bindings.value[project.id]) continue
      const buffer = buffers.value[project.id]
      if (!buffer) continue
      scheduleSync(project.id, true)
    }
  }

  function cleanupDangling() {
    const knownIds = new Set(options.listProjects().map(project => project.id))
    let changed = false

    for (const projectId of Object.keys(bindings.value)) {
      if (knownIds.has(projectId)) continue
      delete bindings.value[projectId]
      changed = true
    }

    for (const projectId of Object.keys(buffers.value)) {
      if (knownIds.has(projectId)) continue
      delete buffers.value[projectId]
      changed = true
    }

    if (changed) {
      persistBindings()
      persistBuffers()
    }
  }

  async function bind(projectId: string, directoryTarget: FileSystemDirectoryHandle | string) {
    const project = options.getProjectById(projectId)
    if (!project) throw new Error('Project not found')

    const directoryName = typeof directoryTarget === 'string'
      ? directoryTarget.trim()
      : directoryTarget.name
    if (!directoryName) throw new Error('Export directory is required')

    if (typeof directoryTarget !== 'string') {
      const permission = await requestDirectoryPermission(directoryTarget)
      if (permission !== 'granted') {
        throw new Error('Directory write permission was not granted')
      }
      await saveExportHandle(projectId, directoryTarget)
    }

    bindings.value[projectId] = buildBinding(project, directoryName)
    setBuffer(project)
    persistBindings()
    return getBinding(projectId)
  }

  function unbind(projectId: string) {
    clearSyncTimer(projectId)
    delete bindings.value[projectId]
    delete buffers.value[projectId]
    void clearExportHandle(projectId)
    persistBindings()
    persistBuffers()
  }

  async function syncNow(projectId: string) {
    const project = options.getProjectById(projectId)
    if (!project) throw new Error('Project not found')
    if (!bindings.value[projectId]) throw new Error('Export directory is not linked')

    clearSyncTimer(projectId)
    setBuffer(project)
    syncingProjectIds.value = Array.from(new Set([...syncingProjectIds.value, projectId]))

    try {
      const synced = await flushBuffer(projectId, true)
      if (!synced) {
        const binding = bindings.value[projectId]
        if (binding?.lastError) {
          throw new Error(binding.lastError)
        }
        throw new Error('Failed to sync project export')
      }
      return getBinding(projectId)
    } finally {
      syncingProjectIds.value = syncingProjectIds.value.filter(id => id !== projectId)
    }
  }

  return {
    bindings,
    buffers,
    syncingProjectIds,
    persistBindings,
    persistBuffers,
    clearSyncTimer,
    setBuffer,
    getBinding,
    shouldSync,
    scheduleForProject,
    flushPending,
    cleanupDangling,
    bind,
    unbind,
    syncNow,
  }
}
