import JSZip from 'jszip'
import { computed, ref } from 'vue'
import {
  clearWorkspaceHandle,
  deleteProjectFromRoot,
  deleteVibeChatFromRoot,
  getOpfsRootDirectory,
  getStoredWorkspaceHandle,
  getSubdirectory,
  hasDirectoryPickerSupport,
  hasOpfsSupport,
  listDirectoryEntries,
  pickWorkspaceDirectory,
  queryDirectoryPermission,
  readDirectoryJson,
  readVibeChatFromRoot,
  requestDirectoryPermission,
  saveProjectToRoot,
  saveWorkspaceHandle,
  scanProjectsFromRoot,
  writeDirectoryJson,
  writeVibeChatToRoot,
  type DirectoryPermissionState,
} from './fileAccess'
import { idbGetAllKvEntries } from './idb'
import {
  hydrateStorageFromIdb,
  readJsonStorage,
  registerStorageChangeListener,
  removeJsonStorage,
  writeJsonStorage,
} from './storage'
import type { StoryProject } from '@/types/project'

export type StorageBackendMode = 'local-folder' | 'opfs' | 'indexeddb'

const CONFIG_KEYS = [
  'story-generator.ui.v1',
  'story-generator.providers.v2',
  'story-generator.agent-model-bindings.v2',
  'story-generator.embedding-model-binding.v1',
  'story-generator.model-context-overrides.v1',
  'story-generator.tool-workflow-settings.v1',
  'story-generator.writingStyles.v1',
  'story-generator.knowledge.v1',
  'story-generator.knowledge.active.v1',
  'story-generator.active-project.v1',
] as const

const CONFIG_KEY_SET = new Set<string>(CONFIG_KEYS)

const mode = ref<StorageBackendMode>(hasOpfsSupport() ? 'opfs' : 'indexeddb')
const folderName = ref<string | null>(null)
const permissionState = ref<DirectoryPermissionState>('none')
const lastSyncedAt = ref<string | null>(null)
const syncError = ref<string | null>(null)
const syncing = ref(false)
const initialized = ref(false)
const canPickDirectory = computed(() => hasDirectoryPickerSupport())

let storedHandle: FileSystemDirectoryHandle | null = null
let opfsHandle: FileSystemDirectoryHandle | null = null
let initPromise: Promise<void> | null = null
const configTimers = new Map<string, ReturnType<typeof setTimeout>>()

function configFileName(key: string): string {
  return `${key.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`
}

function updateStatusMode(handle: FileSystemDirectoryHandle | null, perm: DirectoryPermissionState) {
  if (handle && perm === 'granted') {
    mode.value = 'local-folder'
    folderName.value = handle.name
    permissionState.value = 'granted'
    return
  }

  folderName.value = handle?.name ?? null
  permissionState.value = handle ? perm : 'none'
  mode.value = hasOpfsSupport() ? 'opfs' : 'indexeddb'
}

export async function getActiveRootDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (storedHandle && permissionState.value === 'granted') {
    return storedHandle
  }
  if (!opfsHandle && hasOpfsSupport()) {
    opfsHandle = await getOpfsRootDirectory()
  }
  return opfsHandle
}

async function flushConfigKeyToRoot(key: string, value: unknown) {
  const root = await getActiveRootDirectory()
  if (!root) return
  const configDir = await getSubdirectory(root, ['config'], true)
  if (!configDir) return
  if (value === undefined) {
    try {
      await configDir.removeEntry(configFileName(key))
    } catch {
      // Ignore missing entry.
    }
  } else {
    await writeDirectoryJson(configDir, configFileName(key), value)
  }
  lastSyncedAt.value = new Date().toISOString()
}

function scheduleConfigWrite(op: 'set' | 'remove', key: string, value?: unknown) {
  if (!CONFIG_KEY_SET.has(key)) return
  const existing = configTimers.get(key)
  if (existing) clearTimeout(existing)
  configTimers.set(
    key,
    setTimeout(() => {
      configTimers.delete(key)
      void flushConfigKeyToRoot(key, op === 'remove' ? undefined : value)
    }, 350),
  )
}

