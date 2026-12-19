import type { StoryProject } from '@/types/project'
import type { Chapter } from '@/types/chapter'
import type { ChapterPlanEntry, PipelineCallbacks, PipelineRunOptions } from './types'
import { generateId } from '@/lib/id'
import { isChapterPlanComplete } from '@/services/generation/flow'


const ISSUE_SEVERITY_RANK: Record<string, number> = {
  low: 0,
  medium: 1,
  high: 2,
}

export function issueMeetsSeverityThreshold(issue: any, threshold: string) {
  return (ISSUE_SEVERITY_RANK[issue?.severity] ?? 0) >= (ISSUE_SEVERITY_RANK[threshold] ?? 0)
}

export function formatChapterPlanContext(chapters: Chapter[]) {
  if (!chapters.length) return ''

  return [...chapters].sort((a, b) => a.index - b.index).map((chapter) => {
    const objective = chapter.outline.objective.trim()
    const conflict = chapter.outline.conflict.trim()
    const keyEvents = chapter.outline.keyEvents.join(' | ')
    const characterActions = chapter.outline.characterActions.join(' | ')
    const infoReveals = chapter.outline.infoReveals.join(' | ')
    const endingHook = chapter.outline.endingHook.trim()

    return [
      `Chapter ${chapter.index + 1}: ${chapter.title}`,
      objective ? `Objective: ${objective}` : '',
      conflict ? `Conflict: ${conflict}` : '',
      keyEvents ? `Key Events: ${keyEvents}` : '',
      characterActions ? `Character Actions: ${characterActions}` : '',
      infoReveals ? `Info Reveals: ${infoReveals}` : '',
      endingHook ? `Ending Hook: ${endingHook}` : '',
    ].filter(Boolean).join('\n')
  }).join('\n\n')
}

export function hasStoryPlan(project: StoryProject) {
  return !!project.outline.trim() && project.characters.length > 0
}

export function hasChapterPlan(project: StoryProject) {
  return project.chapters.length > 0 && project.chapters.every(isChapterPlanComplete)
}

export function hasAllDrafts(project: StoryProject) {
  return project.chapters.length > 0 && project.chapters.every(chapter => chapter.content.trim())
}

export function hasAllProofread(project: StoryProject) {
  return project.chapters.length > 0 && project.chapters.every(chapter =>
    ['proofread', 'polishing', 'polished'].includes(chapter.status)
  )
}

export function hasAllPolished(project: StoryProject) {
  return project.chapters.length > 0 && project.chapters.every(chapter =>
    chapter.content.trim() && chapter.status === 'polished'
  )
}

export function chapterPositionsInStoryOrder(chapters: Chapter[]) {
  return chapters
    .map((chapter, index) => ({ chapter, index }))
    .sort((a, b) => a.chapter.index - b.chapter.index)
    .map(item => item.index)
}

function buildChapterPlanEntryMap(entries: ChapterPlanEntry[]) {
  const map = new Map<number, ChapterPlanEntry>()
  for (const entry of entries) {
    if (!entry || !Number.isInteger(entry.chapterNumber)) continue
    map.set(entry.chapterNumber, entry)
  }
  return map
}

export function formatChapterPlanEntryContext(entries: ChapterPlanEntry[], limit = 12) {
  if (!entries.length) return ''
  const recent = entries.slice(-limit)
  const omitted = entries.length - recent.length
  return [
    omitted > 0 ? `[${omitted} earlier planned chapters omitted from this local context. Use the overall story outline for global continuity.]` : '',
    ...recent.map(entry => [
      `Chapter ${entry.chapterNumber}: ${entry.title}`,
      entry.objective ? `Objective: ${entry.objective}` : '',
      entry.conflict ? `Conflict: ${entry.conflict}` : '',
      entry.keyEvents?.length ? `Key Events: ${entry.keyEvents.join(' | ')}` : '',
      entry.characterActions?.length ? `Character Actions: ${entry.characterActions.join(' | ')}` : '',
      entry.infoReveals?.length ? `Info Reveals: ${entry.infoReveals.join(' | ')}` : '',
      entry.endingHook ? `Ending Hook: ${entry.endingHook}` : '',
    ].filter(Boolean).join('\n')),
  ].filter(Boolean).join('\n\n')
}

export function applyPlanEntryToChapter(chapter: Chapter, entry: ChapterPlanEntry): Chapter {
  return {
    ...chapter,
    title: entry.title?.trim() || chapter.title,
    outline: {
      objective: entry.objective?.trim() || chapter.outline.objective,
      conflict: entry.conflict?.trim() || chapter.outline.conflict,
      keyEvents: Array.isArray(entry.keyEvents) ? entry.keyEvents.map(item => String(item).trim()).filter(Boolean) : chapter.outline.keyEvents,
      characterActions: Array.isArray(entry.characterActions) ? entry.characterActions.map(item => String(item).trim()).filter(Boolean) : chapter.outline.characterActions,
      infoReveals: Array.isArray(entry.infoReveals) ? entry.infoReveals.map(item => String(item).trim()).filter(Boolean) : chapter.outline.infoReveals,
      endingHook: entry.endingHook?.trim() || chapter.outline.endingHook,
    },
    updatedAt: new Date().toISOString(),
  }
}

