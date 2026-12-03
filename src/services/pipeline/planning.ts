import type { StoryProject } from '@/types/project'
import type { Character } from '@/types/character'
import type { CharacterRelationshipEvent, ExtractedRelationshipEvent } from '@/types/relationship'
import { getAgent } from '@/services/agent'
import { extractJsonPayload, validateCharacterRoleComposition } from '@/services/agent/validation'
import { buildCharacterContextForTask, buildProjectRelationshipContext } from './context'
import { getLinkedKnowledgeBases, preparePlanningRuntime, prepareProviderRuntime, getContextTokens } from './runtime'
import { buildProofreadingSegments } from '@/services/proofreading/chunking'
import { generateId } from '@/lib/id'
import type { PlanningDraft } from './types'
import type { PlanningRuntime } from './runtime'

import {
  stripCodeFence,
  extractPlanningSections,
  readPlanningBoolean,
  parsePlanningDraft,
  getPreferredCharacterCount,
  shouldCreateCharacters,
  parseGeneratedCharacters,
  normalizeCharacterRole,
  parseCharacterArray,
  resolveCharacterIdByName,
  toRelationshipEvents,
  emitPlanningToken,
  normalizePlanningText,
  normalizePlanningSectionName,
} from './planningParse'
export {
  stripCodeFence,
  normalizePlanningSectionName,
  extractPlanningSections,
  readPlanningBoolean,
  normalizePlanningText,
  parsePlanningDraft,
  getPreferredCharacterCount,
  shouldCreateCharacters,
  emitPlanningToken,
  parseGeneratedCharacters,
  normalizeCharacterRole,
  parseCharacterArray,
  resolveCharacterIdByName,
  toRelationshipEvents,
  getCharacterSignalsFromSections,
} from './planningParse'


export async function extractRelationshipEventsForChapter(
  project: StoryProject,
  chapterIndex: number,
  relationshipTrackerAgent: ReturnType<typeof getAgent>,
  onToken?: (token: string) => void
): Promise<CharacterRelationshipEvent[]> {
  const chapter = project.chapters[chapterIndex]
  if (!chapter?.content?.trim()) return []
  const chapterNumber = chapter.index + 1

  const segments = buildProofreadingSegments(chapter.content, 1600)
  const extracted: ExtractedRelationshipEvent[] = []
  for (const segment of segments) {
    const context: Record<string, any> = {
      chapterIndex,
      chapterNumber,
      chapterTitle: chapter.title,
      characters: buildCharacterContextForTask(project.characters, 'planning'),
      chapterContent: segment.content,
      project: buildProjectRelationshipContext(project),
      language: project.language,
      range: segment,
    }

    await relationshipTrackerAgent.execute(context, onToken)
    if (Array.isArray(context._relationshipEvents)) {
      extracted.push(...context._relationshipEvents as ExtractedRelationshipEvent[])
    }
  }

  return toRelationshipEvents(project, chapterIndex, extracted)
}

async function runLegacyStoryPlanningWorkflow(
  project: StoryProject,
  runtime: PlanningRuntime,
  onToken?: (token: string) => void,
  onProgress?: (message: string) => void
): Promise<{ outline: string; characters: Character[] }> {
  onProgress?.('Falling back to the combined story planner...')
  emitPlanningToken(onToken, 'Fallback to combined planner')

  const knowledgeBases = getLinkedKnowledgeBases(project)

  const context: Record<string, any> = {
    theme: project.theme,
    genre: project.genre,
    targetReader: project.targetReader,
    language: project.language,
    style: project.style,
    chapterCount: project.chapterCount,
    constraints: project.constraints,
    customRequirements: project.customRequirements,
    preferredCount: getPreferredCharacterCount(project),
    knowledgeBases,
  }

  const result = await runtime.storyPlannerAgent.execute(context, onToken)
  const outlineData = context._outlineData || {}
  const charactersData = context._charactersData || []

  let outline = typeof outlineData.outline === 'string' ? outlineData.outline : ''
  let characters: Character[] = []

  if (!outline && result.content) {
    try {
      const parsed = JSON.parse(extractJsonPayload(result.content))
      outline = typeof parsed.outline === 'string' ? parsed.outline : ''
      if (Array.isArray(parsed.characters)) {
        characters = parseCharacterArray(parsed.characters, new Date().toISOString())
      }
    } catch {
      outline = result.content
    }
  }

  if (charactersData.length > 0) {
    characters = parseCharacterArray(charactersData, new Date().toISOString())
  } else if (characters.length === 0) {
    characters = parseGeneratedCharacters(result.content)
  }

  return {
    outline,
    characters,
  }
}

