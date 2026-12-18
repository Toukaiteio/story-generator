import type { StoryProject } from '@/types/project'
import type { Chapter } from '@/types/chapter'
import { extractJsonPayload } from '@/services/agent/validation'
import { buildCharacterContextForTask, buildPreviousSummary, buildProjectRelationshipContext } from './context'
import { getLinkedKnowledgeBases, resolveChapterCount, prepareRuntime, getCanvasContextForChapter } from './runtime'
import type { ChapterPlanEntry, PipelineCallbacks, PipelineRunOptions } from './types'
import { generateId } from '@/lib/id'
import { buildProjectStylePrompt } from '@/services/writingStyle/skill'
import { useProviderStore } from '@/stores/provider'

import {
  buildChaptersFromPlanEntries,
  formatChapterPlanContext,
  formatChapterPlanEntryContext,
  applyPlanEntryToChapter,
  formatCurrentChapterPlanContext,
  chapterToPlanEntry,
  formatOutlineAuditIssues,
  isGenericChapterTitle,
  issueMeetsSeverityThreshold,
} from './chapterPlanEntries'

export async function runChapterPlanningWorkflow(
  project: StoryProject,
  onToken?: (token: string) => void,
  onProgress?: (message: string) => void,
  onError?: (error: string) => void,
  onIntermediateSave?: (updates: Partial<StoryProject>) => void | Promise<void>,
  isCancelled: () => boolean = () => false
): Promise<Chapter[]> {
  const runtime = prepareRuntime()
  const { chapterTitlePlannerAgent, chapterPlannerAgent } = runtime

  onProgress?.('Estimating chapter count and planning titles...')
  onToken?.('\n\n[Planning] Chapter Title Planning\n')
  const chapterCount = resolveChapterCount(project.chapterCount)
  // Open-ended projects have no batch plan; chapters get planned as they are added.
  if (!chapterCount) return project.chapters
  const titleBatchSize = 50

  const knowledgeBases = getLinkedKnowledgeBases(project)

  const titleEntries: ChapterPlanEntry[] = []
  try {
    for (let start = 1; start <= chapterCount; start += titleBatchSize) {
      if (isCancelled()) break
      const end = Math.min(chapterCount, start + titleBatchSize - 1)
      onProgress?.(`Planning chapter titles ${start}-${end} of ${chapterCount}...`)
      const titleContext: Record<string, any> = {
        theme: project.theme,
        genre: project.genre,
        targetReader: project.targetReader,
        language: project.language,
        chapterCount,
        batchChapterCount: end - start + 1,
        startChapterNumber: start,
        endChapterNumber: end,
        storyOutline: project.outline,
        knowledgeBases,
      }
      const titleResult = await chapterTitlePlannerAgent.execute(titleContext, onToken)
      const titlesData = titleContext._chapterTitlesData || JSON.parse(extractJsonPayload(titleResult.content))
      if (Array.isArray(titlesData?.chapters)) {
        titleEntries.push(...titlesData.chapters)
      }
    }
  } catch (e: any) {
    const msg = `Title planning failed: ${e.message}`
    onError?.(msg)
    throw new Error(msg)
  }

  const titles = Array.from({ length: chapterCount }, (_, index) => {
    const entry = titleEntries[index] ?? null
    return {
      chapterNumber: index + 1,
      title: typeof entry?.title === 'string' && entry.title.trim()
        ? entry.title.trim()
        : `Chapter ${index + 1}`,
      objective: typeof entry?.objective === 'string' && entry.objective.trim()
        ? entry.objective.trim()
        : `Advance the story through chapter ${index + 1}.`,
      conflict: typeof entry?.conflict === 'string' ? entry.conflict : '',
      keyEvents: Array.isArray(entry?.keyEvents) ? entry.keyEvents : [],
      characterActions: Array.isArray(entry?.characterActions) ? entry.characterActions : [],
      infoReveals: Array.isArray(entry?.infoReveals) ? entry.infoReveals : [],
      endingHook: typeof entry?.endingHook === 'string' ? entry.endingHook : '',
    }
  })

  const plannedEntries: ChapterPlanEntry[] = []
  const currentChapters = buildChaptersFromPlanEntries(titles, chapterCount, project.chapters)
  await onIntermediateSave?.({ chapters: currentChapters })

  for (let i = 0; i < titles.length; i++) {
    if (isCancelled()) break

    const titleEntry = titles[i]
    onProgress?.(`Planning outline for Chapter ${titleEntry.chapterNumber}/${chapterCount}: ${titleEntry.title}...`)
    onToken?.(`\n\n[Planning] Chapter ${titleEntry.chapterNumber} Outline\n`)

    const outlineContext: Record<string, any> = {
      theme: project.theme,
      genre: project.genre,
      targetReader: project.targetReader,
      language: project.language,
      style: buildProjectStylePrompt(project),
      storyOutline: project.outline,
      characters: buildCharacterContextForTask(project.characters, 'outlining'),
      existingChapters: formatChapterPlanEntryContext(plannedEntries),
      knowledgeBases,
      targetChapter: titleEntry,
      chapterCount,
      _onChapterOutlineUpdated: async (outlineData: ChapterPlanEntry) => {
        const chapterIndex = Math.max(0, Math.min(currentChapters.length - 1, outlineData.chapterNumber - 1))
        currentChapters[chapterIndex] = applyPlanEntryToChapter(currentChapters[chapterIndex], outlineData)
        await onIntermediateSave?.({ chapters: currentChapters })
      },
    }

    try {
      const outlineResult = await chapterPlannerAgent.execute(outlineContext, onToken)
      const outlineData = outlineContext._chapterOutlineData || JSON.parse(extractJsonPayload(outlineResult.content))
      plannedEntries.push(outlineData)
      const chapterIndex = Math.max(0, Math.min(currentChapters.length - 1, outlineData.chapterNumber - 1))
      currentChapters[chapterIndex] = applyPlanEntryToChapter(currentChapters[chapterIndex], outlineData)
      await onIntermediateSave?.({ chapters: currentChapters })
    } catch (e: any) {
      const msg = `Outline planning failed for Chapter ${titleEntry.chapterNumber}: ${e.message}`
      onError?.(msg)
      throw new Error(msg)
    }
  }

  return currentChapters
}

