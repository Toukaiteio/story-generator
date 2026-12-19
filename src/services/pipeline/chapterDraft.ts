import type { StoryProject } from '@/types/project'
import type { Chapter } from '@/types/chapter'
import type { StyleReferenceSample } from '@/types/writingStyle'
import type { ProviderModelRef } from '@/types/provider'
import type { ChapterPipeline } from '@/stores/providerHelpers'
import { buildCharacterContextForTask, buildPreviousSummary, buildProjectRelationshipContext } from './context'
import { buildElementContextForChapter } from '@/services/elements'
import { getContextTokens, getCanvasContextForChapter, getLinkedKnowledgeBases, prepareRuntime } from './runtime'
import { sanitizeGeneratedChapterContent } from '@/services/writingFormat'
import { stepInstructionBlock } from '@/services/agent/promptBlocks'
import { buildProjectStylePrompt } from '@/services/writingStyle/skill'
import {
  formatReferenceSamples,
  referenceWordsPerBeat,
  sourceExampleFrom,
} from '@/services/writingStyle/reference'
import { decompileReference } from '@/services/agent/styleDecompiler'
import { beatTargets, parseChapterSource } from '@/services/chapterSource'
import { useProviderStore } from '@/stores/provider'
import { useWritingStyleStore } from '@/stores/writingStyle'

export interface ChapterDraftOptions {
  targetWords?: number
  /** Compile the chapter's saved source again instead of writing a new one. */
  reuseSource?: boolean
  pipeline?: ChapterPipeline
}

interface DraftStage {
  onToken?: (token: string) => void
  onIntermediateChapter?: (chapter: Chapter) => void | Promise<void>
}

interface CompilerStyle {
  guide: string
  samples: StyleReferenceSample[] | undefined
}

function resolveMinWords(options: ChapterDraftOptions): number {
  const requested = Number(options.targetWords)
  if (Number.isFinite(requested) && requested > 0) return Math.trunc(requested)
  return useProviderStore().toolWorkflowSettings.chapterMinWords
}

/** Everything the story already knows about this chapter; shared by the direct writer and the author. */
function briefContext(project: StoryProject, chapterIndex: number, instruction: string | undefined, chapterMinWords: number) {
  const chapter = project.chapters[chapterIndex]
  return {
    chapterOutline: chapter.outline,
    chapterTitle: chapter.title,
    chapterIndex,
    chapterNumber: chapter.index + 1,
    chapterMinWords,
    characters: buildCharacterContextForTask(project.characters, 'writing'),
    relationships: `Relationship query tools are available. Query prior relationship state at chapterIndex ${Math.max(-1, chapter.index - 1)} only for characters whose dynamics matter in this chapter.`,
    previousSummary: buildPreviousSummary(project, chapterIndex),
    elements: buildElementContextForChapter(project.elements, chapter.index),
    canvasContext: getCanvasContextForChapter(project, chapter),
    stepInstruction: stepInstructionBlock(instruction),
    language: project.language,
    style: buildProjectStylePrompt(project),
    project: buildProjectRelationshipContext(project),
    writingFormat: project.writingFormat,
    knowledgeBases: getLinkedKnowledgeBases(project),
  }
}

/** Streams the prose accumulated so far into the chapter without waiting for the run to finish. */
function createDraftSink(project: StoryProject, chapter: Chapter, stage: DraftStage) {
  const sanitize = (text: string) => sanitizeGeneratedChapterContent(text, {
    writingFormat: project.writingFormat,
    writingStyle: project.style,
    chapterTitle: chapter.title,
    chapterNumber: chapter.index + 1,
  })
  const summaryOf = (context: Record<string, any>, fallback: string) => {
    const summary = context.chapterSummary ?? context._chapterSummary
    return typeof summary === 'string' && summary.trim() ? summary.trim() : `${fallback.substring(0, 200)}...`
  }
  let lastSaved = ''

  const save = async (context: Record<string, any>) => {
    const draftContent = sanitize(typeof context._chapterContent === 'string' ? context._chapterContent : '')
    if (!draftContent || draftContent === lastSaved) return
    lastSaved = draftContent
    await stage.onIntermediateChapter?.({
      ...chapter,
      content: draftContent,
      summary: summaryOf(context, draftContent),
      status: 'writing' as const,
    })
  }

  return {
    attach(context: Record<string, any>) {
      context._onChapterDraftUpdate = () => save(context)
    },
    async finish(context: Record<string, any>, fallbackContent: string): Promise<Chapter> {
      await save(context)
      const prose = sanitize(
        typeof context._chapterContent === 'string' && context._chapterContent.trim()
          ? context._chapterContent
          : fallbackContent,
      )
      return {
        ...chapter,
        content: prose,
        proofreadingIssues: [],
        proofreadingIssuesStale: false,
        polishedContent: '',
        summary: summaryOf(context, prose),
        status: 'draft' as const,
      }
    },
  }
}

/**
 * The descriptive guide plus the reference pairs the compiler learns the voice
 * from. A reference that was never decompiled is decompiled here, so a chapter
 * never compiles without its pairs; the result is cached on the library style.
 */
