import type { StoryProject } from '@/types/project'
import type { Chapter } from '@/types/chapter'
import { buildCharacterContextForTask, buildPreviousSummary, buildProjectRelationshipContext } from './context'
import { buildElementContextForChapter } from '@/services/elements'
import { getLinkedKnowledgeBases, resolveChapterCount, prepareRuntime, getCanvasContextForChapter } from './runtime'
import { sanitizeGeneratedChapterContent } from '@/services/writingFormat'
import { buildProofreadingSegments } from '@/services/proofreading/chunking'
import { stepInstructionBlock } from '@/services/agent/promptBlocks'
import { auditHumanText, formatAuditForPrompt } from '@/services/humanizer'
import { buildProjectStylePrompt } from '@/services/writingStyle/skill'
import { useProviderStore } from '@/stores/provider'

import { issueMeetsSeverityThreshold, formatCurrentChapterPlanContext, chapterToPlanEntry } from './chapterPlanEntries'

export async function generateChapterDraft(
  project: StoryProject,
  chapterIndex: number,
  onToken?: (token: string) => void,
  onIntermediateChapter?: (chapter: Chapter) => void | Promise<void>,
  instruction?: string,
  options?: { targetWords?: number }
) {
  const { writerAgent } = prepareRuntime()
  const chapter = project.chapters[chapterIndex]
  if (!chapter) throw new Error(`Chapter at position ${chapterIndex + 1} not found`)
  const chapterNumber = chapter.index + 1

  const configuredMinWords = useProviderStore().toolWorkflowSettings.chapterMinWords
  const requestedWords = Number(options?.targetWords)
  const chapterMinWords = Number.isFinite(requestedWords) && requestedWords > 0
    ? Math.trunc(requestedWords)
    : configuredMinWords

  const knowledgeBases = getLinkedKnowledgeBases(project)
  const relationshipContext = `Relationship query tools are available. Query prior relationship state at chapterIndex ${Math.max(-1, chapter.index - 1)} only for characters whose dynamics matter in this chapter.`

  const writerContext: Record<string, any> = {
    chapterOutline: chapter.outline,
    chapterTitle: chapter.title,
    chapterIndex,
    chapterNumber,
    chapterMinWords,
    characters: buildCharacterContextForTask(project.characters, 'writing'),
    relationships: relationshipContext,
    previousSummary: buildPreviousSummary(project, chapterIndex),
    elements: buildElementContextForChapter(project.elements, chapter.index),
    canvasContext: getCanvasContextForChapter(project, chapter),
    stepInstruction: stepInstructionBlock(instruction),
    language: project.language,
    style: buildProjectStylePrompt(project),
    project: buildProjectRelationshipContext(project),
    writingFormat: project.writingFormat,
    knowledgeBases,
  }

  let lastSavedContent = ''
  const saveIntermediateChapter = async () => {
    const draftContent = sanitizeGeneratedChapterContent(
      typeof writerContext._chapterContent === 'string' ? writerContext._chapterContent : '',
      {
        writingFormat: project.writingFormat,
        writingStyle: project.style,
        chapterTitle: chapter.title,
        chapterNumber,
      }
    )
    if (!draftContent || draftContent === lastSavedContent) return

    lastSavedContent = draftContent
    await onIntermediateChapter?.({
      ...chapter,
      content: draftContent,
      summary: typeof writerContext._chapterSummary === 'string' && writerContext._chapterSummary.trim()
        ? writerContext._chapterSummary.trim()
        : `${draftContent.substring(0, 200)}...`,
      status: 'writing' as const,
    })
  }
  writerContext._onChapterDraftUpdate = saveIntermediateChapter

  const writerResult = await writerAgent.execute(writerContext, onToken)
  await saveIntermediateChapter()
  const chapterContent = sanitizeGeneratedChapterContent(
    typeof writerContext._chapterContent === 'string' && writerContext._chapterContent.trim()
      ? writerContext._chapterContent
      : writerResult.content,
    {
      writingFormat: project.writingFormat,
      writingStyle: project.style,
      chapterTitle: chapter.title,
      chapterNumber,
    }
  )
  const chapterSummary = typeof writerContext._chapterSummary === 'string' && writerContext._chapterSummary.trim()
    ? writerContext._chapterSummary.trim()
    : `${chapterContent.substring(0, 200)}...`

  return {
    ...chapter,
    content: chapterContent,
    proofreadingIssues: [],
    proofreadingIssuesStale: false,
    polishedContent: '',
    summary: chapterSummary,
    status: 'draft' as const,
  }
}

