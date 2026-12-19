import { generateId } from '@/lib/id'
import type { ChapterConfig, StoryProject } from '@/types/project'
import type { Chapter } from '@/types/chapter'
import type { Character, CharacterRole } from '@/types/character'
import { normalizeElements } from '@/services/elements'
import { normalizeCanvas } from '@/services/canvas/graph'
import { normalizeStyleSamples, normalizeStyleReference, normalizeStyleSkill } from '@/services/writingStyle/storage'

const MAX_CHAPTER_COUNT = 9999

/** 0 is a real setting: an open-ended story with no planned chapter count. */
function readChapterCount(value: any): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return null
  return Math.max(0, Math.min(MAX_CHAPTER_COUNT, Math.trunc(parsed)))
}

export function normalizeChapterCount(value: any, fallbackLength?: any, chapters?: any[]): number {
  const configured = readChapterCount(value)
  if (configured !== null) return configured
  if (Array.isArray(chapters) && chapters.length > 0) {
    const uniqueIndexes = new Set(chapters.map(chapter => Number(chapter?.index)).filter(Number.isFinite))
    return Math.min(uniqueIndexes.size || chapters.length, MAX_CHAPTER_COUNT)
  }
  if (fallbackLength === 'short') return 4
  if (fallbackLength === 'long') return 15
  return 8
}

export function normalizeChapterConfig(value: any, fallbackCount: any, fallbackLength?: any, chapters?: any[]): ChapterConfig {
  return {
    maxChapters: readChapterCount(value?.maxChapters) ?? normalizeChapterCount(fallbackCount, fallbackLength, chapters),
  }
}

function normalizeChapterOutline(value: any): Chapter['outline'] {
  return {
    objective: typeof value?.objective === 'string' ? value.objective : '',
    conflict: typeof value?.conflict === 'string' ? value.conflict : '',
    keyEvents: Array.isArray(value?.keyEvents) ? value.keyEvents.map((item: any) => String(item).trim()).filter(Boolean) : [],
    characterActions: Array.isArray(value?.characterActions) ? value.characterActions.map((item: any) => String(item).trim()).filter(Boolean) : [],
    infoReveals: Array.isArray(value?.infoReveals) ? value.infoReveals.map((item: any) => String(item).trim()).filter(Boolean) : [],
    endingHook: typeof value?.endingHook === 'string' ? value.endingHook : '',
  }
}

function chapterQualityScore(chapter: Chapter) {
  const outline = chapter.outline
  const statusRank: Record<string, number> = {
    outline: 0,
    writing: 1,
    draft: 2,
    proofreading: 3,
    proofread: 4,
    polishing: 5,
    polished: 6,
  }
  return [
    (statusRank[chapter.status] ?? 0) * 1_000_000,
    Math.max(chapter.content.trim().length, chapter.polishedContent.trim().length) * 100,
    chapter.summary.trim().length * 10,
    chapter.title.trim() && !/^chapter\s+\d+$/i.test(chapter.title.trim()) ? 500 : 0,
    outline.objective.trim() ? 80 : 0,
    outline.conflict.trim() ? 80 : 0,
    outline.endingHook.trim() ? 80 : 0,
    outline.keyEvents.length * 20,
    outline.characterActions.length * 20,
    outline.infoReveals.length * 20,
    new Date(chapter.updatedAt || chapter.createdAt || 0).getTime() / 1_000_000_000,
  ].reduce((sum, item) => sum + item, 0)
}