async function resolveCompilerStyle(project: StoryProject, decompilerModel: ProviderModelRef | null): Promise<CompilerStyle> {
  const guide = buildProjectStylePrompt(project)
  const snapshot = project.writingStyleSnapshot
  const styleId = snapshot?.id || project.styleId
  const libraryStyle = styleId && styleId !== 'default'
    ? useWritingStyleStore().getStyleById(styleId)
    : undefined
  const reference = libraryStyle?.reference?.trim() || snapshot?.reference?.trim() || ''

  const cached = (libraryStyle?.samples?.length ? libraryStyle.samples : undefined)
    ?? (snapshot?.samples?.length ? snapshot.samples : undefined)
  if (cached?.length) return { guide, samples: cached }
  if (!reference) return { guide, samples: undefined }

  if (!decompilerModel) throw new Error('No model is available to decompile the style reference. Assign a model to the style decompiler role.')
  const providerStore = useProviderStore()
  const samples = await decompileReference(reference, {
    modelRef: decompilerModel,
    contextTokens: getContextTokens(providerStore, decompilerModel),
    language: project.language,
  })
  if (libraryStyle) useWritingStyleStore().updateStyle(libraryStyle.id, { samples })
  return { guide, samples }
}

/** The source was authored but compiling it failed; the source is still worth keeping. */
export class ChapterCompileError extends Error {
  readonly cause?: unknown

  constructor(message: string, readonly source: string, cause?: unknown) {
    super(message)
    this.name = 'ChapterCompileError'
    this.cause = cause
  }
}

async function authorChapterSource(
  project: StoryProject,
  chapterIndex: number,
  instruction: string | undefined,
  chapterMinWords: number,
  wordsPerBeat: number,
  samples: StyleReferenceSample[] | undefined,
  stage: DraftStage,
): Promise<{ source: string; summary: string }> {
  const { authorAgent } = prepareRuntime()
  const { targetBeats, minBeats } = beatTargets(chapterMinWords, wordsPerBeat)
  const authorContext: Record<string, any> = {
    ...briefContext(project, chapterIndex, instruction, chapterMinWords),
    targetBeats,
    minBeats,
    wordsPerBeat,
    sourceExample: sourceExampleFrom(samples),
  }
  stage.onToken?.('\n[Authoring chapter source]\n')
  await authorAgent.execute(authorContext)
  const source = String(authorContext._chapterSource ?? '').trim()
  if (!source) throw new Error('The chapter author returned no chapter source.')
  return { source, summary: String(authorContext._chapterSummary ?? '').trim() }
}

async function generateDirectDraft(
  project: StoryProject,
  chapterIndex: number,
  instruction: string | undefined,
  options: ChapterDraftOptions,
  stage: DraftStage,
): Promise<Chapter> {
  const { writerAgent } = prepareRuntime()
  const writerContext: Record<string, any> = briefContext(project, chapterIndex, instruction, resolveMinWords(options))
  const sink = createDraftSink(project, project.chapters[chapterIndex], stage)
  sink.attach(writerContext)
  const result = await writerAgent.execute(writerContext, stage.onToken)
  return sink.finish(writerContext, result.content)
}

async function generateCompiledDraft(
  project: StoryProject,
  chapterIndex: number,
  instruction: string | undefined,
  options: ChapterDraftOptions,
  stage: DraftStage,
): Promise<Chapter> {
  const { decompilerModel, compilerAgent } = prepareRuntime()
  const chapter = project.chapters[chapterIndex]
  const chapterMinWords = resolveMinWords(options)
  const style = await resolveCompilerStyle(project, decompilerModel)
  const wordsPerBeat = referenceWordsPerBeat(style.samples)

  const saved = options.reuseSource ? chapter.source?.trim() : ''
  const authored = saved
    ? { source: saved, summary: chapter.summary }
    : await authorChapterSource(project, chapterIndex, instruction, chapterMinWords, wordsPerBeat, style.samples, stage)
  const beatCount = parseChapterSource(authored.source).beats.length

  const compilerContext: Record<string, any> = {
    chapterSummary: authored.summary,
    chapterTitle: chapter.title,
    chapterIndex,
    chapterNumber: chapter.index + 1,
    chapterMinWords,
    chapterSource: authored.source,
    chapterBeatCount: beatCount,
    wordsPerBeat,
    characters: buildCharacterContextForTask(project.characters, 'proofreading'),
    canvasContext: getCanvasContextForChapter(project, chapter),
    stepInstruction: stepInstructionBlock(instruction),
    language: project.language,
    style: style.guide,
    styleReference: formatReferenceSamples(style.samples, project.language),
    referenceSamples: style.samples?.map(sample => sample.text),
    writingFormat: project.writingFormat,
  }
  stage.onToken?.(`\n[Compiling chapter source: ${beatCount} beats]\n`)
  const sink = createDraftSink(project, chapter, stage)
  sink.attach(compilerContext)
  const compiled = compilerAgent.execute(compilerContext, stage.onToken).catch((error: any) => {
    if (saved || error?.name === 'AbortError') throw error
    throw new ChapterCompileError(error?.message || 'unknown error', authored.source, error)
  })
  return { ...await sink.finish(compilerContext, (await compiled).content), source: authored.source }
}

/** Writes one chapter's prose from its plan and returns the chapter with the draft in place. */
export async function generateChapterDraft(
  project: StoryProject,
  chapterIndex: number,
  onToken?: (token: string) => void,
  onIntermediateChapter?: (chapter: Chapter) => void | Promise<void>,
  instruction?: string,
  options: ChapterDraftOptions = {},
): Promise<Chapter> {
  const chapter = project.chapters[chapterIndex]
  if (!chapter) throw new Error(`Chapter at position ${chapterIndex + 1} not found`)
  const pipeline = options.pipeline ?? useProviderStore().toolWorkflowSettings.chapterPipeline
  const stage: DraftStage = { onToken, onIntermediateChapter }
  return pipeline === 'direct'
    ? generateDirectDraft(project, chapterIndex, instruction, options, stage)
    : generateCompiledDraft(project, chapterIndex, instruction, options, stage)
}