async function hydrateConfigFromDirectory(root: FileSystemDirectoryHandle): Promise<void> {
  const configDir = await getSubdirectory(root, ['config'], false)
  if (!configDir) return

  for (const key of CONFIG_KEYS) {
    const existing = readJsonStorage<unknown>(key, undefined)
    const isEmptyArray = Array.isArray(existing) && existing.length === 0
    if (existing !== undefined && existing !== null && !isEmptyArray) continue
    const diskValue = await readDirectoryJson<unknown>(configDir, configFileName(key))
    if (diskValue !== null && diskValue !== undefined) {
      writeJsonStorage(key, diskValue)
    }
  }
}

async function syncAllConfigToDirectory(root: FileSystemDirectoryHandle): Promise<void> {
  const configDir = await getSubdirectory(root, ['config'], true)
  if (!configDir) return
  for (const key of CONFIG_KEYS) {
    const val = readJsonStorage<unknown>(key, undefined)
    if (val !== undefined) {
      await writeDirectoryJson(configDir, configFileName(key), val)
    }
  }
}

export async function ensureStorageInitialized(): Promise<void> {
  if (initPromise) return initPromise

  initPromise = (async () => {
    registerStorageChangeListener((op, key, value) => {
      scheduleConfigWrite(op, key, value)
    })

    await hydrateStorageFromIdb()

    storedHandle = await getStoredWorkspaceHandle()
    if (storedHandle) {
      const perm = await queryDirectoryPermission(storedHandle)
      updateStatusMode(storedHandle, perm)
    } else {
      updateStatusMode(null, 'none')
    }

    const activeRoot = await getActiveRootDirectory()
    if (activeRoot) {
      await hydrateConfigFromDirectory(activeRoot)
    }
    initialized.value = true
  })()

  return initPromise
}

export async function loadProjectsFromActiveRoot(): Promise<StoryProject[] | null> {
  await ensureStorageInitialized()
  const root = await getActiveRootDirectory()
  if (!root) return null
  return scanProjectsFromRoot(root)
}

export async function saveProjectToActiveRoot(project: StoryProject): Promise<boolean> {
  await ensureStorageInitialized()
  const root = await getActiveRootDirectory()
  if (!root) return true
  const ok = await saveProjectToRoot(root, project)
  if (ok) {
    lastSyncedAt.value = new Date().toISOString()
    syncError.value = null
  } else {
    syncError.value = 'Failed to write project files to directory'
  }
  return ok
}

export async function deleteProjectFromActiveRoot(projectId: string): Promise<boolean> {
  await ensureStorageInitialized()
  const root = await getActiveRootDirectory()
  if (!root) return true
  return deleteProjectFromRoot(root, projectId)
}

export async function readVibeChatFromActiveRoot<T>(projectId: string, key: string): Promise<T | null> {
  await ensureStorageInitialized()
  const root = await getActiveRootDirectory()
  if (!root) return null
  return readVibeChatFromRoot<T>(root, projectId, key)
}

export async function writeVibeChatToActiveRoot(projectId: string, key: string, payload: unknown): Promise<boolean> {
  await ensureStorageInitialized()
  const root = await getActiveRootDirectory()
  if (!root) return false
  return writeVibeChatToRoot(root, projectId, key, payload)
}

export async function deleteVibeChatFromActiveRoot(projectId: string, key: string): Promise<boolean> {
  await ensureStorageInitialized()
  const root = await getActiveRootDirectory()
  if (!root) return false
  return deleteVibeChatFromRoot(root, projectId, key)
}

async function syncHandleWithCurrentProjects(
  handle: FileSystemDirectoryHandle,
  currentProjects: StoryProject[],
): Promise<StoryProject[]> {
  syncing.value = true
  syncError.value = null
  try {
    await hydrateConfigFromDirectory(handle)
    const diskProjects = await scanProjectsFromRoot(handle)
    const byId = new Map<string, StoryProject>()
    for (const p of diskProjects) {
      byId.set(p.id, p)
    }
    for (const p of currentProjects) {
      const disk = byId.get(p.id)
      if (!disk || Date.parse(p.updatedAt || '0') >= Date.parse(disk.updatedAt || '0')) {
        byId.set(p.id, p)
      }
    }
    const merged = [...byId.values()]
    for (const p of merged) {
      await saveProjectToRoot(handle, p)
    }
    await syncAllConfigToDirectory(handle)
    lastSyncedAt.value = new Date().toISOString()
    return merged
  } catch (error: any) {
    syncError.value = error?.message || 'Failed to sync directory'
    throw error
  } finally {
    syncing.value = false
  }
}