export function buildChaptersFromPlanEntries(
  entries: ChapterPlanEntry[],
  chapterCount: number,
  previousChapters: Chapter[] = []
): Chapter[] {
  const now = new Date().toISOString()
  const entryMap = buildChapterPlanEntryMap(entries)
  const previousByIndex = new Map(previousChapters.map(chapter => [chapter.index, chapter]))

  return Array.from({ length: chapterCount }, (_, index) => {
    const prev = previousByIndex.get(index)
    const entry = entryMap.get(index + 1)
    const preserveChapterState = Boolean(prev && entry && prev.index + 1 === entry.chapterNumber)

    return {
      id: prev?.id || generateId(),
      index,
      title: entry?.title?.trim() || `Chapter ${index + 1}`,
      outline: {
        objective: entry?.objective?.trim() || '',
        conflict: entry?.conflict?.trim() || '',
        keyEvents: Array.isArray(entry?.keyEvents)
          ? entry.keyEvents.map(item => String(item).trim()).filter(Boolean)
          : [],
        characterActions: Array.isArray(entry?.characterActions)
          ? entry.characterActions.map(item => String(item).trim()).filter(Boolean)
          : [],
        infoReveals: Array.isArray(entry?.infoReveals)
          ? entry.infoReveals.map(item => String(item).trim()).filter(Boolean)
          : [],
        endingHook: entry?.endingHook?.trim() || '',
      },
      content: preserveChapterState ? (prev?.content || '') : '',
      ...(preserveChapterState && prev?.source ? { source: prev.source } : {}),
      proofreadingIssues: preserveChapterState ? (prev?.proofreadingIssues || []) : [],
      proofreadingIssuesStale: preserveChapterState ? Boolean(prev?.proofreadingIssuesStale) : false,
      contentVersions: preserveChapterState ? (prev?.contentVersions || []) : [],
      polishedContent: '',
      status: preserveChapterState ? (prev?.status || 'outline') : 'outline',
      summary: preserveChapterState ? (prev?.summary || '') : '',
      characterStateUpdates: preserveChapterState ? (prev?.characterStateUpdates || {}) : {},
      createdAt: prev?.createdAt || now,
      updatedAt: now,
    }
  })
}

export function formatCurrentChapterPlanContext(chapter: Chapter) {
  return [
    `Chapter ${chapter.index + 1}: ${chapter.title}`,
    chapter.outline.objective.trim() ? `Objective: ${chapter.outline.objective.trim()}` : '',
    chapter.outline.conflict.trim() ? `Conflict: ${chapter.outline.conflict.trim()}` : '',
    chapter.outline.keyEvents.length ? `Key Events: ${chapter.outline.keyEvents.join(' | ')}` : '',
    chapter.outline.characterActions.length ? `Character Actions: ${chapter.outline.characterActions.join(' | ')}` : '',
    chapter.outline.infoReveals.length ? `Info Reveals: ${chapter.outline.infoReveals.join(' | ')}` : '',
    chapter.outline.endingHook.trim() ? `Ending Hook: ${chapter.outline.endingHook.trim()}` : '',
  ].filter(Boolean).join('\n')
}

export function chapterToPlanEntry(chapter: Chapter): ChapterPlanEntry {
  return {
    chapterNumber: chapter.index + 1,
    title: chapter.title?.trim() || `Chapter ${chapter.index + 1}`,
    objective: chapter.outline.objective?.trim() || `Advance the story through chapter ${chapter.index + 1}.`,
    conflict: chapter.outline.conflict,
    keyEvents: chapter.outline.keyEvents,
    characterActions: chapter.outline.characterActions,
    infoReveals: chapter.outline.infoReveals,
    endingHook: chapter.outline.endingHook,
  }
}

export function formatOutlineAuditIssues(issues: any[]) {
  if (!issues.length) return 'No qualifying audit issues.'
  return issues.map((issue, index) => [
    `${index + 1}. ${String(issue.title ?? 'Outline issue').trim()}`,
    `Severity: ${issue.severity ?? 'medium'}`,
    `Category: ${issue.category ?? 'logic'}`,
    issue.excerpt ? `Outline excerpt: ${issue.excerpt}` : '',
    `Problem: ${String(issue.explanation ?? '').trim()}`,
    `Required fix: ${String(issue.suggestedFix ?? '').trim()}`,
  ].filter(Boolean).join('\n')).join('\n\n')
}

export function isGenericChapterTitle(chapter: Chapter) {
  const title = chapter.title?.trim() || ''
  return !title || new RegExp(`^chapter\\s*${chapter.index + 1}$`, 'i').test(title)
}