function normalizeChapter(raw: any, fallbackIndex: number, usedIds: Set<string>): Chapter {
  const now = new Date().toISOString()
  const parsedIndex = Number(raw?.index)
  const id = typeof raw?.id === 'string' && raw.id.trim() && !usedIds.has(raw.id)
    ? raw.id
    : generateId()
  usedIds.add(id)

  const content = typeof raw?.content === 'string' ? raw.content : ''
  const polishedContent = typeof raw?.polishedContent === 'string' ? raw.polishedContent : ''

  const status = ['outline', 'writing', 'draft', 'proofreading', 'proofread', 'polishing', 'polished'].includes(raw?.status)
    ? raw.status
    : (content.trim() || polishedContent.trim())
      ? 'draft'
      : 'outline'

  return {
    id,
    index: Number.isFinite(parsedIndex) ? Math.max(0, Math.trunc(parsedIndex)) : fallbackIndex,
    title: typeof raw?.title === 'string' && raw.title.trim() ? raw.title.trim() : `Chapter ${fallbackIndex + 1}`,
    outline: normalizeChapterOutline(raw?.outline),
    content,
    proofreadingIssues: Array.isArray(raw?.proofreadingIssues) ? raw.proofreadingIssues : [],
    proofreadingIssuesStale: Boolean(raw?.proofreadingIssuesStale),
    ...(Array.isArray(raw?.annotations) ? { annotations: raw.annotations } : {}),
    contentVersions: Array.isArray(raw?.contentVersions) ? raw.contentVersions : [],
    polishedContent,
    status,
    summary: typeof raw?.summary === 'string' ? raw.summary : '',
    ...(typeof raw?.source === 'string' && raw.source.trim() ? { source: raw.source } : {}),
    characterStateUpdates: raw?.characterStateUpdates && typeof raw.characterStateUpdates === 'object' ? raw.characterStateUpdates : {},
    conceptScanChars: Number.isFinite(Number(raw?.conceptScanChars)) && Number(raw?.conceptScanChars) > 0
      ? Math.trunc(Number(raw?.conceptScanChars))
      : undefined,
    conceptScanAt: typeof raw?.conceptScanAt === 'string' ? raw.conceptScanAt : undefined,
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : now,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : now,
  }
}

export function normalizeChapters(chapters: any[]): Chapter[] {
  if (!Array.isArray(chapters) || !chapters.length) return []

  const usedIds = new Set<string>()
  const normalized = chapters.map((chapter, index) => normalizeChapter(chapter, index, usedIds))
  const bestByIndex = new Map<number, Chapter>()
  for (const chapter of normalized) {
    const current = bestByIndex.get(chapter.index)
    if (!current || chapterQualityScore(chapter) >= chapterQualityScore(current)) {
      bestByIndex.set(chapter.index, chapter)
    }
  }

  return [...bestByIndex.values()]
    .sort((a, b) => a.index - b.index)
    .map((chapter, index) => ({
      ...chapter,
      index,
      title: chapter.title.trim() || `Chapter ${index + 1}`,
    }))
}

function normalizeCharacterRole(value: any): CharacterRole {
  const role = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return role === 'protagonist' || role === 'antagonist' || role === 'minor' ? role : 'supporting'
}

function normalizeCharacter(raw: any, fallbackIndex: number, usedIds: Set<string>): Character {
  const now = new Date().toISOString()
  const id = typeof raw?.id === 'string' && raw.id.trim() && !usedIds.has(raw.id)
    ? raw.id
    : generateId()
  usedIds.add(id)

  return {
    id,
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim() : `Character ${fallbackIndex + 1}`,
    role: normalizeCharacterRole(raw?.role),
    personality: Array.isArray(raw?.personality) ? raw.personality.map((item: any) => String(item).trim()).filter(Boolean) : [],
    appearance: typeof raw?.appearance === 'string' ? raw.appearance.trim() : '',
    backstory: typeof raw?.backstory === 'string' ? raw.backstory.trim() : '',
    motivation: typeof raw?.motivation === 'string' ? raw.motivation.trim() : '',
    goals: typeof raw?.goals === 'string' ? raw.goals.trim() : '',
    conflicts: typeof raw?.conflicts === 'string' ? raw.conflicts.trim() : '',
    currentState: typeof raw?.currentState === 'string' ? raw.currentState.trim() : '',
    relations: Array.isArray(raw?.relations)
      ? raw.relations.map((relation: any) => ({
        targetId: typeof relation?.targetId === 'string' ? relation.targetId : '',
        relation: typeof relation?.relation === 'string' ? relation.relation.trim() : '',
        description: typeof relation?.description === 'string' ? relation.description.trim() : '',
      })).filter((relation: any) => relation.targetId && relation.relation && relation.description)
      : [],
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : now,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : now,
  }
}

