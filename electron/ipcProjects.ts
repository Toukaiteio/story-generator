import { ipcMain } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'fs'
import { DATA_DIR, PROJECTS_DIR, ensureDirs, normalizeFsPath } from './paths'
import { loadFullProject, resolveProjectFolder, safeVibeChatFileName, safeVibeChatProjectFolder } from './projectFs'

/** Conversations without a project (story creation) live in the app data dir. */
const GLOBAL_CHAT_PROJECT = '__global__'

function resolveProjectChatDir(projectId: string, directoryPath?: string) {
  if (!projectId || projectId === GLOBAL_CHAT_PROJECT) return null
  const folder = resolveProjectFolder(projectId, directoryPath)
  if (!folder) return null
  // Legacy single-file projects have no folder of their own.
  if (normalizeFsPath(folder) === normalizeFsPath(PROJECTS_DIR)) return null
  return join(folder, 'vibe-chat')
}

function appDataChatDir(projectId: string) {
  return safeVibeChatProjectFolder(projectId || GLOBAL_CHAT_PROJECT)
}

function chatCandidates(projectId: string, directoryPath: string | undefined, key: string) {
  const file = safeVibeChatFileName(key)
  const projectDir = resolveProjectChatDir(projectId, directoryPath)
  return [
    ...(projectDir ? [join(projectDir, file)] : []),
    join(appDataChatDir(projectId), file),
  ]
}