export async function linkLocalFolder(currentProjects: StoryProject[]): Promise<{
  linked: boolean
  projects?: StoryProject[]
}> {
  const handle = await pickWorkspaceDirectory()
  if (!handle) return { linked: false }

  const perm = await requestDirectoryPermission(handle)
  if (perm !== 'granted') {
    throw new Error('Directory write permission was not granted')
  }

  storedHandle = handle
  await saveWorkspaceHandle(handle)
  updateStatusMode(handle, 'granted')
  const projects = await syncHandleWithCurrentProjects(handle, currentProjects)
  return { linked: true, projects }
}

export async function reconnectLocalFolder(currentProjects: StoryProject[]): Promise<{
  reconnected: boolean
  projects?: StoryProject[]
}> {
  if (!storedHandle) {
    storedHandle = await getStoredWorkspaceHandle()
  }
  if (!storedHandle) return { reconnected: false }

  const perm = await requestDirectoryPermission(storedHandle)
  updateStatusMode(storedHandle, perm)
  if (perm !== 'granted') return { reconnected: false }

  const projects = await syncHandleWithCurrentProjects(storedHandle, currentProjects)
  return { reconnected: true, projects }
}

export async function unlinkLocalFolder(): Promise<void> {
  storedHandle = null
  await clearWorkspaceHandle()
  updateStatusMode(null, 'none')
}

export async function exportWorkspaceArchive(projects: StoryProject[]): Promise<{ filename: string; data: Uint8Array }> {
  const zip = new JSZip()

  for (const key of CONFIG_KEYS) {
    const value = readJsonStorage<unknown>(key, undefined)
    if (value !== undefined) {
      zip.file(`config/${configFileName(key)}`, JSON.stringify(value, null, 2))
    }
  }

  for (const project of projects) {
    const pid = project.id.replace(/[^a-zA-Z0-9._-]/g, '_')
    const { chapters = [], characters = [], ...metadata } = project
    zip.file(`projects/${pid}/project.json`, JSON.stringify(metadata, null, 2))
    zip.file(
      `projects/${pid}/chapters/index.json`,
      JSON.stringify(chapters.map(c => ({ id: c.id, index: c.index, title: c.title, status: c.status })), null, 2),
    )
    for (const chapter of chapters) {
      zip.file(`projects/${pid}/chapters/${chapter.id}.json`, JSON.stringify(chapter, null, 2))
    }
    zip.file(
      `projects/${pid}/characters/index.json`,
      JSON.stringify(characters.map(c => ({ id: c.id, name: c.name, role: c.role })), null, 2),
    )
    for (const character of characters) {
      zip.file(`projects/${pid}/characters/${character.id}.json`, JSON.stringify(character, null, 2))
    }
  }

  // Include vibe chat conversations stored in active directory or IndexedDB.
  const root = await getActiveRootDirectory()
  if (root) {
    const projectsDir = await getSubdirectory(root, ['projects'], false)
    if (projectsDir) {
      const projectDirs = await listDirectoryEntries(projectsDir)
      for (const pEntry of projectDirs) {
        if (pEntry.kind !== 'directory') continue
        const chatDir = await getSubdirectory(pEntry.handle as FileSystemDirectoryHandle, ['vibe-chat'], false)
        if (!chatDir) continue
        const chatFiles = await listDirectoryEntries(chatDir)
        for (const fileEntry of chatFiles) {
          if (fileEntry.kind !== 'file' || !fileEntry.name.endsWith('.json')) continue
          const file = await (fileEntry.handle as FileSystemFileHandle).getFile()
          zip.file(`projects/${pEntry.name}/vibe-chat/${fileEntry.name}`, await file.text())
        }
      }
    }
  }

  const kvEntries = await idbGetAllKvEntries()
  for (const [key, val] of kvEntries) {
    if (key.startsWith('story-generator.vibe-chat.v1.')) {
      zip.file(`kv/${key}.json`, JSON.stringify(val, null, 2))
    }
  }

  const date = new Date().toISOString().slice(0, 10)
  const data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  return {
    filename: `story-generator-backup-${date}.zip`,
    data,
  }
}