function characterQualityScore(character: Character) {
  const roleRank: Record<CharacterRole, number> = {
    protagonist: 4,
    antagonist: 3,
    supporting: 2,
    minor: 1,
  }
  return [
    roleRank[character.role] * 1000,
    character.appearance.length,
    character.backstory.length,
    character.motivation.length,
    character.goals.length,
    character.conflicts.length,
    character.currentState.length,
    character.personality.length * 80,
    character.relations.length * 120,
    new Date(character.updatedAt || character.createdAt || 0).getTime() / 1_000_000_000,
  ].reduce((sum, item) => sum + item, 0)
}

export function normalizeCharacters(characters: any[]): Character[] {
  if (!Array.isArray(characters) || !characters.length) return []
  const usedIds = new Set<string>()
  const normalized = characters.map((character, index) => normalizeCharacter(character, index, usedIds))
  const bestByName = new Map<string, Character>()

  for (const character of normalized) {
    const key = character.name.trim().toLowerCase()
    const current = bestByName.get(key)
    if (!current || characterQualityScore(character) >= characterQualityScore(current)) {
      bestByName.set(key, character)
    }
  }

  const keptIds = new Set([...bestByName.values()].map(character => character.id))
  return [...bestByName.values()].map(character => ({
    ...character,
    relations: character.relations.filter(relation => keptIds.has(relation.targetId) && relation.targetId !== character.id),
  }))
}

function hasDuplicateChapterIndexes(chapters: any[]) {
  const seen = new Set<number>()
  for (const chapter of chapters) {
    const parsed = Number(chapter?.index)
    if (!Number.isFinite(parsed)) continue
    const index = Math.trunc(parsed)
    if (seen.has(index)) return true
    seen.add(index)
  }
  return false
}

export function migrateProjectStyle(project: any): StoryProject {
  if (!('styleId' in project)) {
    project.styleId = 'default'
    project.style = ''
  }
  if (!('language' in project) || typeof project.language !== 'string' || !project.language.trim()) {
    project.language = 'English'
  }
  const rawChapterCount = Array.isArray(project.chapters) ? project.chapters.length : 0
  const hadDuplicateChapters = Array.isArray(project.chapters) && hasDuplicateChapterIndexes(project.chapters)
  if (Array.isArray(project.chapters)) {
    project.chapters = normalizeChapters(project.chapters)
  }
  if (hadDuplicateChapters && Number(project.chapterCount) === rawChapterCount) {
    project.chapterCount = project.chapters.length
  }
  project.chapterCount = normalizeChapterCount(project.chapterCount, project.length, project.chapters)
  project.chapterConfig = normalizeChapterConfig(project.chapterConfig, project.chapterCount, project.length, project.chapters)
  if (!Array.isArray(project.knowledgeBaseIds)) {
    project.knowledgeBaseIds = []
  }
  if (!Array.isArray(project.relationshipEvents)) {
    project.relationshipEvents = []
  }
  if (Array.isArray(project.characters)) {
    project.characters = normalizeCharacters(project.characters)
  }
  project.elements = normalizeElements(project.elements)
  project.canvas = normalizeCanvas(project.canvas)
  return project as StoryProject
}

export function migrateProjects(raw: any[]): StoryProject[] {
  return raw.map(p => migrateProjectStyle(p))
}

export function normalizeStringList(value: any): string[] {
  return Array.isArray(value)
    ? value.map(item => String(item).trim()).filter(Boolean)
    : []
}

export function normalizeIdList(value: any): string[] {
  return Array.isArray(value)
    ? value.map(item => String(item).trim()).filter(Boolean)
    : []
}

export function normalizeProjectDirectoryPath(value: any): string {
  return typeof value === 'string'
    ? value.trim().replace(/[\\/]+$/, '').toLowerCase()
    : ''
}

