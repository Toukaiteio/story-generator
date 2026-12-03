import type { StoryProject } from '@/types/project'
import type { Chapter } from '@/types/chapter'
import { extractJsonPayload } from '@/services/agent/validation'
import { buildCharacterContextForTask, buildPreviousSummary, buildProjectRelationshipContext } from './context'
import { buildElementContextForChapter } from '@/services/elements'
import { appendRelationshipEventsForChapter } from '@/services/relationship'
import { getLinkedKnowledgeBases, resolveChapterCount, prepareRuntime, getCanvasContextForChapter } from './runtime'
import type { ChapterPlanEntry, PipelineCallbacks, PipelineRunOptions } from './types'
import { generateId } from '@/lib/id'
import { extractRelationshipEventsForChapter, runStoryPlanningWorkflow } from './planning'
import { buildProofreadingSegments } from '@/services/proofreading/chunking'
import { buildProjectStylePrompt } from '@/services/writingStyle/skill'
import { useProviderStore } from '@/stores/provider'
import { isChapterPlanComplete } from '@/services/generation/flow'
import {
  hasStoryPlan,
  hasChapterPlan,
  hasAllDrafts,
  hasAllProofread,
  hasAllPolished,
  chapterPositionsInStoryOrder,
} from './chapterPlanEntries'
import {
  runChapterPlanningWorkflow,
  generateChapterPlan,
  generateAdditionalChapterPlan,
  completeChapterPlan,
  reviewAndRewriteChapterPlan,
} from './chapterPlanning'
import {
  generateChapterDraft,
  proofreadChapter,
  polishChapter,
} from './chapterGeneration'
export { generateChapterDraft, proofreadChapter, polishChapter } from './chapterGeneration'

