import { idbDeleteHandle, idbGetHandle, idbSetHandle } from './idb'
import type { StoryProject } from '@/types/project'

export type DirectoryPermissionState = 'granted' | 'prompt' | 'denied' | 'none'

interface DirectoryHandleWithPermissions extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>
  entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>
}

interface PickerWindow extends Window {
  showDirectoryPicker?: (options?: { id?: string; mode?: 'read' | 'readwrite'; startIn?: 'desktop' | 'documents' | 'downloads' }) => Promise<FileSystemDirectoryHandle>
  showOpenFilePicker?: (options?: {
    multiple?: boolean
    excludeAcceptAllOption?: boolean
    types?: Array<{ description?: string; accept: Record<string, string[]> }>
  }) => Promise<FileSystemFileHandle[]>
  showSaveFilePicker?: (options?: {
    suggestedName?: string
    excludeAcceptAllOption?: boolean
    types?: Array<{ description?: string; accept: Record<string, string[]> }>
  }) => Promise<FileSystemFileHandle>
}

export const WORKSPACE_HANDLE_KEY = 'workspace-dir'
export const EXPORT_HANDLE_PREFIX = 'export-dir:'

export function hasDirectoryPickerSupport(): boolean {
  return typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function'
}

export function hasFilePickerSupport(): boolean {
  return typeof window !== 'undefined'
    && typeof (window as PickerWindow).showOpenFilePicker === 'function'
    && typeof (window as PickerWindow).showSaveFilePicker === 'function'
}

export function hasOpfsSupport(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function'
}

export async function queryDirectoryPermission(handle: FileSystemDirectoryHandle | null): Promise<DirectoryPermissionState> {
  if (!handle) return 'none'
  const permHandle = handle as DirectoryHandleWithPermissions
  if (typeof permHandle.queryPermission !== 'function') return 'granted'
  try {
    return await permHandle.queryPermission({ mode: 'readwrite' })
  } catch {
    return 'denied'
  }
}

export async function requestDirectoryPermission(handle: FileSystemDirectoryHandle | null): Promise<DirectoryPermissionState> {
  if (!handle) return 'none'
  const permHandle = handle as DirectoryHandleWithPermissions
  if (typeof permHandle.requestPermission !== 'function') return 'granted'
  try {
    return await permHandle.requestPermission({ mode: 'readwrite' })
  } catch {
    return 'denied'
  }
}

export async function getStoredWorkspaceHandle(): Promise<FileSystemDirectoryHandle | null> {
  return idbGetHandle(WORKSPACE_HANDLE_KEY)
}

export async function saveWorkspaceHandle(handle: FileSystemDirectoryHandle): Promise<boolean> {
  return idbSetHandle(WORKSPACE_HANDLE_KEY, handle)
}

export async function clearWorkspaceHandle(): Promise<boolean> {
  return idbDeleteHandle(WORKSPACE_HANDLE_KEY)
}

export async function pickWorkspaceDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (!hasDirectoryPickerSupport()) return null
  try {
    const picker = (window as PickerWindow).showDirectoryPicker!
    return await picker({ id: 'story-workspace', mode: 'readwrite', startIn: 'documents' })
  } catch (error: any) {
    if (error?.name === 'AbortError') return null
    throw error
  }
}

export async function getStoredExportHandle(projectId: string): Promise<FileSystemDirectoryHandle | null> {
  return idbGetHandle(`${EXPORT_HANDLE_PREFIX}${projectId}`)
}

export async function saveExportHandle(projectId: string, handle: FileSystemDirectoryHandle): Promise<boolean> {
  return idbSetHandle(`${EXPORT_HANDLE_PREFIX}${projectId}`, handle)
}

export async function clearExportHandle(projectId: string): Promise<boolean> {
  return idbDeleteHandle(`${EXPORT_HANDLE_PREFIX}${projectId}`)
}

export async function pickExportDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (!hasDirectoryPickerSupport()) return null
  try {
    const picker = (window as PickerWindow).showDirectoryPicker!
    return await picker({ id: 'story-export', mode: 'readwrite', startIn: 'documents' })
  } catch (error: any) {
    if (error?.name === 'AbortError') return null
    throw error
  }
}