export function normalizeWritingStyleSnapshot(value: any, styleId: string, style: string): StoryProject['writingStyleSnapshot'] {
  if (value && typeof value === 'object') {
    const snapshotId = typeof value.id === 'string' && value.id.trim() ? value.id.trim() : styleId
    const content = typeof value.content === 'string' ? value.content : style
    const reference = normalizeStyleReference(value.reference)
    // A style can be reference prose alone, with no written guide.
    if (snapshotId && snapshotId !== 'default' && (content.trim() || reference)) {
      return {
        id: snapshotId,
        name: typeof value.name === 'string' && value.name.trim() ? value.name.trim() : 'Project Writing Style',
        description: typeof value.description === 'string' ? value.description : '',
        content,
        tags: Array.isArray(value.tags) ? value.tags.map((item: any) => String(item).trim()).filter(Boolean) : [],
        skill: normalizeStyleSkill(value.skill),
        reference,
        samples: normalizeStyleSamples(value.samples),
        capturedAt: typeof value.capturedAt === 'string' ? value.capturedAt : new Date().toISOString(),
      }
    }
  }

  if (styleId && styleId !== 'default' && style.trim()) {
    return {
      id: styleId,
      name: 'Project Writing Style',
      description: '',
      content: style,
      tags: [],
      capturedAt: new Date().toISOString(),
    }
  }

  return null
}

function getImportedProjectId(data: any): string {
  return typeof data?.id === 'string' && data.id.trim() ? data.id.trim() : generateId()
}

export function normalizeImportedProject(data: any, id = getImportedProjectId(data), options: { preserveDirectoryPath?: boolean } = {}): StoryProject {
  const now = new Date().toISOString()
  const migrated = migrateProjectStyle(data ?? {})
  const style = typeof migrated.style === 'string' ? migrated.style : ''
  const styleId = typeof migrated.styleId === 'string' && migrated.styleId.trim() ? migrated.styleId : 'default'
  const importedGenerationStage = migrated.generationStage as StoryProject['generationStage'] | 'chapter-outline-review'

  return {
    id,
    name: typeof migrated.name === 'string' && migrated.name.trim() ? migrated.name.trim() : 'Imported Project',
    directoryPath: options.preserveDirectoryPath && typeof migrated.directoryPath === 'string' ? migrated.directoryPath : '',
    theme: typeof migrated.theme === 'string' ? migrated.theme : '',
    genre: typeof migrated.genre === 'string' ? migrated.genre : '',
    targetReader: typeof migrated.targetReader === 'string' ? migrated.targetReader : '',
    language: typeof migrated.language === 'string' && migrated.language.trim() ? migrated.language.trim() : 'English',
    style,
    styleId,
    writingStyleSnapshot: normalizeWritingStyleSnapshot(migrated.writingStyleSnapshot, styleId, style),
    writingFormat: migrated.writingFormat === 'markdown' ? 'markdown' : 'plaintext',
    chapterCount: normalizeChapterCount(migrated.chapterCount, migrated.length, migrated.chapters),
    chapterConfig: normalizeChapterConfig(migrated.chapterConfig, migrated.chapterCount, migrated.length, migrated.chapters),
    length: migrated.length === 'short' || migrated.length === 'medium' || migrated.length === 'long'
      ? migrated.length
      : undefined,
    constraints: {
      required: normalizeStringList(migrated.constraints?.required),
      forbidden: normalizeStringList(migrated.constraints?.forbidden),
    },
    customRequirements: typeof migrated.customRequirements === 'string' ? migrated.customRequirements : '',
    chapters: Array.isArray(migrated.chapters) ? migrated.chapters : [],
    characters: Array.isArray(migrated.characters) ? normalizeCharacters(migrated.characters) : [],
    elements: normalizeElements(migrated.elements),
    relationshipEvents: Array.isArray(migrated.relationshipEvents) ? migrated.relationshipEvents : [],
    knowledgeBaseIds: normalizeIdList(migrated.knowledgeBaseIds),
    canvas: normalizeCanvas(migrated.canvas),
    canvasSeeded: Boolean(migrated.canvasSeeded),
    status: migrated.status === 'generating' || migrated.status === 'completed' || migrated.status === 'error'
      ? migrated.status
      : 'draft',
    generationStage: importedGenerationStage === 'chapter-outline-review'
      ? 'chapter-outline'
      : importedGenerationStage || 'idle',
    outline: typeof migrated.outline === 'string' ? migrated.outline : '',
    summary: typeof migrated.summary === 'string' ? migrated.summary : '',
    createdAt: typeof migrated.createdAt === 'string' ? migrated.createdAt : now,
    updatedAt: now,
  }
}
