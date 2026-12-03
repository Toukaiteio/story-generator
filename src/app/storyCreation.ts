import { useStoryProject, useWritingStyleLibrary, useWorkspaceUi } from './data'
import { buildWritingStyleSnapshot } from './writingStyles'
import type { StorySeedDraft } from './interactions'
import { generateId } from '@/lib/id'
import type { Chapter } from '@/types/chapter'
import type { StoryProject } from '@/types/project'
import type { WritingFormat } from '@/types/project'

export interface StoryCreationOptions {
  language: string
  format: WritingFormat
  styleId: string
  /** Defaults to the app's configured storage path. */
  directoryPath?: string
}

/**
 * Materializes an AI-authored seed into a real project with seed chapters and
 * characters. Shared by the blueprint dialog and the Agent creation flow so
 * both paths produce identical project structure.
 */
export async function createStoryFromSeed(
  draft: StorySeedDraft,
  options: StoryCreationOptions,
): Promise<StoryProject> {
  const projectStore = useStoryProject()
  const writingStyles = useWritingStyleLibrary()
  const ui = useWorkspaceUi()
  const resolvedStyle = writingStyles.resolveStyleContent(options.styleId)
  const style = writingStyles.getStyleById(options.styleId)
  const chapterCount = Math.max(1, Math.min(99, draft.chapterCount))
  const project = await projectStore.createProject({
    name: draft.name || 'Untitled Story',
    theme: draft.theme,
    genre: draft.genre,
    targetReader: draft.targetReader,
    language: options.language,
    style: resolvedStyle || '',
    styleId: options.styleId,
    writingStyleSnapshot: buildWritingStyleSnapshot(style, resolvedStyle || ''),
    writingFormat: options.format,
    chapterCount,
    constraints: { required: [], forbidden: [] },
    customRequirements: '',
    directoryPath: options.directoryPath ?? ui.defaultStoragePath,
  })
  const now = new Date().toISOString()
  const chapters: Chapter[] = draft.chapters.map((item, index) => ({
    id: generateId(),
    index,
    title: item.title || `Chapter ${index + 1}`,
    outline: {
      objective: item.objective,
      conflict: '',
      keyEvents: [],
      characterActions: [],
      infoReveals: [],
      endingHook: '',
    },
    content: '',
    proofreadingIssues: [],
    contentVersions: [],
    polishedContent: '',
    status: 'draft',
    summary: '',
    characterStateUpdates: {},
    createdAt: now,
    updatedAt: now,
  }))
  const characters = draft.characters.map((item, index) => ({
    id: generateId(),
    name: item.name || `Character ${index + 1}`,
    role: item.role as 'protagonist' | 'antagonist' | 'supporting' | 'minor',
    personality: item.personality,
    appearance: item.appearance,
    backstory: '',
    motivation: item.motivation,
    goals: item.goals,
    conflicts: item.conflicts,
    currentState: '',
    relations: [],
    createdAt: now,
    updatedAt: now,
  }))

  await projectStore.updateProject(project.id, {
    outline: draft.outline || '',
    chapterCount,
    theme: draft.theme || '',
    genre: draft.genre || '',
    targetReader: draft.targetReader || '',
    chapters,
    characters,
  })
  return project
}