export async function importWorkspaceArchive(buffer: ArrayBuffer): Promise<StoryProject[]> {
  const zip = await JSZip.loadAsync(buffer)
  const root = await getActiveRootDirectory()

  for (const key of CONFIG_KEYS) {
    const file = zip.file(`config/${configFileName(key)}`)
    if (!file) continue
    try {
      const parsed = JSON.parse(await file.async('string'))
      writeJsonStorage(key, parsed)
    } catch {
      // Skip invalid config files.
    }
  }

  const projectIds = new Set<string>()
  zip.forEach(relativePath => {
    const match = relativePath.match(/^projects\/([^/]+)\/project\.json$/)
    if (match) projectIds.add(match[1])
  })

  const imported: StoryProject[] = []
  for (const pid of projectIds) {
    const metaFile = zip.file(`projects/${pid}/project.json`)
    if (!metaFile) continue
    try {
      const meta = JSON.parse(await metaFile.async('string'))
      const chapters: any[] = []
      const chapterIndexFile = zip.file(`projects/${pid}/chapters/index.json`)
      const chapterIds: string[] = chapterIndexFile
        ? (JSON.parse(await chapterIndexFile.async('string')) || []).map((c: any) => String(c?.id || '')).filter(Boolean)
        : []

      if (chapterIds.length) {
        for (const cid of chapterIds) {
          const cf = zip.file(`projects/${pid}/chapters/${cid}.json`)
          if (cf) chapters.push(JSON.parse(await cf.async('string')))
        }
      } else {
        const chapterFiles: Promise<void>[] = []
        zip.folder(`projects/${pid}/chapters`)?.forEach((rel, entry) => {
          if (!entry.dir && rel.endsWith('.json') && rel !== 'index.json') {
            chapterFiles.push(entry.async('string').then(raw => { chapters.push(JSON.parse(raw)) }))
          }
        })
        await Promise.all(chapterFiles)
      }

      const characters: any[] = []
      const charIndexFile = zip.file(`projects/${pid}/characters/index.json`)
      const charIds: string[] = charIndexFile
        ? (JSON.parse(await charIndexFile.async('string')) || []).map((c: any) => String(c?.id || '')).filter(Boolean)
        : []

      if (charIds.length) {
        for (const chid of charIds) {
          const chf = zip.file(`projects/${pid}/characters/${chid}.json`)
          if (chf) characters.push(JSON.parse(await chf.async('string')))
        }
      }

      const project = { ...meta, chapters, characters } as StoryProject
      if (project.id) {
        imported.push(project)
        if (root) await saveProjectToRoot(root, project)
      }

      const chatFiles: Array<{ name: string; entry: JSZip.JSZipObject }> = []
      zip.folder(`projects/${pid}/vibe-chat`)?.forEach((rel, entry) => {
        if (!entry.dir && rel.endsWith('.json')) chatFiles.push({ name: rel, entry })
      })
      for (const { name, entry } of chatFiles) {
        try {
          const payload = JSON.parse(await entry.async('string'))
          const chatKey = payload?.key || name.replace(/\.json$/, '')
          if (root && project.id) {
            await writeVibeChatToRoot(root, project.id, chatKey, payload)
          }
        } catch {
          // Ignore malformed chat file.
        }
      }
    } catch {
      // Skip malformed project entry.
    }
  }

  return imported
}

export function resetStorageStatusForTests() {
  removeJsonStorage('story-generator.__test__')
}

export const storageState = {
  mode,
  folderName,
  permissionState,
  lastSyncedAt,
  syncError,
  syncing,
  initialized,
  canPickDirectory,
}