export async function run(
  project: StoryProject,
  callbacks: PipelineCallbacks,
  options: PipelineRunOptions = {},
  isCancelled: () => boolean = () => false
): Promise<StoryProject> {
  const runtime = prepareRuntime()
  const {
    proofreaderAgent,
    relationshipTrackerAgent,
  } = runtime

  let updatedProject = { ...project }
  const stopAfter = options.stopAfterStage
  const save = () => callbacks.onIntermediateSave?.(updatedProject)

  if (!hasStoryPlan(updatedProject)) {
    if (isCancelled()) return updatedProject
    callbacks.onStageChange('planning')
    callbacks.onProgress('Planning story outline and characters...')

    try {
      const planResult = await runStoryPlanningWorkflow(updatedProject, callbacks.onToken, callbacks.onProgress, callbacks.onError)
      updatedProject.outline = planResult.outline
      updatedProject.characters = planResult.characters
      updatedProject.generationStage = 'chapter-outline'
      save()
    } catch (e: any) {
      callbacks.onError(`Story planning failed: ${e.message}`)
      return updatedProject
    }
  } else {
    updatedProject.generationStage = hasChapterPlan(updatedProject) ? updatedProject.generationStage : 'chapter-outline'
    callbacks.onProgress('Story plan already complete. Skipping planning.')
  }

  if (stopAfter === 'planning') {
    return updatedProject
  }

  if (!hasChapterPlan(updatedProject)) {
    if (isCancelled()) return updatedProject
    callbacks.onStageChange('chapter-outline')
    callbacks.onProgress('Planning chapter outlines...')

    try {
      const plannedChapters = await runChapterPlanningWorkflow(
        updatedProject,
        callbacks.onToken,
        callbacks.onProgress,
        callbacks.onError,
        (updates) => {
          Object.assign(updatedProject, updates)
          save()
        },
        isCancelled
      )

      updatedProject.chapters = plannedChapters
      updatedProject.generationStage = 'writing'
      save()
    } catch (e: any) {
      callbacks.onError(`Chapter outline planning failed: ${e.message}`)
      return updatedProject
    }
  } else {
    updatedProject.generationStage = hasAllDrafts(updatedProject) ? updatedProject.generationStage : 'writing'
    callbacks.onProgress('Chapter plan already complete. Skipping chapter outlining.')
  }

  if (stopAfter === 'chapter-outline') {
    return updatedProject
  }

  if (!hasAllDrafts(updatedProject)) {
    if (isCancelled()) return updatedProject
    callbacks.onStageChange('writing')
    callbacks.onProgress('Writing chapter drafts...')

    for (const i of chapterPositionsInStoryOrder(updatedProject.chapters)) {
      if (isCancelled()) break
      const chapter = updatedProject.chapters[i]
      const chapterNumber = chapter.index + 1
      if (chapter.content.trim()) continue

      callbacks.onChapterStart(i)
      callbacks.onProgress(`Writing chapter ${chapterNumber} of ${updatedProject.chapters.length}...`)

      try {
        // Reuse the single-chapter pipeline so batch runs get the same
        // length enforcement, element extraction, and humanizer repair pass.
        const generated = await generateChapterDraft(
          updatedProject,
          i,
          callbacks.onToken,
          draft => {
            updatedProject.chapters[i] = { ...updatedProject.chapters[i], ...draft }
            save()
          },
        )
        updatedProject.chapters[i] = { ...updatedProject.chapters[i], ...generated }

        const relationshipEvents = await extractRelationshipEventsForChapter(
          updatedProject,
          i,
          relationshipTrackerAgent,
          callbacks.onToken
        )
        updatedProject.relationshipEvents = appendRelationshipEventsForChapter(
          updatedProject,
          updatedProject.chapters[i].id,
          relationshipEvents
        )

        callbacks.onChapterComplete(i)
        save()
      } catch (e: any) {
        callbacks.onError(`Chapter ${chapterNumber} writing failed: ${e.message}`)
      }
    }

    if (isCancelled()) return updatedProject
    updatedProject.generationStage = 'proofreading'
    save()
  } else {
    updatedProject.generationStage = hasAllProofread(updatedProject) ? updatedProject.generationStage : 'proofreading'
    callbacks.onProgress('Chapter drafts already complete. Skipping writing.')
  }

  if (stopAfter === 'writing') {
    return updatedProject
  }

  if (!hasAllProofread(updatedProject)) {
    if (isCancelled()) return updatedProject
    callbacks.onStageChange('proofreading')
    callbacks.onProgress('Proofreading chapter drafts...')

    for (const i of chapterPositionsInStoryOrder(updatedProject.chapters)) {
      if (isCancelled()) break
      const chapter = updatedProject.chapters[i]
      const chapterNumber = chapter.index + 1
      if (['proofread', 'polishing', 'polished'].includes(chapter.status)) continue

      callbacks.onChapterStart(i)
      callbacks.onProgress(`Proofreading chapter ${chapterNumber}...`)

      try {
        const allIssues: any[] = []
        const charContext = buildCharacterContextForTask(updatedProject.characters, 'proofreading')
        const knowledgeBases = getLinkedKnowledgeBases(updatedProject)
        const segments = buildProofreadingSegments(chapter.content)
        for (const segment of segments) {
          if (isCancelled()) break
          callbacks.onProgress(`Proofreading chapter ${chapterNumber} (Part ${segment.index + 1}/${segment.total})...`)
          const result = await proofreaderAgent.execute({
            content: segment.content,
            chapterTitle: chapter.title,
            chapterNumber,
            chapterOutline: chapter.outline,
            characters: charContext,
            previousSummary: buildPreviousSummary(updatedProject, i),
            canvasContext: getCanvasContextForChapter(updatedProject, chapter),
            language: project.language,
            style: buildProjectStylePrompt(project),
            project: buildProjectRelationshipContext(updatedProject),
            writingFormat: updatedProject.writingFormat,
            knowledgeBases,
            range: segment,
          }, callbacks.onToken)
          if (Array.isArray(result.data?.issues)) {
            allIssues.push(...result.data.issues.map((issue: any) => ({
              ...issue,
              segmentIndex: segment.index,
              segmentTotal: segment.total,
              segmentCharStart: segment.charStart,
              segmentCharEnd: segment.charEnd,
              segmentTokenStart: segment.tokenStart,
              segmentTokenEnd: segment.tokenEnd,
              segmentTokenTotal: segment.tokenTotal,
            })))
          }
        }

        updatedProject.chapters[i].proofreadingIssues = allIssues
        updatedProject.chapters[i].proofreadingIssuesStale = false
        updatedProject.chapters[i].status = 'proofread'
        callbacks.onChapterComplete(i)
        save()
      } catch (e: any) {
        callbacks.onError(`Proofreading chapter ${chapterNumber} failed: ${e.message}`)
      }
    }

    if (isCancelled()) return updatedProject
    updatedProject.generationStage = 'polishing'
    save()
  } else {
    updatedProject.generationStage = hasAllPolished(updatedProject) ? updatedProject.generationStage : 'polishing'
    callbacks.onProgress('Proofread chapters already complete. Skipping proofreading.')
  }

  if (stopAfter === 'proofreading') {
    return updatedProject
  }

  if (!hasAllPolished(updatedProject)) {
    if (isCancelled()) return updatedProject
    callbacks.onStageChange('polishing')
    callbacks.onProgress('Polishing chapter drafts...')

    for (const i of chapterPositionsInStoryOrder(updatedProject.chapters)) {
      if (isCancelled()) break
      const chapter = updatedProject.chapters[i]
      const chapterNumber = chapter.index + 1
      if (chapter.status === 'polished') continue

      callbacks.onChapterStart(i)
      callbacks.onProgress(`Polishing chapter ${chapterNumber}...`)

      try {
        updatedProject.chapters[i] = await polishChapter(
          updatedProject,
          i,
          callbacks.onToken,
          chapter.proofreadingIssues,
          async (intermediateChapter) => {
            updatedProject.chapters[i] = intermediateChapter
            save()
          }
        )
        callbacks.onChapterComplete(i)
        save()
      } catch (e: any) {
        callbacks.onError(`Polishing chapter ${chapterNumber} failed: ${e.message}`)
      }
    }
  }

  if (isCancelled()) return updatedProject
  updatedProject.status = 'completed'
  updatedProject.generationStage = 'done'
  save()
  callbacks.onStageChange('done')
  callbacks.onProgress('Generation complete!')

  return updatedProject
}