export function registerProjectIpc() {
  ipcMain.handle('project:list', () => {
    if (!existsSync(PROJECTS_DIR)) return []

    const projects: any[] = []
    const seenKeys = new Set<string>()

    // Split projects are found through .link files; legacy projects are single
    // .json files in PROJECTS_DIR. Both layouts must stay loadable.
    const links = readdirSync(PROJECTS_DIR).filter(f => f.endsWith('.link'))
    for (const link of links) {
      const id = link.replace('.link', '')
      const folder = readFileSync(join(PROJECTS_DIR, link), 'utf-8').trim()
      const project = loadFullProject(id, folder)
      if (!project) continue
      const dedupeKey = normalizeFsPath(project.directoryPath) || `id:${String(project.id || '').trim()}`
      if (seenKeys.has(dedupeKey)) continue
      seenKeys.add(dedupeKey)
      projects.push(project)
    }

    const files = readdirSync(PROJECTS_DIR).filter(f => f.endsWith('.json'))
    for (const f of files) {
      const id = f.replace('.json', '')
      if (links.some(l => l.startsWith(id))) continue // already loaded via link
      const content = readFileSync(join(PROJECTS_DIR, f), 'utf-8')
      const project = JSON.parse(content)
      const dedupeKey = normalizeFsPath(project?.directoryPath) || `id:${String(project?.id || '').trim()}`
      if (seenKeys.has(dedupeKey)) continue
      seenKeys.add(dedupeKey)
      projects.push(project)
    }

    return projects
  })

  ipcMain.handle('project:load', (_event, id: string, directoryPath?: string) => {
    let projectFolder = directoryPath
    if (!projectFolder) {
      const linkPath = join(PROJECTS_DIR, `${id}.link`)
      if (existsSync(linkPath)) {
        projectFolder = readFileSync(linkPath, 'utf-8').trim()
      }
    }

    if (!projectFolder || !existsSync(projectFolder)) {
      // Fallback to legacy single file
      const legacyPath = join(PROJECTS_DIR, `${id}.json`)
      if (existsSync(legacyPath)) {
        return JSON.parse(readFileSync(legacyPath, 'utf-8'))
      }
      return null
    }

    return loadFullProject(id, projectFolder)
  })

  ipcMain.handle('project:save', (_event, project: any, directoryPath?: string) => {
    const explicitBaseDir = typeof directoryPath === 'string' && directoryPath.trim() ? directoryPath.trim() : ''
    const linkPath = join(PROJECTS_DIR, `${project.id}.link`)
    const linkedDirectoryPath = !explicitBaseDir && existsSync(linkPath)
      ? readFileSync(linkPath, 'utf-8').trim()
      : ''
    const existingFolder = linkedDirectoryPath || project.directoryPath || ''
    const hasUsableExistingFolder = Boolean(existingFolder) && normalizeFsPath(existingFolder) !== normalizeFsPath(PROJECTS_DIR)
    const baseDir = explicitBaseDir || (hasUsableExistingFolder ? existingFolder : PROJECTS_DIR)

    // Without a linked project folder, create a dedicated folder instead of
    // writing project.json directly into the shared projects directory.
    let projectFolder = hasUsableExistingFolder ? existingFolder : baseDir
    if (explicitBaseDir || !hasUsableExistingFolder) {
      const safeName = project.name.replace(/[\\/:*?"<>|]/g, '_')
      const preferredFolder = join(baseDir, `${safeName}_${project.id}`)
      projectFolder = preferredFolder
      if (!explicitBaseDir && !hasUsableExistingFolder && existsSync(join(preferredFolder, 'project.json'))) {
        projectFolder = join(baseDir, `${safeName}_${project.id}_${Date.now()}`)
      }
      project.directoryPath = projectFolder
    }
    if (!existsSync(projectFolder)) mkdirSync(projectFolder, { recursive: true })

    const { chapters, characters, ...metadata } = project

    writeFileSync(join(projectFolder, 'project.json'), JSON.stringify(metadata, null, 2), 'utf-8')

    const chaptersDir = join(projectFolder, 'chapters')
    if (!existsSync(chaptersDir)) mkdirSync(chaptersDir, { recursive: true })
    const chapterIds = new Set<string>((chapters || []).map((c: any) => String(c?.id || '').trim()).filter(Boolean))
    for (const file of readdirSync(chaptersDir).filter(f => f.endsWith('.json') && f !== 'index.json')) {
      const id = file.replace(/\.json$/, '')
      if (!chapterIds.has(id)) unlinkSync(join(chaptersDir, file))
    }
    writeFileSync(join(chaptersDir, 'index.json'), JSON.stringify((chapters || []).map((c: any) => ({ id: c.id, title: c.title })), null, 2), 'utf-8')
    for (const chapter of (chapters || [])) {
      writeFileSync(join(chaptersDir, `${chapter.id}.json`), JSON.stringify(chapter, null, 2), 'utf-8')
    }

    const charactersDir = join(projectFolder, 'characters')
    if (!existsSync(charactersDir)) mkdirSync(charactersDir, { recursive: true })
    const characterIds = new Set<string>((characters || []).map((c: any) => String(c?.id || '').trim()).filter(Boolean))
    for (const file of readdirSync(charactersDir).filter(f => f.endsWith('.json') && f !== 'index.json')) {
      const id = file.replace(/\.json$/, '')
      if (!characterIds.has(id)) unlinkSync(join(charactersDir, file))
    }
    writeFileSync(join(charactersDir, 'index.json'), JSON.stringify((characters || []).map((c: any) => ({ id: c.id, name: c.name })), null, 2), 'utf-8')
    for (const char of (characters || [])) {
      writeFileSync(join(charactersDir, `${char.id}.json`), JSON.stringify(char, null, 2), 'utf-8')
    }

    // The link file lets project:list discover the folder without scanning
    // arbitrary user directories.
    writeFileSync(linkPath, projectFolder, 'utf-8')

    return { ...metadata, chapters: chapters || [], characters: characters || [], directoryPath: projectFolder }
  })

  ipcMain.handle('project:delete', (_event, id: string, directoryPath?: string, deleteFiles?: boolean) => {
    const filePath = join(PROJECTS_DIR, `${id}.json`)
    if (existsSync(filePath)) unlinkSync(filePath)

    const normalizedDirectory = normalizeFsPath(directoryPath)
    const candidateFolders = new Set<string>()
    if (directoryPath && existsSync(directoryPath)) candidateFolders.add(directoryPath)
    const linkFiles = readdirSync(PROJECTS_DIR).filter(file => file.endsWith('.link'))
    for (const linkFile of linkFiles) {
      const linkId = linkFile.replace(/\.link$/, '')
      const linkPath = join(PROJECTS_DIR, linkFile)
      const linkedDirectory = existsSync(linkPath) ? readFileSync(linkPath, 'utf-8').trim() : ''
      const shouldDeleteLink = linkId === id
        || (normalizedDirectory && normalizeFsPath(linkedDirectory) === normalizedDirectory)

      if (shouldDeleteLink && existsSync(linkPath)) {
        if (linkedDirectory && existsSync(linkedDirectory)) candidateFolders.add(linkedDirectory)
        unlinkSync(linkPath)
      }
    }

    if (deleteFiles) {
      for (const folder of candidateFolders) {
        const normalizedFolder = normalizeFsPath(folder)
        if (!normalizedFolder || normalizedFolder === normalizeFsPath(PROJECTS_DIR) || normalizedFolder === normalizeFsPath(DATA_DIR)) {
          continue
        }
        const metadataPath = join(folder, 'project.json')
        if (existsSync(metadataPath)) {
          rmSync(folder, { recursive: true, force: true })
        }
      }
    }

    return true
  })

  ipcMain.handle('vibe-chat:load', (_event, request: { projectId: string; directoryPath?: string; key: string }) => {
    if (!request?.projectId || !request?.key) return null
    ensureDirs()

    for (const candidate of chatCandidates(request.projectId, request.directoryPath, request.key)) {
      if (existsSync(candidate)) return JSON.parse(readFileSync(candidate, 'utf-8'))
    }

    // Legacy single-file projects shared one vibe-chat folder under PROJECTS_DIR.
    const projectFolder = resolveProjectFolder(request.projectId, request.directoryPath)
    if (projectFolder && normalizeFsPath(projectFolder) === normalizeFsPath(PROJECTS_DIR)) {
      const legacyChatPath = join(projectFolder, 'vibe-chat', safeVibeChatFileName(request.key))
      if (existsSync(legacyChatPath)) return JSON.parse(readFileSync(legacyChatPath, 'utf-8'))
    }
    return null
  })

  ipcMain.handle('vibe-chat:save', (_event, request: { projectId: string; directoryPath?: string; key: string; payload: any }) => {
    if (!request?.projectId || !request?.key) return false
    ensureDirs()

    const projectDir = resolveProjectChatDir(request.projectId, request.directoryPath)
    const chatDir = projectDir || appDataChatDir(request.projectId)
    if (!existsSync(chatDir)) mkdirSync(chatDir, { recursive: true })
    writeFileSync(join(chatDir, safeVibeChatFileName(request.key)), JSON.stringify(request.payload ?? {}, null, 2), 'utf-8')
    return true
  })

  ipcMain.handle('vibe-chat:delete', (_event, request: { projectId: string; directoryPath?: string; key: string }) => {
    if (!request?.key) return false
    let removed = false
    for (const candidate of chatCandidates(request.projectId, request.directoryPath, request.key)) {
      if (!existsSync(candidate)) continue
      unlinkSync(candidate)
      removed = true
    }
    return removed
  })
}