export async function proofreadChapter(
  project: StoryProject,
  chapterIndex: number,
  onToken?: (token: string) => void,
  instruction?: string
) {
  const { proofreaderAgent } = prepareRuntime()
  const chapter = project.chapters[chapterIndex]
  if (!chapter) throw new Error(`Chapter at position ${chapterIndex + 1} not found`)
  const chapterNumber = chapter.index + 1

  const knowledgeBases = getLinkedKnowledgeBases(project)

  const segments = buildProofreadingSegments(chapter.content)
  for (const segment of segments) {
    const proofreadContext: Record<string, any> = {
      content: segment.content,
      chapterIndex,
      chapterTitle: chapter.title,
      chapterNumber,
      chapterOutline: chapter.outline,
      characters: buildCharacterContextForTask(project.characters, 'proofreading'),
      previousSummary: buildPreviousSummary(project, chapterIndex),
      canvasContext: getCanvasContextForChapter(project, chapter),
      stepInstruction: stepInstructionBlock(instruction),
      language: project.language,
      style: buildProjectStylePrompt(project),
      project: buildProjectRelationshipContext(project),
      writingFormat: project.writingFormat,
      knowledgeBases,
      range: segment,
    }
    await proofreaderAgent.execute(proofreadContext, onToken)
  }

  return {
    ...chapter,
    proofreadingIssues: [],
    status: 'proofread' as const,
  }
}

