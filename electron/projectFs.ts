import { join } from 'path'
import { existsSync, readFileSync, readdirSync } from 'fs'
import { PROJECTS_DIR, VIBE_CHAT_DIR, sanitizeStorageKey } from './paths'

/**
 * Reads a split project folder: project.json metadata plus one file per
 * chapter/character, either indexed by index.json or by directory scan.
 */
export function loadFullProject(id: string, folder: string) {
  const metadataPath = join(folder, 'project.json')
  if (!existsSync(metadataPath)) return null

  const metadata = JSON.parse(readFileSync(metadataPath, 'utf-8'))

  const chaptersDir = join(folder, 'chapters')
  const chapterIndexPath = join(chaptersDir, 'index.json')
  const chapters: any[] = []
  if (existsSync(chaptersDir)) {
    const chapterIds = existsSync(chapterIndexPath)
      ? (JSON.parse(readFileSync(chapterIndexPath, 'utf-8')) || []).map((item: any) => String(item?.id || '').trim()).filter(Boolean)
      : readdirSync(chaptersDir).filter(f => f.endsWith('.json') && f !== 'index.json').map(f => f.replace(/\.json$/, ''))

    for (const chapterId of chapterIds) {
      const chapterPath = join(chaptersDir, `${chapterId}.json`)
      if (!existsSync(chapterPath)) continue
      chapters.push(JSON.parse(readFileSync(chapterPath, 'utf-8')))
    }
  }

  const charactersDir = join(folder, 'characters')
  const characterIndexPath = join(charactersDir, 'index.json')
  const characters: any[] = []
  if (existsSync(charactersDir)) {
    const characterIds = existsSync(characterIndexPath)
      ? (JSON.parse(readFileSync(characterIndexPath, 'utf-8')) || []).map((item: any) => String(item?.id || '').trim()).filter(Boolean)
      : readdirSync(charactersDir).filter(f => f.endsWith('.json') && f !== 'index.json').map(f => f.replace(/\.json$/, ''))

    for (const characterId of characterIds) {
      const characterPath = join(charactersDir, `${characterId}.json`)
      if (!existsSync(characterPath)) continue
      characters.push(JSON.parse(readFileSync(characterPath, 'utf-8')))
    }
  }

  return { ...metadata, chapters, characters, directoryPath: folder }
}

export function resolveProjectFolder(id: string, directoryPath?: string) {
  if (directoryPath && existsSync(directoryPath)) return directoryPath
  const linkPath = join(PROJECTS_DIR, `${id}.link`)
  if (existsSync(linkPath)) {
    const linked = readFileSync(linkPath, 'utf-8').trim()
    if (linked && existsSync(linked)) return linked
  }
  const legacyPath = join(PROJECTS_DIR, `${id}.json`)
  return existsSync(legacyPath) ? PROJECTS_DIR : null
}

export function safeVibeChatFileName(key: string) {
  return `${key.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180) || 'conversation'}.json`
}

export function safeVibeChatProjectFolder(projectId: string) {
  return join(VIBE_CHAT_DIR, sanitizeStorageKey(projectId))
}
