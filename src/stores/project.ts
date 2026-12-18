import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import { generateId } from '@/lib/id'
import { readJsonStorage, writeJsonStorage } from '@/lib/storage'
import {
  deleteProjectFromActiveRoot,
  ensureStorageInitialized,
  loadProjectsFromActiveRoot,
  saveProjectToActiveRoot,
} from '@/lib/storageManager'
import type { StoryProject, WritingFormat } from '@/types/project'
import { createProjectExportSync } from './projectExportSync'
import { normalizeElements } from '@/services/elements'
import {
  migrateProjects,
  normalizeChapterConfig,
  normalizeChapterCount,
  normalizeCharacters,
  normalizeChapters,
  normalizeImportedProject,
  normalizeProjectDirectoryPath,
  normalizeWritingStyleSnapshot,
} from './projectMigrate'

const PROJECT_STORAGE_KEY = 'story-generator.projects.v1'
const ACTIVE_PROJECT_STORAGE_KEY = 'story-generator.active-project.v1'

export const useProjectStore = defineStore('project', () => {
  const projects = ref<StoryProject[]>(migrateProjects(readJsonStorage<any[]>(PROJECT_STORAGE_KEY, [])))
  const activeProjectId = ref<string | null>(readJsonStorage<string | null>(ACTIVE_PROJECT_STORAGE_KEY, null))
  const isLoading = ref(false)

  function getProjectById(id: string) {
    return projects.value.find(project => project.id === id) ?? null
  }

  const exportSync = createProjectExportSync({
    listProjects: () => projects.value,
    getProjectById,
  })
  const {
    bindings: exportBindings,
    buffers: exportBuffers,
    syncingProjectIds: exportSyncingProjectIds,
  } = exportSync

  const projectSaveQueues = new Map<string, Promise<StoryProject | null>>()

  const activeProject = computed(() =>
    projects.value.find(p => p.id === activeProjectId.value) ?? null
  )

  const sortedProjects = computed(() =>
    [...projects.value].sort((a, b) =>
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    )
  )

  function persistLocalCache() {
    writeJsonStorage(PROJECT_STORAGE_KEY, projects.value)
    writeJsonStorage(ACTIVE_PROJECT_STORAGE_KEY, activeProjectId.value)
  }

  function reconcileActiveProject() {
    if (activeProjectId.value && !projects.value.some(project => project.id === activeProjectId.value)) {
      activeProjectId.value = null
    }
  }

  function cloneProjectSnapshot(project: StoryProject): StoryProject {
    try {
      return typeof structuredClone === 'function'
        ? structuredClone(project)
        : JSON.parse(JSON.stringify(project)) as StoryProject
    } catch {
      return JSON.parse(JSON.stringify(project)) as StoryProject
    }
  }

  async function createProject(data: {
    name: string
    theme: string
    genre: string
    targetReader: string
    language: string
    style: string
    styleId: string
    writingStyleSnapshot?: StoryProject['writingStyleSnapshot']
    writingFormat: WritingFormat
    chapterCount: number
    constraints: { required: string[]; forbidden: string[] }
    customRequirements: string
    directoryPath: string
  }): Promise<StoryProject> {
    const now = new Date().toISOString()
    const project: StoryProject = {
      id: generateId(),
      ...data,
      chapterCount: normalizeChapterCount(data.chapterCount),
      chapterConfig: normalizeChapterConfig(null, data.chapterCount),
      chapters: [],
      characters: [],
      relationshipEvents: [],
      knowledgeBaseIds: [],
      writingStyleSnapshot: normalizeWritingStyleSnapshot(data.writingStyleSnapshot, data.styleId, data.style),
      status: 'draft',
      generationStage: 'idle',
      outline: '',
      summary: '',
      createdAt: now,
      updatedAt: now,
    }
    projects.value.push(project)
    const saved = await saveToDisk(project, data.directoryPath)
    if (!saved) {
      projects.value = projects.value.filter(item => item.id !== project.id)
      persistLocalCache()
      throw new Error('Failed to persist project')
    }
    return project
  }

  async function importProject(data: any) {
    const sourceId = typeof data?.id === 'string' ? data.id.trim() : ''
    const sourceDirectory = normalizeProjectDirectoryPath(data?.directoryPath)
    const existingIndex = projects.value.findIndex(project =>
      (sourceId && project.id === sourceId)
      || (sourceDirectory && normalizeProjectDirectoryPath(project.directoryPath) === sourceDirectory)
    )

    if (existingIndex >= 0) {
      return projects.value[existingIndex]
    }

    const project = normalizeImportedProject(data)
    projects.value.push(project)
    const saved = await saveToDisk(project)
    if (!saved) {
      projects.value = projects.value.filter(item => item.id !== project.id)
      persistLocalCache()
      throw new Error('Failed to persist imported project')
    }
    return project
  }

  async function updateProject(id: string, updates: Partial<StoryProject>) {
    const index = projects.value.findIndex(p => p.id === id)
    if (index === -1) return null
    const previousProject = cloneProjectSnapshot(projects.value[index])
    const normalizedUpdates = {
      ...updates,
      ...(Array.isArray(updates.chapters) ? { chapters: normalizeChapters(updates.chapters) } : {}),
      ...(Array.isArray(updates.characters) ? { characters: normalizeCharacters(updates.characters) } : {}),
      ...(Array.isArray(updates.elements) ? { elements: normalizeElements(updates.elements) } : {}),
    }
    projects.value[index] = {
      ...projects.value[index],
      ...normalizedUpdates,
      updatedAt: new Date().toISOString(),
    }
    const saved = await saveToDisk(projects.value[index])
    if (!saved) {
      projects.value[index] = previousProject
      persistLocalCache()
      return null
    }
    return projects.value[index]
  }

  async function deleteProject(id: string, options: { deleteFiles?: boolean } = {}) {
    const index = projects.value.findIndex(p => p.id === id)
    if (index === -1) return false
    const project = projects.value[index]
    const previousProjects = [...projects.value]
    const previousActiveProjectId = activeProjectId.value
    const previousBinding = exportBindings.value[id]
    const previousBuffer = exportBuffers.value[id]
    exportSync.clearSyncTimer(id)
    delete exportBindings.value[id]
    delete exportBuffers.value[id]
    projects.value.splice(index, 1)
    if (activeProjectId.value === id) activeProjectId.value = null
    let deleted = true
    try {
      if (options.deleteFiles !== false) {
        deleted = await deleteProjectFromActiveRoot(id)
      }
    } catch (error) {
      console.error('Failed to delete project:', error)
      deleted = false
    }
    if (!deleted) {
      projects.value = previousProjects
      activeProjectId.value = previousActiveProjectId
      if (previousBinding) exportBindings.value[id] = previousBinding
      if (previousBuffer) exportBuffers.value[id] = previousBuffer
      exportSync.persistBindings()
      exportSync.persistBuffers()
      persistLocalCache()
      return false
    }
    exportSync.persistBindings()
    exportSync.persistBuffers()
    persistLocalCache()
    return true
  }

  function applyExternalProjects(incoming: StoryProject[]) {
    projects.value = migrateProjects(incoming)
    reconcileActiveProject()
    exportSync.cleanupDangling()
    exportSync.flushPending()
    persistLocalCache()
  }

  function setActiveProject(id: string | null) {
    if (!id) {
      activeProjectId.value = null
      return
    }

    activeProjectId.value = projects.value.some(project => project.id === id) ? id : null
  }

  async function loadProjects() {
    isLoading.value = true
    try {
      await ensureStorageInitialized()
      const diskProjects = await loadProjectsFromActiveRoot()
      const cached = migrateProjects(readJsonStorage<any[]>(PROJECT_STORAGE_KEY, []))

      if (Array.isArray(diskProjects) && diskProjects.length > 0) {
        const byId = new Map<string, StoryProject>()
        for (const item of migrateProjects(diskProjects)) {
          byId.set(item.id, item)
        }
        for (const item of cached) {
          const existing = byId.get(item.id)
          if (!existing || Date.parse(item.updatedAt || '0') > Date.parse(existing.updatedAt || '0')) {
            byId.set(item.id, item)
          }
        }
        projects.value = migrateProjects([...byId.values()])
      } else {
        projects.value = cached
        // Backfill active file system directory if projects existed only in cache.
        for (const item of cached) {
          void saveProjectToActiveRoot(item)
        }
      }

      reconcileActiveProject()
      exportSync.cleanupDangling()
      exportSync.flushPending()
      persistLocalCache()
    } catch (e) {
      console.error('Failed to load projects:', e)
      projects.value = migrateProjects(readJsonStorage<any[]>(PROJECT_STORAGE_KEY, []))
      reconcileActiveProject()
      exportSync.cleanupDangling()
      exportSync.flushPending()
      persistLocalCache()
    } finally {
      isLoading.value = false
    }
  }

  async function saveToDisk(project: StoryProject, directoryPath?: string) {
    const snapshot = cloneProjectSnapshot(project)
    if (typeof directoryPath === 'string' && directoryPath.trim()) {
      snapshot.directoryPath = directoryPath.trim()
    }

    const previousSave = projectSaveQueues.get(snapshot.id) ?? Promise.resolve(null)
    const queuedSave = previousSave
      .catch(() => null)
      .then(async () => {
        try {
          const ok = await saveProjectToActiveRoot(snapshot)
          if (!ok) return null
          const currentProject = getProjectById(snapshot.id) ?? project
          exportSync.scheduleForProject(currentProject)
          persistLocalCache()
          return currentProject
        } catch (e) {
          console.error('Failed to save project:', e)
          return null
        }
      })
      .finally(() => {
        if (projectSaveQueues.get(snapshot.id) === queuedSave) {
          projectSaveQueues.delete(snapshot.id)
        }
      })

    projectSaveQueues.set(snapshot.id, queuedSave)
    return queuedSave
  }

  watch(projects, persistLocalCache, { deep: true })
  watch(activeProjectId, persistLocalCache)

  return {
    projects,
    activeProjectId,
    isLoading,
    exportSyncingProjectIds,
    activeProject,
    sortedProjects,
    createProject,
    importProject,
    updateProject,
    deleteProject,
    applyExternalProjects,
    setActiveProject,
    loadProjects,
    getProjectById,
    getProjectExportBinding: exportSync.getBinding,
    bindProjectExportDirectory: exportSync.bind,
    unbindProjectExportDirectory: exportSync.unbind,
    syncProjectExportNow: exportSync.syncNow,
  }
})