export async function polishChapter(
  project: StoryProject,
  chapterIndex: number,
  onToken?: (token: string) => void,
  proofreadingIssues?: any[],
  onIntermediateChapter?: (chapter: Chapter) => void | Promise<void>,
  instruction?: string
) {
  const { polisherAgent } = prepareRuntime()
  const chapter = project.chapters[chapterIndex]
  if (!chapter) throw new Error(`Chapter at position ${chapterIndex + 1} not found`)
  const chapterNumber = chapter.index + 1

  const contentToPolish = chapter.content
  const minIssueSeverity = useProviderStore().toolWorkflowSettings.minIssueSeverity
  const issues = (proofreadingIssues || chapter.proofreadingIssues || []).map(issue => {
    const forcePolish = Boolean(issue.forcePolish)
    const belowThreshold = !forcePolish && !issueMeetsSeverityThreshold(issue, minIssueSeverity)
    return {
      ...issue,
      ignored: issue.ignored || belowThreshold,
      polishStatus: issue.ignored || belowThreshold ? 'ignored' : issue.polishStatus,
      polishResult: issue.ignored
        ? 'Ignored by user.'
        : belowThreshold
          ? `Ignored by minimum severity setting (${minIssueSeverity}).`
          : issue.polishResult,
    }
  })
  const activeIssues = issues.filter(issue => !issue.ignored && !issue.skipPolishRun && issue.polishStatus !== 'fixed')
  const segments = buildProofreadingSegments(contentToPolish)
  const segmentContents = segments.map(segment => segment.content)
  const issueResults = new Map<string, { status: 'fixed' | 'ignored' | 'failed'; result: string }>()

  for (const issue of issues) {
    if (issue.ignored) {
      issueResults.set(issue.id, { status: 'ignored', result: issue.polishResult || 'Ignored by user.' })
    }
  }

  const buildChapterSnapshot = (status: Chapter['status'] = 'polishing') => {
    const nextContent = sanitizeGeneratedChapterContent(
      segmentContents.join('\n\n'),
      {
        writingFormat: project.writingFormat,
        writingStyle: project.style,
        chapterTitle: chapter.title,
        chapterNumber,
      }
    )
    const nextIssues = issues.map(issue => {
      const { forcePolish, skipPolishRun, ...persistedIssue } = issue
      const result = issueResults.get(issue.id)
      if (!result) {
        return {
          ...persistedIssue,
          polishStatus: issue.polishStatus || (issue.ignored ? 'ignored' as const : 'pending' as const),
          polishResult: issue.ignored ? (issue.polishResult || 'Ignored by user.') : issue.polishResult,
        }
      }
      return {
        ...persistedIssue,
        polishStatus: result.status,
        polishResult: result.result,
      }
    })

    return {
      ...chapter,
      proofreadingIssues: nextIssues,
      content: nextContent,
      polishedContent: '',
      status,
    }
  }

  const resolveIssueSegmentIndex = (issue: any) => {
    if (typeof issue.segmentIndex === 'number' && segments[issue.segmentIndex]) return issue.segmentIndex
    const excerpt = String(issue.excerpt ?? '').trim()
    if (excerpt) {
      const foundIndex = segmentContents.findIndex(segment => segment.includes(excerpt))
      if (foundIndex >= 0) return foundIndex
    }
    return 0
  }

  const runHumanizerPass = async () => {
    for (let index = 0; index < segmentContents.length; index++) {
      const content = segmentContents[index]
      if (!content.trim()) continue
      const audit = auditHumanText(content)
      // The writer rejects AI-sounding sections as they are written. This pass
      // is only the fallback for sections that exhausted their rewrite retries.
      if (!audit.blocking && audit.score >= 70) continue
      const findings = formatAuditForPrompt(audit)
      if (!findings) continue

      const context: Record<string, any> = {
        content,
        chapterIndex,
        chapterTitle: chapter.title,
        chapterNumber,
        characters: buildCharacterContextForTask(project.characters, 'polishing'),
        canvasContext: getCanvasContextForChapter(project, chapter),
        stepInstruction: stepInstructionBlock(instruction),
        language: project.language,
        style: buildProjectStylePrompt(project),
        project: buildProjectRelationshipContext(project),
        writingFormat: project.writingFormat,
        proofreadingIssues: [{
          id: `humanizer-${index}`,
          title: 'Remove AI writing tells',
          severity: 'high',
          explanation: findings,
          suggestedFix: 'Rewrite only the flagged prose. Keep every fact, story beat, and character voice.',
          excerpt: '',
          segmentIndex: index,
          forcePolish: true,
          polishStatus: 'pending',
        }],
        humanizerFindings: findings,
        range: segments[index],
      }
      onToken?.(`\n[Humanizer fallback ${index + 1}/${segmentContents.length}]\n`)
      try {
        const result = await polisherAgent.execute(context, onToken)
        const polished = typeof context._polishedContent === 'string' && context._polishedContent.trim()
          ? context._polishedContent
          : result.content
        // Keep the rewrite only when it actually reduces the AI tells.
        if (polished.trim() && auditHumanText(polished).score >= audit.score) {
          segmentContents[index] = polished
        }
      } catch {
        // A failed style pass must not discard a valid chapter.
      }
      await onIntermediateChapter?.(buildChapterSnapshot('polishing'))
    }
  }

  if (activeIssues.length) {
    for (let issueIndex = 0; issueIndex < activeIssues.length; issueIndex++) {
    const issue = activeIssues[issueIndex]
    const segmentIndex = resolveIssueSegmentIndex(issue)
    const segment = segments[segmentIndex]
    if (!segment) continue

    const polishContext: Record<string, any> = {
      content: segmentContents[segmentIndex],
      chapterIndex,
      chapterTitle: chapter.title,
      chapterNumber,
      characters: buildCharacterContextForTask(project.characters, 'polishing'),
      canvasContext: getCanvasContextForChapter(project, chapter),
      stepInstruction: stepInstructionBlock(instruction),
      language: project.language,
      style: buildProjectStylePrompt(project),
      project: buildProjectRelationshipContext(project),
      writingFormat: project.writingFormat,
      proofreadingIssues: [issue],
      humanizerFindings: formatAuditForPrompt(auditHumanText(segmentContents[segmentIndex])),
      range: segment,
    }
    onToken?.(`\n[Polishing issue ${issueIndex + 1}/${activeIssues.length}: ${issue.title}]\n`)
    const result = await polisherAgent.execute(polishContext, onToken)
    const polishedSegment = typeof polishContext._polishedContent === 'string' && polishContext._polishedContent.trim()
      ? polishContext._polishedContent
      : result.content
    segmentContents[segmentIndex] = polishedSegment
    const reported = Array.isArray(result.data?.issueResults) ? result.data.issueResults : []
    let hasCurrentIssueResult = false
    for (const item of reported) {
      if (!item?.issueId) continue
      if (item.issueId === issue.id) hasCurrentIssueResult = true
      issueResults.set(item.issueId, {
        status: item.status === 'ignored' || item.status === 'failed' ? item.status : 'fixed',
        result: String(item.result ?? '').trim(),
      })
    }
    if (!hasCurrentIssueResult) {
      issueResults.set(issue.id, {
        status: 'fixed',
        result: 'Polisher returned an updated segment for this issue.',
      })
    }

    await onIntermediateChapter?.(buildChapterSnapshot('polishing'))
    }
  }

  await runHumanizerPass()

  return buildChapterSnapshot('polished')
}