export async function getOpfsRootDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (!hasOpfsSupport()) return null
  try {
    const root = await navigator.storage.getDirectory()
    return await root.getDirectoryHandle('story-generator', { create: true })
  } catch {
    return null
  }
}

export async function getSubdirectory(
  parent: FileSystemDirectoryHandle,
  segments: string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle | null> {
  let current = parent
  for (const segment of segments) {
    try {
      current = await current.getDirectoryHandle(segment, { create })
    } catch {
      return null
    }
  }
  return current
}

export async function readDirectoryText(
  dir: FileSystemDirectoryHandle,
  fileName: string,
): Promise<string | null> {
  try {
    const fileHandle = await dir.getFileHandle(fileName, { create: false })
    const file = await fileHandle.getFile()
    return await file.text()
  } catch {
    return null
  }
}

export async function readDirectoryJson<T>(
  dir: FileSystemDirectoryHandle,
  fileName: string,
): Promise<T | null> {
  const raw = await readDirectoryText(dir, fileName)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export async function writeDirectoryText(
  dir: FileSystemDirectoryHandle,
  fileName: string,
  content: string | Uint8Array,
): Promise<boolean> {
  try {
    const fileHandle = await dir.getFileHandle(fileName, { create: true })
    const writable = await fileHandle.createWritable()
    await writable.write(content instanceof Uint8Array ? new Blob([new Uint8Array(content)]) : content)
    await writable.close()
    return true
  } catch (error) {
    console.error(`Failed to write file ${fileName}:`, error)
    return false
  }
}

export async function writeDirectoryJson(
  dir: FileSystemDirectoryHandle,
  fileName: string,
  data: unknown,
): Promise<boolean> {
  return writeDirectoryText(dir, fileName, JSON.stringify(data, null, 2))
}

export async function removeDirectoryEntry(
  dir: FileSystemDirectoryHandle,
  name: string,
  recursive = true,
): Promise<boolean> {
  try {
    await dir.removeEntry(name, { recursive })
    return true
  } catch {
    return false
  }
}

export async function listDirectoryEntries(
  dir: FileSystemDirectoryHandle,
): Promise<Array<{ name: string; kind: FileSystemHandleKind; handle: FileSystemHandle }>> {
  const iterDir = dir as DirectoryHandleWithPermissions
  if (typeof iterDir.entries !== 'function') return []
  const items: Array<{ name: string; kind: FileSystemHandleKind; handle: FileSystemHandle }> = []
  try {
    for await (const [name, handle] of iterDir.entries()) {
      items.push({ name, kind: handle.kind, handle })
    }
  } catch {
    return []
  }
  return items
}

export function sanitizeFsKey(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180) || 'item'
}

export async function loadSingleProjectFromFolder(
  projectDir: FileSystemDirectoryHandle,
  fallbackId?: string,
): Promise<StoryProject | null> {
  const metadata = await readDirectoryJson<Record<string, any>>(projectDir, 'project.json')
  if (!metadata || typeof metadata !== 'object') return null

  const chaptersDir = await getSubdirectory(projectDir, ['chapters'], false)
  let chapters: any[] = Array.isArray(metadata.chapters) ? metadata.chapters : []
  if (chaptersDir) {
    const indexList = await readDirectoryJson<any[]>(chaptersDir, 'index.json')
    const entries = await listDirectoryEntries(chaptersDir)
    const chapterIds = Array.isArray(indexList)
      ? indexList.map(item => String(item?.id || '').trim()).filter(Boolean)
      : entries
          .filter(entry => entry.kind === 'file' && entry.name.endsWith('.json') && entry.name !== 'index.json')
          .map(entry => entry.name.replace(/\.json$/, ''))

    const loadedChapters: any[] = []
    for (const chapterId of chapterIds) {
      const chapterData = await readDirectoryJson<any>(chaptersDir, `${chapterId}.json`)
      if (chapterData) loadedChapters.push(chapterData)
    }
    if (loadedChapters.length || indexList) {
      chapters = loadedChapters
    }
  }

  const charactersDir = await getSubdirectory(projectDir, ['characters'], false)
  let characters: any[] = Array.isArray(metadata.characters) ? metadata.characters : []
  if (charactersDir) {
    const indexList = await readDirectoryJson<any[]>(charactersDir, 'index.json')
    const entries = await listDirectoryEntries(charactersDir)
    const characterIds = Array.isArray(indexList)
      ? indexList.map(item => String(item?.id || '').trim()).filter(Boolean)
      : entries
          .filter(entry => entry.kind === 'file' && entry.name.endsWith('.json') && entry.name !== 'index.json')
          .map(entry => entry.name.replace(/\.json$/, ''))

    const loadedCharacters: any[] = []
    for (const characterId of characterIds) {
      const characterData = await readDirectoryJson<any>(charactersDir, `${characterId}.json`)
      if (characterData) loadedCharacters.push(characterData)
    }
    if (loadedCharacters.length || indexList) {
      characters = loadedCharacters
    }
  }

  return {
    ...metadata,
    id: String(metadata.id || fallbackId || ''),
    chapters,
    characters,
    directoryPath: metadata.directoryPath || projectDir.name,
  } as StoryProject
}

export async function scanProjectsFromRoot(rootDir: FileSystemDirectoryHandle): Promise<StoryProject[]> {
  const loaded: StoryProject[] = []
  const seenIds = new Set<string>()

  const projectsDir = await getSubdirectory(rootDir, ['projects'], false)
  if (projectsDir) {
    const entries = await listDirectoryEntries(projectsDir)
    for (const entry of entries) {
      if (entry.kind === 'directory') {
        const project = await loadSingleProjectFromFolder(entry.handle as FileSystemDirectoryHandle, entry.name)
        if (project?.id && !seenIds.has(project.id)) {
          seenIds.add(project.id)
          loaded.push(project)
        }
      } else if (entry.kind === 'file' && entry.name.endsWith('.json')) {
        const project = await readDirectoryJson<StoryProject>(projectsDir, entry.name)
        if (project?.id && !seenIds.has(project.id)) {
          seenIds.add(project.id)
          loaded.push(project)
        }
      }
    }
  }

  // Also support linking an existing standalone project folder (e.g. legacy Electron export).
  const rootProject = await loadSingleProjectFromFolder(rootDir)
  if (rootProject?.id && !seenIds.has(rootProject.id)) {
    seenIds.add(rootProject.id)
    loaded.push(rootProject)
  }

  return loaded
}

export async function saveProjectToRoot(
  rootDir: FileSystemDirectoryHandle,
  project: StoryProject,
): Promise<boolean> {
  const projectDir = await getSubdirectory(rootDir, ['projects', sanitizeFsKey(project.id)], true)
  if (!projectDir) return false

  const { chapters = [], characters = [], ...metadata } = project
  const okMeta = await writeDirectoryJson(projectDir, 'project.json', {
    ...metadata,
    directoryPath: project.directoryPath || `projects/${sanitizeFsKey(project.id)}`,
  })
  if (!okMeta) return false

  const chaptersDir = await getSubdirectory(projectDir, ['chapters'], true)
  if (chaptersDir) {
    const existing = await listDirectoryEntries(chaptersDir)
    const activeFiles = new Set(chapters.map(c => `${sanitizeFsKey(c.id)}.json`))
    for (const entry of existing) {
      if (entry.kind === 'file' && entry.name.endsWith('.json') && entry.name !== 'index.json' && !activeFiles.has(entry.name)) {
        await removeDirectoryEntry(chaptersDir, entry.name, false)
      }
    }
    await writeDirectoryJson(
      chaptersDir,
      'index.json',
      chapters.map(c => ({ id: c.id, index: c.index, title: c.title, status: c.status })),
    )
    for (const chapter of chapters) {
      await writeDirectoryJson(chaptersDir, `${sanitizeFsKey(chapter.id)}.json`, chapter)
    }
  }

  const charactersDir = await getSubdirectory(projectDir, ['characters'], true)
  if (charactersDir) {
    const existing = await listDirectoryEntries(charactersDir)
    const activeFiles = new Set(characters.map(c => `${sanitizeFsKey(c.id)}.json`))
    for (const entry of existing) {
      if (entry.kind === 'file' && entry.name.endsWith('.json') && entry.name !== 'index.json' && !activeFiles.has(entry.name)) {
        await removeDirectoryEntry(charactersDir, entry.name, false)
      }
    }
    await writeDirectoryJson(
      charactersDir,
      'index.json',
      characters.map(c => ({ id: c.id, name: c.name, role: c.role })),
    )
    for (const character of characters) {
      await writeDirectoryJson(charactersDir, `${sanitizeFsKey(character.id)}.json`, character)
    }
  }

  return true
}

export async function deleteProjectFromRoot(
  rootDir: FileSystemDirectoryHandle,
  projectId: string,
): Promise<boolean> {
  const projectsDir = await getSubdirectory(rootDir, ['projects'], false)
  if (!projectsDir) return true
  return removeDirectoryEntry(projectsDir, sanitizeFsKey(projectId), true)
}

export async function readVibeChatFromRoot<T>(
  rootDir: FileSystemDirectoryHandle,
  projectId: string,
  key: string,
): Promise<T | null> {
  const chatDir = await getSubdirectory(rootDir, ['projects', sanitizeFsKey(projectId), 'vibe-chat'], false)
  if (!chatDir) return null
  return readDirectoryJson<T>(chatDir, `${sanitizeFsKey(key)}.json`)
}

export async function writeVibeChatToRoot(
  rootDir: FileSystemDirectoryHandle,
  projectId: string,
  key: string,
  payload: unknown,
): Promise<boolean> {
  const chatDir = await getSubdirectory(rootDir, ['projects', sanitizeFsKey(projectId), 'vibe-chat'], true)
  if (!chatDir) return false
  return writeDirectoryJson(chatDir, `${sanitizeFsKey(key)}.json`, payload)
}

export async function deleteVibeChatFromRoot(
  rootDir: FileSystemDirectoryHandle,
  projectId: string,
  key: string,
): Promise<boolean> {
  const chatDir = await getSubdirectory(rootDir, ['projects', sanitizeFsKey(projectId), 'vibe-chat'], false)
  if (!chatDir) return true
  return removeDirectoryEntry(chatDir, `${sanitizeFsKey(key)}.json`, false)
}

export function triggerBlobDownload(filename: string, content: string | Uint8Array, mime: string): void {
  const blob = content instanceof Uint8Array
    ? new Blob([new Uint8Array(content)], { type: mime })
    : new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Saves a file using the File System Access API (`showSaveFilePicker`) when
 * supported, falling back to browser download on mobile/unsupported browsers.
 * Returns false only if the user explicitly cancelled the native picker.
 */
export async function saveFileWithUserPicker(
  filename: string,
  content: string | Uint8Array,
  mime: string,
  extension: string,
): Promise<boolean> {
  const cleanExt = extension.replace(/^\./, '').toLowerCase()
  const picker = typeof window !== 'undefined' ? (window as PickerWindow).showSaveFilePicker : undefined
  if (typeof picker === 'function') {
    try {
      const fileHandle = await picker({
        suggestedName: filename,
        types: cleanExt
          ? [{ description: cleanExt.toUpperCase(), accept: { [mime]: [`.${cleanExt}`] } }]
          : undefined,
      })
      const writable = await fileHandle.createWritable()
      await writable.write(content instanceof Uint8Array ? new Blob([new Uint8Array(content)], { type: mime }) : content)
      await writable.close()
      return true
    } catch (error: any) {
      if (error?.name === 'AbortError') return false
      // Fall back to download if picker fails due to browser restrictions.
    }
  }

  triggerBlobDownload(filename, content, mime)
  return true
}

export async function openFilesWithUserPicker(options: {
  multiple?: boolean
  description?: string
  accept: Record<string, string[]>
}): Promise<File[] | null> {
  const picker = typeof window !== 'undefined' ? (window as PickerWindow).showOpenFilePicker : undefined
  if (typeof picker !== 'function') return null

  try {
    const handles = await picker({
      multiple: options.multiple ?? false,
      types: [{ description: options.description ?? 'Files', accept: options.accept }],
    })
    return Promise.all(handles.map(handle => handle.getFile()))
  } catch (error: any) {
    if (error?.name === 'AbortError') return []
    return null
  }
}