async function runOutlineFirstStoryPlanningWorkflow(
  project: StoryProject,
  runtime: PlanningRuntime,
  onToken?: (token: string) => void,
  onProgress?: (message: string) => void,
  onIntermediateSave?: (updates: Partial<StoryProject>) => void | Promise<void>
): Promise<{ outline: string; characters: Character[] }> {
  const { outlineAgent, characterAgent, characterModel } = runtime
  const knowledgeBases = getLinkedKnowledgeBases(project)

  onProgress?.('Drafting story blueprint...')
  emitPlanningToken(onToken, 'Blueprint draft')

  const draftContext: Record<string, any> = {
    theme: project.theme,
    genre: project.genre,
    targetReader: project.targetReader,
    language: project.language,
    style: project.style,
    chapterCount: project.chapterCount,
    constraints: project.constraints,
    customRequirements: project.customRequirements,
    knowledgeBases,
    planningMode: 'draft',
    _onOutlineUpdated: async (outlineData: any) => {
      if (typeof outlineData?.outline === 'string' && outlineData.outline.trim()) {
        await onIntermediateSave?.({ outline: outlineData.outline })
      }
    },
  }

  const draftResult = await outlineAgent.execute(draftContext, onToken)
  const draft = draftContext._outlineData || parsePlanningDraft(draftResult.content)

  if (draft.outline) {
    await onIntermediateSave?.({ outline: draft.outline })
  }

  const needsCharacters = shouldCreateCharacters(project, draft)
  let characters = project.characters

  if (needsCharacters) {
    if (!characterModel) {
      throw new Error('At least one usable model is required for the character agent.')
    }

    onProgress?.('Creating characters from the blueprint...')
    emitPlanningToken(onToken, 'Character workflow')

    const charContext: Record<string, any> = {
      theme: project.theme,
      genre: project.genre,
      outline: draft.outline || draftResult.content,
      outlineTitle: draft.title,
      synopsis: draft.synopsis,
      targetReader: project.targetReader,
      language: project.language,
      existingCharacters: buildCharacterContextForTask(project.characters, 'planning'),
      characterSignals: draft.characterSignals,
      preferredCount: getPreferredCharacterCount(project),
      knowledgeBases,
      _onCharactersUpdated: async (rawCharacters: any[]) => {
        const partialCharacters = parseCharacterArray(rawCharacters, new Date().toISOString())
        if (partialCharacters.length > 0) {
          await onIntermediateSave?.({ characters: partialCharacters })
        }
      },
    }

    await characterAgent.execute(charContext, onToken)
    characters = parseGeneratedCharacters('', charContext)

    if (characters.length > 0) {
      await onIntermediateSave?.({ characters })
    }
  } else {
    onProgress?.('Reusing existing characters for blueprint refinement...')
  }

  onProgress?.('Refining story blueprint with the character set...')
  emitPlanningToken(onToken, 'Blueprint refinement')

  const refinedContext: Record<string, any> = {
    theme: project.theme,
    genre: project.genre,
    targetReader: project.targetReader,
    language: project.language,
    style: project.style,
    chapterCount: project.chapterCount,
    constraints: project.constraints,
    customRequirements: project.customRequirements,
    knowledgeBases,
    planningMode: 'refine',
    title: draft.title,
    synopsis: draft.synopsis,
    outline: draft.outline,
    characters: buildCharacterContextForTask(characters.length ? characters : project.characters, 'outlining'),
    characterSignals: draft.characterSignals,
    _onOutlineUpdated: async (outlineData: any) => {
      if (typeof outlineData?.outline === 'string' && outlineData.outline.trim()) {
        await onIntermediateSave?.({ outline: outlineData.outline })
      }
    },
  }

  const refinedResult = await outlineAgent.execute(refinedContext, onToken)
  const refinedOutline = refinedContext._outlineData?.outline || refinedResult.content.trim()

  onProgress?.('Quickly reviewing the blueprint for obvious issues...')
  const reviewContext: Record<string, any> = {
    ...refinedContext,
    planningMode: 'review',
    title: draft.title || refinedContext.title || 'Untitled',
    synopsis: draft.synopsis || refinedContext.synopsis || '',
    outline: refinedOutline,
    characters: buildCharacterContextForTask(characters.length ? characters : project.characters, 'outlining'),
  }
  delete reviewContext._outlineData
  const reviewResult = await outlineAgent.execute(reviewContext)
  const reviewedOutline = reviewContext._outlineData?.outline || reviewResult.content.trim() || refinedOutline

  if (reviewedOutline && reviewedOutline !== refinedOutline) {
    await onIntermediateSave?.({ outline: reviewedOutline })
  }

  return {
    outline: reviewedOutline || refinedOutline,
    characters,
  }
}