export async function generateChapterPlan(
  project: StoryProject,
  onToken?: (token: string) => void,
  onProgress?: (message: string) => void,
  onError?: (error: string) => void,
  onIntermediateSave?: (updates: Partial<StoryProject>) => void | Promise<void>,
  isCancelled: () => boolean = () => false
): Promise<Chapter[]> {
  return runChapterPlanningWorkflow(project, onToken, onProgress, onError, onIntermediateSave, isCancelled)
}

export async function generateAdditionalChapterPlan(
  project: StoryProject,
  onToken?: (token: string) => void,
  onProgress?: (message: string) => void,
  onError?: (error: string) => void,
  onIntermediateSave?: (updates: Partial<StoryProject>) => void | Promise<void>
): Promise<Chapter[]> {
  const runtime = prepareRuntime()
  const { chapterTitlePlannerAgent, chapterPlannerAgent } = runtime
  const nextChapterNumber = project.chapters.length + 1
  const chapterCount = Math.max(project.chapterConfig?.maxChapters ?? project.chapterCount ?? nextChapterNumber, nextChapterNumber)

  onProgress?.(`Planning title for Chapter ${nextChapterNumber}...`)
  onToken?.(`\n\n[Planning] Chapter ${nextChapterNumber} Title\n`)

  const knowledgeBases = getLinkedKnowledgeBases(project)

  let titleEntry: ChapterPlanEntry
  try {
    const titleContext: Record<string, any> = {
      mode: 'nextChapter',
      theme: project.theme,
      genre: project.genre,
      targetReader: project.targetReader,
      language: project.language,
      chapterCount,
      maxChapters: project.chapterConfig?.maxChapters ?? chapterCount,
      nextChapterNumber,
      storyOutline: project.outline,
      existingChapters: formatChapterPlanContext(project.chapters),
      knowledgeBases,
    }
    const titleResult = await chapterTitlePlannerAgent.execute(titleContext, onToken)
    titleEntry = titleContext._nextChapterTitleData || JSON.parse(extractJsonPayload(titleResult.content))
  } catch (e: any) {
    const msg = `Next chapter title planning failed: ${e.message}`
    onError?.(msg)
    throw new Error(msg)
  }

  const currentChapters = [...project.chapters]
  const now = new Date().toISOString()
  const draftChapter: Chapter = {
    id: generateId(),
    index: nextChapterNumber - 1,
    title: titleEntry.title?.trim() || `Chapter ${nextChapterNumber}`,
    outline: {
      objective: titleEntry.objective?.trim() || `Advance the story through chapter ${nextChapterNumber}.`,
      conflict: '',
      keyEvents: [],
      characterActions: [],
      infoReveals: [],
      endingHook: '',
    },
    content: '',
    proofreadingIssues: [],
    proofreadingIssuesStale: false,
    contentVersions: [],
    polishedContent: '',
    status: 'outline',
    summary: '',
    characterStateUpdates: {},
    createdAt: now,
    updatedAt: now,
  }
  currentChapters.push(draftChapter)
  await onIntermediateSave?.({ chapters: currentChapters })

  onProgress?.(`Planning outline for Chapter ${nextChapterNumber}: ${draftChapter.title}...`)
  onToken?.(`\n\n[Planning] Chapter ${nextChapterNumber} Outline\n`)

  const outlineContext: Record<string, any> = {
    theme: project.theme,
    genre: project.genre,
    targetReader: project.targetReader,
    language: project.language,
    style: buildProjectStylePrompt(project),
    storyOutline: project.outline,
    characters: buildCharacterContextForTask(project.characters, 'outlining'),
    existingChapters: formatChapterPlanContext(project.chapters),
    knowledgeBases,
    targetChapter: titleEntry,
    chapterCount,
    _onChapterOutlineUpdated: async (outlineData: ChapterPlanEntry) => {
      currentChapters[currentChapters.length - 1] = applyPlanEntryToChapter(currentChapters[currentChapters.length - 1], outlineData)
      await onIntermediateSave?.({ chapters: currentChapters })
    },
  }

  try {
    const outlineResult = await chapterPlannerAgent.execute(outlineContext, onToken)
    const outlineData = outlineContext._chapterOutlineData || JSON.parse(extractJsonPayload(outlineResult.content))
    currentChapters[currentChapters.length - 1] = applyPlanEntryToChapter(currentChapters[currentChapters.length - 1], outlineData)
    await onIntermediateSave?.({ chapters: currentChapters })
  } catch (e: any) {
    const msg = `Outline planning failed for Chapter ${nextChapterNumber}: ${e.message}`
    onError?.(msg)
    throw new Error(msg)
  }

  return currentChapters
}



export async function completeChapterPlan(
  project: StoryProject,
  chapterIndex: number,
  onToken?: (token: string) => void,
  onProgress?: (message: string) => void,
  onError?: (error: string) => void,
  onIntermediateSave?: (updates: Partial<StoryProject>) => void | Promise<void>
): Promise<Chapter[]> {
  const { chapterTitlePlannerAgent, chapterPlannerAgent } = prepareRuntime()
  const chapter = project.chapters[chapterIndex]
  if (!chapter) throw new Error(`Chapter at position ${chapterIndex + 1} not found`)

  const chapterCount = Math.max(project.chapterConfig?.maxChapters ?? project.chapterCount ?? project.chapters.length, project.chapters.length)
  onProgress?.(`Completing outline for Chapter ${chapter.index + 1}: ${chapter.title}...`)
  onToken?.(`\n\n[Planning] Complete Chapter ${chapter.index + 1} Outline\n`)

  const knowledgeBases = getLinkedKnowledgeBases(project)

  const currentChapters = [...project.chapters]
  const previousChapters = project.chapters.filter(item => item.index < chapter.index)
  let targetChapter = chapterToPlanEntry(chapter)

  if (isGenericChapterTitle(chapter) || !chapter.outline.objective?.trim()) {
    onProgress?.(`Planning title for Chapter ${chapter.index + 1}...`)
    const titleContext: Record<string, any> = {
      mode: 'nextChapter',
      theme: project.theme,
      genre: project.genre,
      targetReader: project.targetReader,
      language: project.language,
      chapterCount,
      maxChapters: project.chapterConfig?.maxChapters ?? chapterCount,
      nextChapterNumber: chapter.index + 1,
      storyOutline: project.outline,
      existingChapters: formatChapterPlanContext(previousChapters),
      knowledgeBases,
    }

    try {
      const titleResult = await chapterTitlePlannerAgent.execute(titleContext, onToken)
      const titleData = titleContext._nextChapterTitleData || JSON.parse(extractJsonPayload(titleResult.content))
      targetChapter = {
        ...targetChapter,
        title: titleData.title?.trim() || targetChapter.title,
        objective: titleData.objective?.trim() || targetChapter.objective,
      }
      currentChapters[chapterIndex] = {
        ...currentChapters[chapterIndex],
        title: targetChapter.title,
        outline: {
          ...currentChapters[chapterIndex].outline,
          objective: targetChapter.objective,
        },
        updatedAt: new Date().toISOString(),
      }
      await onIntermediateSave?.({ chapters: currentChapters })
    } catch (e: any) {
      const msg = `Title planning failed for Chapter ${chapter.index + 1}: ${e.message}`
      onError?.(msg)
      throw new Error(msg)
    }
  }

  const currentChapterForContext = currentChapters[chapterIndex]
  const outlineContext: Record<string, any> = {
    theme: project.theme,
    genre: project.genre,
    targetReader: project.targetReader,
    language: project.language,
    style: buildProjectStylePrompt(project),
    storyOutline: project.outline,
    characters: buildCharacterContextForTask(project.characters, 'outlining'),
    existingChapters: formatChapterPlanContext(previousChapters),
    canvasContext: getCanvasContextForChapter(project, currentChapterForContext),
    currentChapterPlan: formatCurrentChapterPlanContext(currentChapterForContext),
    knowledgeBases,
    targetChapter,
    chapterCount,
    _onChapterOutlineUpdated: async (outlineData: ChapterPlanEntry) => {
      currentChapters[chapterIndex] = applyPlanEntryToChapter(currentChapters[chapterIndex], outlineData)
      await onIntermediateSave?.({ chapters: currentChapters })
    },
  }

  try {
    const outlineResult = await chapterPlannerAgent.execute(outlineContext, onToken)
    const outlineData = outlineContext._chapterOutlineData || JSON.parse(extractJsonPayload(outlineResult.content))
    currentChapters[chapterIndex] = applyPlanEntryToChapter(currentChapters[chapterIndex], outlineData)
    await onIntermediateSave?.({ chapters: currentChapters })
    return currentChapters
  } catch (e: any) {
    const msg = `Outline planning failed for Chapter ${chapter.index + 1}: ${e.message}`
    onError?.(msg)
    throw new Error(msg)
  }
}