export async function runStoryPlanningWorkflow(
  project: StoryProject,
  onToken?: (token: string) => void,
  onProgress?: (message: string) => void,
  onError?: (error: string) => void,
  onIntermediateSave?: (updates: Partial<StoryProject>) => void | Promise<void>
): Promise<{ outline: string; characters: Character[] }> {
  const runtime = preparePlanningRuntime()

  try {
    return await runOutlineFirstStoryPlanningWorkflow(project, runtime, onToken, onProgress, onIntermediateSave)
  } catch (error: any) {
    const message = `Outline-first planning failed: ${error?.message || 'Unknown error'}`
    onError?.(message)
    onProgress?.(message)
    return runLegacyStoryPlanningWorkflow(project, runtime, onToken, onProgress)
  }
}

export async function generateOutline(project: StoryProject) {
  const { outlineAgent } = preparePlanningRuntime()
  const knowledgeBases = getLinkedKnowledgeBases(project)
  const outlineContext: Record<string, any> = {
    theme: project.theme,
    genre: project.genre,
    targetReader: project.targetReader,
    language: project.language,
    style: project.style,
    chapterCount: project.chapterCount,
    constraints: project.constraints,
    customRequirements: project.customRequirements,
    knowledgeBases,
  }
  const outlineResult = await outlineAgent.execute(outlineContext)
  const draft = outlineContext._outlineData || parsePlanningDraft(outlineResult.content)
  const candidateOutline = typeof draft.outline === 'string' ? draft.outline : outlineResult.content

  const reviewContext: Record<string, any> = {
    ...outlineContext,
    planningMode: 'review',
    title: draft.title || 'Untitled',
    synopsis: draft.synopsis || '',
    outline: candidateOutline,
    characters: buildCharacterContextForTask(project.characters, 'outlining'),
  }
  delete reviewContext._outlineData
  const reviewResult = await outlineAgent.execute(reviewContext)

  return reviewContext._outlineData?.outline || reviewResult.content.trim() || candidateOutline
}

export async function generateCharacters(
  project: StoryProject,
  options: { preferredCount?: number; characterRequirements?: string } = {}
) {
  const providerStore = prepareProviderRuntime()
  const characterAgent = getAgent('character')
  const characterModel = providerStore.getAgentModelBinding('character') ?? providerStore.getDefaultModelRefForRole('character')
  if (!characterModel) throw new Error('At least one usable model is required for the character agent.')
  characterAgent.setModel(characterModel, 4096, 0.7, getContextTokens(providerStore, characterModel))

  const knowledgeBases = getLinkedKnowledgeBases(project)

  const charContext: Record<string, any> = {
    theme: project.theme,
    genre: project.genre,
    outline: project.outline,
    targetReader: project.targetReader,
    language: project.language,
    existingCharacters: buildCharacterContextForTask(project.characters, 'planning'),
    preferredCount: Number.isFinite(Number(options.preferredCount))
      ? Math.max(1, Math.min(24, Math.trunc(Number(options.preferredCount))))
      : getPreferredCharacterCount(project),
    characterRequirements: typeof options.characterRequirements === 'string' ? options.characterRequirements.trim() : '',
    knowledgeBases,
  }

  await characterAgent.execute(charContext)
  return parseGeneratedCharacters('', charContext)
}

export async function generateStoryPlan(
  project: StoryProject,
  onToken?: (token: string) => void,
  onProgress?: (message: string) => void,
  onError?: (error: string) => void,
  onIntermediateSave?: (updates: Partial<StoryProject>) => void | Promise<void>
): Promise<{ outline: string; characters: Character[] }> {
  return runStoryPlanningWorkflow(project, onToken, onProgress, onError, onIntermediateSave)
}