export async function reviewAndRewriteChapterPlan(
  project: StoryProject,
  chapterIndex: number,
  onToken?: (token: string) => void,
  onProgress?: (message: string) => void,
  onError?: (error: string) => void,
  onIntermediateSave?: (updates: Partial<StoryProject>) => void | Promise<void>
): Promise<{ chapters: Chapter[]; issues: any[] }> {
  const { proofreaderAgent, chapterPlannerAgent } = prepareRuntime()
  const chapter = project.chapters[chapterIndex]
  if (!chapter) throw new Error(`Chapter at position ${chapterIndex + 1} not found`)

  const severityThreshold = useProviderStore().toolWorkflowSettings.minIssueSeverity
  const knowledgeBases = getLinkedKnowledgeBases(project)

  onProgress?.(`Reviewing outline for Chapter ${chapter.index + 1}...`)
  onToken?.(`\n\n[Review] Chapter ${chapter.index + 1} Outline Audit\n`)

  const previousChapters = project.chapters.filter(item => item.index < chapter.index)
  const auditContext: Record<string, any> = {
    auditTarget: 'chapter-outline',
    content: formatCurrentChapterPlanContext(chapter),
    chapterTitle: chapter.title,
    chapterNumber: chapter.index + 1,
    chapterOutline: project.outline,
    characters: buildCharacterContextForTask(project.characters, 'proofreading'),
    previousSummary: formatChapterPlanContext(previousChapters.slice(-12)),
    canvasContext: getCanvasContextForChapter(project, chapter),
    language: project.language,
    style: buildProjectStylePrompt(project),
    project: buildProjectRelationshipContext(project),
    writingFormat: project.writingFormat,
    knowledgeBases,
  }

  let qualifyingIssues: any[] = []
  try {
    const auditResult = await proofreaderAgent.execute(auditContext, onToken)
    const issues: any[] = Array.isArray(auditResult.data?.issues) ? auditResult.data.issues : []
    qualifyingIssues = issues.filter((issue: any) => issueMeetsSeverityThreshold(issue, severityThreshold))
  } catch (e: any) {
    const msg = `Outline review failed for Chapter ${chapter.index + 1}: ${e.message}`
    onError?.(msg)
    throw new Error(msg)
  }

  if (!qualifyingIssues.length) {
    onProgress?.(`No ${severityThreshold}+ outline issues found for Chapter ${chapter.index + 1}.`)
    return { chapters: project.chapters, issues: [] }
  }

  onProgress?.(`Rewriting outline for Chapter ${chapter.index + 1} from ${qualifyingIssues.length} review issue(s)...`)
  onToken?.(`\n\n[Planning] Rewrite Chapter ${chapter.index + 1} Outline From Review\n`)

  const currentChapters = [...project.chapters]
  const targetChapter = chapterToPlanEntry(chapter)
  const outlineContext: Record<string, any> = {
    theme: project.theme,
    genre: project.genre,
    targetReader: project.targetReader,
    language: project.language,
    style: buildProjectStylePrompt(project),
    storyOutline: project.outline,
    characters: buildCharacterContextForTask(project.characters, 'outlining'),
    existingChapters: formatChapterPlanContext(previousChapters),
    canvasContext: getCanvasContextForChapter(project, chapter),
    currentChapterPlan: [
      formatCurrentChapterPlanContext(chapter),
      '',
      `Quick review issues to fix (minimum severity: ${severityThreshold}):`,
      formatOutlineAuditIssues(qualifyingIssues),
      '',
      'Rewrite this chapter outline to preserve the useful intent while fixing every qualifying review issue. Keep the same chapter number, title, and objective unless the issue requires tightening the objective.',
    ].join('\n'),
    knowledgeBases,
    targetChapter,
    chapterCount: Math.max(project.chapterConfig?.maxChapters ?? project.chapterCount ?? project.chapters.length, project.chapters.length),
    _onChapterOutlineUpdated: async (outlineData: ChapterPlanEntry) => {
      currentChapters[chapterIndex] = applyPlanEntryToChapter(currentChapters[chapterIndex], outlineData)
      await onIntermediateSave?.({ chapters: currentChapters })
    },
  }

  try {
    const outlineResult = await chapterPlannerAgent.execute(outlineContext, onToken)
    const outlineData = outlineContext._chapterOutlineData || JSON.parse(extractJsonPayload(outlineResult.content))
    currentChapters[chapterIndex] = applyPlanEntryToChapter(currentChapters[chapterIndex], outlineData)
    await onIntermediateSave?.({ chapters: currentChapters })
    return { chapters: currentChapters, issues: qualifyingIssues }
  } catch (e: any) {
    const msg = `Outline rewrite failed for Chapter ${chapter.index + 1}: ${e.message}`
    onError?.(msg)
    throw new Error(msg)
  }
}

