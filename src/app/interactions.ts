import type { SelectionAction, SelectionContext } from './selectionActions'
import { useStoryProject, useModelCatalog } from './data'
import { useStoryEngine } from './engine'
import { providerManager } from '@/services/provider'
import { runAgentLoop, runStructuredLoop } from '@/services/agent/loop'
import { runInlineAgentTurn, type InlineAgentTurnResult } from '@/services/agent/inlineSession'
import { getCreateElementTool, handleCreateElementToolCall } from '@/services/agent/elementTool'
import type { ToolCall } from '@/services/provider/tools'
import { buildElementContextForChapter } from '@/services/elements'
import { buildCharacterContextForTask, buildPreviousSummary } from '@/services/pipeline/context'
import { getCanvasContextForChapter } from '@/services/pipeline/runtime'
import { stepInstructionBlock } from '@/services/agent/promptBlocks'
import { buildProjectStylePrompt } from '@/services/writingStyle/skill'
import {
  auditHumanText,
  chunkForHumanize,
  formatAuditForPrompt,
  type HumanizerAudit,
} from '@/services/humanizer'
import { getUsableAgentModelRef } from '@/stores/generation/helpers'
import { generateId } from '@/lib/id'
import type { ElementStateProposal } from '@/types/element'
import type { Chapter, ChapterOutline } from '@/types/chapter'
import type { StoryProject } from '@/types/project'
import type { AgentType } from '@/types/agent'
import { SELECTION_DIRECTIVES, EDITOR_SYSTEM } from './selectionActions'
import { createElementActions } from './elementActions'
import { resolveModel } from './modelResolver'
import { isOpenEndedLength, plannedChapterCount } from '@/services/storyLength'
import { countWords } from './textTools'
export type { SelectionAction, SelectionContext } from './selectionActions'

export interface ChapterPlanDraft {
  title: string
  outline: ChapterOutline
}

export interface StorySeedDraft {
  name: string
  theme: string
  genre: string
  targetReader: string
  chapterCount: number
  outline: string
  /** One planned chapter per outline entry, created as real chapters on accept. */
  chapters: Array<{
    title: string
    objective: string
  }>
  characters: Array<{
    name: string
    role: string
    personality: string[]
    appearance: string
    motivation: string
    goals: string
    conflicts: string
  }>
}

function buildStudioContext(project: StoryProject, chapterIndex: number): string[] {
  const style = buildProjectStylePrompt(project)
  const chapter = project.chapters[chapterIndex]
  const blocks = [
    `Project: ${project.name}. Genre: ${project.genre}. Reader: ${project.targetReader}. Language: ${project.language}. ${
      isOpenEndedLength(project)
        ? 'Length: open-ended, the story ends when its arc resolves.'
        : `Length: ${plannedChapterCount(project)} chapters planned, ${project.chapters.length} written.`
    }`,
    project.outline ? `Story outline:\n${project.outline}` : '',
    style ? `Writing style:\n${style.slice(0, 6000)}` : '',
    `Characters:\n${buildCharacterContextForTask(project.characters, 'writing')}`,
    buildElementContextForChapter(project.elements, chapterIndex),
    buildPreviousSummary(project, chapterIndex),
    chapter ? getCanvasContextForChapter(project, chapter) : '',
  ]
  return blocks.filter(Boolean)
}

export function useStudioActions() {
  const projectStore = useStoryProject()

  function requireProject(projectId?: string): StoryProject {
    const project = projectId
      ? projectStore.getProjectById(projectId)
      : projectStore.activeProject
    if (!project) throw new Error('No active project.')
    return project
  }

  const elementActions = createElementActions(requireProject)

  /** Lets ad-hoc rewrite loops register new concepts through the same store path as the workflow tool. */
  function conceptCreationTools(chapterIndex: number) {
    return {
      tools: [getCreateElementTool()],
      executeTool: (toolCall: ToolCall) =>
        handleCreateElementToolCall(toolCall, requireProject().id, chapterIndex),
    }
  }

  async function improveSelection(
    action: SelectionAction,
    selection: string,
    context: SelectionContext,
    options: { instruction?: string; onToken?: (token: string) => void; signal?: AbortSignal } = {},
  ): Promise<string> {
    const project = requireProject()
    const { modelRef, contextTokens } = resolveModel('editingAI')
    const directive = action === 'custom'
      ? options.instruction?.trim()
      : SELECTION_DIRECTIVES[action]
    if (!directive) throw new Error('No instruction given.')

    const result = await runAgentLoop(
      {
        modelRef,
        contextTokens,
        ...conceptCreationTools(Math.max(0, context.chapterNumber - 1)),
        system: EDITOR_SYSTEM,
        contextBlocks: buildStudioContext(project, Math.max(0, context.chapterNumber - 1)),
        prompt: [
          `Chapter ${context.chapterNumber}: ${context.chapterTitle}`,
          'Text before the selection (do not rewrite it):',
          context.before || '(chapter start)',
          'Text after the selection (do not rewrite it):',
          context.after || '(chapter end)',
          `Selection to rewrite:\n${selection}`,
          directive,
        ].join('\n\n'),
        temperature: 0.6,
        maxTokens: 3072,
        signal: options.signal,
      },
      { onToken: options.onToken },
    )
    return result.content.trim()
  }

  async function continueChapter(
    chapterId: string,
    options: {
      onToken?: (token: string) => void
      onReasoningToken?: (token: string) => void
      onReset?: () => void
      signal?: AbortSignal
    } = {},
  ): Promise<string> {
    const project = requireProject()
    const chapterIndex = project.chapters.findIndex(item => item.id === chapterId)
    const chapter = project.chapters[chapterIndex]
    if (!chapter) throw new Error('Chapter not found.')
    const { modelRef, contextTokens, maxTokens: modelMaxTokens } = resolveModel('writer')
    const system = 'You are the author writing this novel. Continue the chapter seamlessly from the anchor. Return only story prose that directly continues the last sentence. Match the established voice, tense, and person. Do not repeat the anchor, add headings, or summarize.'
    const contextBlocks = buildStudioContext(project, chapterIndex)
    const maxTokens = modelMaxTokens ?? 64000

    const runOnce = async (anchor: string, reminder?: string): Promise<string> => {
      const result = await runAgentLoop(
        {
          modelRef,
          contextTokens,
          ...conceptCreationTools(chapterIndex),
          system,
          contextBlocks,
          prompt: [
            `Chapter ${chapter.index + 1}: ${chapter.title}`,
            chapter.outline.objective ? `Chapter goal: ${chapter.outline.objective}` : '',
            reminder ?? '',
            'Chapter so far (anchor):\n' + (anchor || '(empty — begin the chapter from its outline)'),
          ].filter(Boolean).join('\n\n'),
          temperature: 0.8,
          maxTokens,
          signal: options.signal,
        },
        { onToken: options.onToken, onReasoningToken: options.onReasoningToken },
      )
      return result.content.trim()
    }

    const baseAnchor = chapter.content.trim().slice(-1500)
    const MAX_RETRIES = 2
    let draft = ''
    let lastError: unknown = null

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      if (options.signal?.aborted) break
      if (attempt > 0) options.onReset?.()
      try {
        const reminder = attempt > 0
          ? 'Output the story continuation prose directly now. Do not spend the whole budget reasoning.'
          : undefined
        draft = await runOnce(baseAnchor, reminder)
        lastError = null
        if (draft) break
      } catch (error: any) {
        if (error?.name === 'AbortError' || options.signal?.aborted) throw error
        lastError = error
      }
    }

    if (!draft && lastError) throw lastError
    if (!draft || options.signal?.aborted) return draft

    // If the continuation stopped mid-sentence, run one seamless follow-up pass.
    const endsCleanly = /[。！？…”’」』》.!?"'…—]\s*$/.test(draft)
    if (!endsCleanly) {
      const combinedAnchor = `${baseAnchor}\n${draft}`.slice(-1500)
      try {
        const tail = await runOnce(
          combinedAnchor,
          'Your previous continuation stopped mid-sentence. Finish the scene cleanly starting right after the last character.',
        )
        if (tail) draft = `${draft}${tail}`
      } catch (error: any) {
        if (error?.name === 'AbortError' || options.signal?.aborted) throw error
      }
    }

    return draft
  }

  async function humanizeText(
    text: string,
    options: {
      chapterId?: string
      voiceSample?: string
      maxPasses?: number
      onToken?: (token: string) => void
      signal?: AbortSignal
    } = {},
  ): Promise<{ text: string; audit: HumanizerAudit }> {
    const project = requireProject()
    const chapterIndex = options.chapterId
      ? project.chapters.findIndex(item => item.id === options.chapterId)
      : Math.max(0, project.chapters.length - 1)
    const { modelRef, contextTokens } = resolveModel('polisher')
    const voiceSample = (options.voiceSample ?? text).slice(0, 900)
    const maxPasses = options.maxPasses ?? 2

    let current = text.trim()
    let audit = auditHumanText(current)

    for (let pass = 0; pass < maxPasses; pass++) {
      const findings = formatAuditForPrompt(audit)
      if (!findings && pass > 0) break
      const result = await runAgentLoop({
        modelRef,
        contextTokens,
        system: 'You are a line editor. Rewrite the prose to remove the listed AI-writing tells. Return only the rewritten prose, with no commentary, labels, or quotation marks around the result.',
        contextBlocks: [
          ...buildStudioContext(project, Math.max(0, chapterIndex)),
          `Voice sample to match (rhythm, diction, punctuation):\n${voiceSample}`,
        ],
        prompt: [
          findings || 'Remove any remaining AI-writing tells.',
          'Text to rewrite:',
          current,
          'Keep every fact, story beat, and character voice. Do not shorten the scene or add new events.',
        ].join('\n\n'),
        temperature: 0.5,
        maxTokens: 64000,
        signal: options.signal,
        language: project.language,
      }, { onToken: options.onToken })
      current = result.content.trim()
      audit = auditHumanText(current)
      if (!audit.blocking) break
    }

    return { text: current, audit }
  }

  async function humanizeChapter(
    chapterId: string,
    options: { onProgress?: (done: number, total: number) => void; signal?: AbortSignal } = {},
  ): Promise<{ text: string; audit: HumanizerAudit }> {
    const project = requireProject()
    const chapter = project.chapters.find(item => item.id === chapterId)
    if (!chapter?.content.trim()) throw new Error('Chapter has no content to humanize.')

    const chunks = chunkForHumanize(chapter.content)
    const parts: string[] = []
    for (let index = 0; index < chunks.length; index++) {
      options.onProgress?.(index, chunks.length)
      const result = await humanizeText(chunks[index], {
        chapterId,
        voiceSample: chapter.content,
        maxPasses: 1,
        signal: options.signal,
      })
      parts.push(result.text)
    }
    options.onProgress?.(chunks.length, chunks.length)

    const text = parts.join('\n\n')
    return { text, audit: auditHumanText(text) }
  }

  async function recap(projectId?: string, chapterId?: string): Promise<string> {
    const project = requireProject(projectId)
    const chapterIndex = chapterId
      ? project.chapters.findIndex(item => item.id === chapterId)
      : project.chapters.length - 1
    const { modelRef, contextTokens } = resolveModel('editingAI')
    const result = await runAgentLoop({
      modelRef,
      contextTokens,
      system: 'You brief the author, not the reader. Summarize the story so far in plain prose: where the plot stands, what each main character wants right now, open promises and unresolved threads, and the immediate situation at the end of the latest chapter. At most 150 words. No headings.',
      contextBlocks: buildStudioContext(project, Math.max(0, chapterIndex)),
      prompt: `Brief me as of the end of chapter ${(chapterIndex >= 0 ? chapterIndex : project.chapters.length - 1) + 1}.`,
      temperature: 0.4,
      maxTokens: 4096,
    })
    return result.content.trim()
  }

  async function proposeChapterPlan(
    options: { chapterId?: string; afterChapterId?: string; instruction?: string } = {},
  ): Promise<ChapterPlanDraft> {
    const project = requireProject()
    const target = options.chapterId
      ? project.chapters.find(item => item.id === options.chapterId) ?? null
      : null
    const anchorIndex = target
      ? target.index - 1
      : options.afterChapterId
        ? project.chapters.findIndex(item => item.id === options.afterChapterId)
        : project.chapters.length - 1
    const anchor = anchorIndex >= 0 ? project.chapters[anchorIndex] : null
    const nextIndex = target ? target.index : (anchor?.index ?? -1) + 1
    const { modelRef, contextTokens } = resolveModel('chapterPlanner')

    const payload = await runStructuredLoop({
      modelRef,
      contextTokens,
      system: `You are a story architect. Propose a chapter plan that follows the outline and the current state of the world. Write every field in ${project.language || 'the project language'}. Respond with JSON only: {"title":"...","outline":{"objective":"...","conflict":"...","keyEvents":["..."],"characterActions":["..."],"infoReveals":["..."],"endingHook":"..."}}. keyEvents: 3-5 concrete beats. characterActions: what each involved character does. infoReveals: what the reader learns. endingHook: the pull into the next chapter.`,
      contextBlocks: [
        `Story outline:\n${project.outline || '(none yet)'}`,
        `Characters:\n${buildCharacterContextForTask(project.characters, 'outlining')}`,
        buildElementContextForChapter(project.elements, nextIndex),
        target ? getCanvasContextForChapter(project, target) : '',
        stepInstructionBlock(options.instruction),
        anchor?.summary ? `Previous chapter summary (ch ${anchor.index + 1}): ${anchor.summary}` : '',
        anchor ? `Previous chapter plan: ${JSON.stringify(anchor.outline)}` : '',
        target?.summary ? `Current chapter summary: ${target.summary}` : '',
        target ? `Current plan to rework: ${JSON.stringify(target.outline)}` : '',
      ].filter(Boolean),
      prompt: target
        ? `Rework the plan for chapter ${target.index + 1}.`
        : isOpenEndedLength(project)
          ? `Propose chapter ${nextIndex + 1}. This story has no fixed length, so plan the chapter on its own merits and end it on a hook that could carry forward or close the book.`
          : `Propose chapter ${nextIndex + 1} of ${plannedChapterCount(project)}.`,
      temperature: 0.7,
      maxTokens: 64000,
    })

    return {
      title: String(payload.title ?? `Chapter ${nextIndex + 1}`).trim(),
      outline: {
        objective: String(payload.outline?.objective ?? '').trim(),
        conflict: String(payload.outline?.conflict ?? '').trim(),
        keyEvents: (Array.isArray(payload.outline?.keyEvents) ? payload.outline.keyEvents : []).map(String),
        characterActions: (Array.isArray(payload.outline?.characterActions) ? payload.outline.characterActions : []).map(String),
        infoReveals: (Array.isArray(payload.outline?.infoReveals) ? payload.outline.infoReveals : []).map(String),
        endingHook: String(payload.outline?.endingHook ?? '').trim(),
      },
    }
  }

  async function applyChapterPlan(chapterId: string, draft: ChapterPlanDraft): Promise<void> {
    const project = requireProject()
    const chapters = project.chapters.map(item => item.id === chapterId
      ? {
          ...item,
          title: draft.title.trim() || item.title,
          outline: draft.outline,
          updatedAt: new Date().toISOString(),
        }
      : item)
    await projectStore.updateProject(project.id, { chapters })
  }

  async function acceptChapterPlan(draft: ChapterPlanDraft): Promise<void> {
    const project = requireProject()
    const now = new Date().toISOString()
    const chapter = {
      id: generateId(),
      index: project.chapters.length,
      title: draft.title || `Chapter ${project.chapters.length + 1}`,
      outline: draft.outline,
      content: '',
      proofreadingIssues: [],
      contentVersions: [],
      polishedContent: '',
      status: 'outline' as const,
      summary: '',
      characterStateUpdates: {},
      createdAt: now,
      updatedAt: now,
    }
    await projectStore.updateProject(project.id, {
      chapters: [...project.chapters, chapter],
    })
  }

  async function createBlankChapter(options: { title?: string } = {}): Promise<Chapter> {
    const project = requireProject()
    const now = new Date().toISOString()
    const nextIndex = project.chapters.reduce((max, item) => Math.max(max, item.index), -1) + 1
    const chapter: Chapter = {
      id: generateId(),
      index: nextIndex,
      title: options.title?.trim() || `Chapter ${nextIndex + 1}`,
      outline: {
        objective: '',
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
    }
    await projectStore.updateProject(project.id, {
      chapters: [...project.chapters, chapter],
    })
    return chapter
  }

  async function askCopilot(
    prompt: string,
    options: {
      history?: Array<{ role: 'user' | 'assistant'; content: string }>
      chapterId?: string | null
      onToken?: (token: string) => void
      signal?: AbortSignal
    } = {},
  ): Promise<string> {
    const project = requireProject()
    const chapterIndex = options.chapterId
      ? project.chapters.findIndex(item => item.id === options.chapterId)
      : Math.max(0, project.chapters.length - 1)
    const { modelRef, contextTokens } = resolveModel('editingAI')
    const result = await runAgentLoop(
      {
        modelRef,
        contextTokens,
        system: 'You are the author’s writing partner. Answer briefly and concretely about this story. When asked to change the story, propose the smallest concrete change. No preamble.',
        contextBlocks: buildStudioContext(project, chapterIndex),
        history: options.history,
        prompt,
        temperature: 0.7,
        maxTokens: 64000,
        signal: options.signal,
      },
      { onToken: options.onToken },
    )
    return result.content.trim()
  }

  async function proofreadChapter(chapterId: string, instruction = ''): Promise<void> {
    const project = requireProject()
    const chapter = project.chapters.find(item => item.id === chapterId)
    if (!chapter) throw new Error('Chapter not found.')
    const engine = useStoryEngine()
    engine.beginTask('proofreading', `Proofreading ${chapter.title}`, chapter.index)
    try {
      const prompt = [
        'The application has already selected the chapter. Proofread only this chapter.',
        `Chapter ${chapter.index + 1}: ${chapter.title}`,
        `Language: ${project.language}`,
        `Format: ${project.writingFormat}`,
        chapter.outline.objective ? `Chapter plan: ${JSON.stringify(chapter.outline)}` : '',
        `Compact characters:\n${buildCharacterContextForTask(project.characters, 'proofreading')}`,
        buildPreviousSummary(project, chapter.index),
        getCanvasContextForChapter(project, chapter),
      ].filter(Boolean).join('\n\n')
      const issues = await engine.proofreadContent(prompt, chapter.content, project.id)
      await engine.saveProofreadingIssues(project.id, chapter.id, issues, chapter.content)
    } finally {
      engine.finishTask()
    }
  }

  /**
   * Returns polished text without persisting it. Every polish entry point opens
   * a diff review; only an explicit accept writes the chapter.
   */
  async function polishChapter(chapterId: string, instruction = ''): Promise<string> {
    const project = requireProject()
    const chapter = project.chapters.find(item => item.id === chapterId)
    if (!chapter) throw new Error('Chapter not found.')
    const engine = useStoryEngine()
    return engine.polishChapterPreview(project.id, chapterId, chapter.proofreadingIssues, instruction)
  }

  /**
   * Inline Ctrl+I turn against the persistent inline agent session. Context is
   * disclosed progressively through tools; the session owns the stable prefix,
   * the transcript, and the 8-hour idle window.
   */
  async function inlineAgentTurn(
    payload: {
      targetId?: string
      directive: string
      original: string
      text: string
      range: { start: number; end: number }
      chapterNumber: number
      chapterTitle: string
    },
    options: {
      onToken?: (token: string) => void
      onReasoningToken?: (token: string) => void
      onReset?: () => void
      signal?: AbortSignal
    } = {},
  ): Promise<InlineAgentTurnResult> {
    const directive = payload.directive.trim()
    if (!directive) throw new Error('No instruction given.')
    const project = requireProject()
    const isStoryBible = payload.targetId === 'story-bible' || payload.chapterNumber <= 0
    const chapterIndex = isStoryBible ? 0 : Math.max(0, payload.chapterNumber - 1)
    const chapter = isStoryBible ? undefined : project.chapters[chapterIndex]
    const { modelRef, contextTokens, maxTokens: modelMaxTokens } = resolveModel('editingAI')
    const baseRequest = {
      facts: {
        projectId: project.id,
        chapterId: isStoryBible ? 'story-bible' : (chapter?.id ?? `chapter-${chapterIndex}`),
        name: project.name,
        genre: project.genre,
        targetReader: project.targetReader,
        language: project.language,
      },
      snapshot: {
        chapterNumber: isStoryBible ? 0 : payload.chapterNumber,
        chapterTitle: payload.chapterTitle,
        text: payload.text,
        range: payload.range,
        original: payload.original,
      },
      data: {
        storyFacts: () => [
          project.outline ? `Story outline:\n${project.outline}` : '',
          project.theme ? `Theme: ${project.theme}` : '',
        ].filter(Boolean).join('\n\n'),
        characters: () => buildCharacterContextForTask(project.characters, 'writing'),
        styleGuide: () => buildProjectStylePrompt(project),
        chapterContext: () => isStoryBible
          ? [
              project.summary ? `Story summary: ${project.summary}` : '',
              buildElementContextForChapter(project.elements, Math.max(0, project.chapters.length - 1)),
            ].filter(Boolean).join('\n\n')
          : [
              chapter?.outline.objective ? `Chapter objective: ${chapter.outline.objective}` : '',
              buildPreviousSummary(project, chapterIndex),
              buildElementContextForChapter(project.elements, chapterIndex),
              chapter ? getCanvasContextForChapter(project, chapter) : '',
            ].filter(Boolean).join('\n\n'),
        chapterBriefs: () => project.chapters
          .slice()
          .sort((a, b) => a.index - b.index)
          .map(item => ({
            number: item.index + 1,
            title: item.title,
            words: countWords(item.content || item.polishedContent),
            brief: (item.outline.objective || item.summary || '').slice(0, 140),
          })),
        chapterContent: (chapterNumber: number) => {
          const item = project.chapters[chapterNumber - 1]
          return item ? (item.content || item.polishedContent) : null
        },
        projectMeta: () => [
          `Name: ${project.name}`,
          `Genre: ${project.genre || '(unset)'}`,
          `Target reader: ${project.targetReader || '(unset)'}`,
          `Language: ${project.language || '(unset)'}`,
          project.theme ? `Theme: ${project.theme}` : '',
          `Chapters: ${project.chapters.length}${
            isOpenEndedLength(project) ? ' (open-ended length)' : ` of ${plannedChapterCount(project)}`
          }`,
        ].filter(Boolean).join('\n'),
      },
      modelRef,
      maxTokens: modelMaxTokens ?? 64000,
      contextTokens,
      signal: options.signal,
      onToken: options.onToken,
      onReasoningToken: options.onReasoningToken,
    }

    const MAX_RETRIES = 2
    let lastResult: InlineAgentTurnResult | null = null
    let lastError: unknown = null

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      if (options.signal?.aborted) break
      if (attempt > 0) options.onReset?.()
      try {
        const turnDirective = attempt > 0
          ? `${directive}\n\nReturn the requested text directly now. Do not spend the whole budget reasoning.`
          : directive
        const result = await runInlineAgentTurn({ ...baseRequest, directive: turnDirective })
        lastResult = result
        lastError = null
        if (result.text.trim()) return result
      } catch (error: any) {
        if (error?.name === 'AbortError' || options.signal?.aborted) throw error
        lastError = error
      }
    }

    if (!lastResult?.text.trim() && lastError) throw lastError
    return lastResult ?? { text: '', compacted: false, savedTokens: 0 }
  }

  /** Runs the saved proofreading issues through the polisher and returns the text. */
  async function polishSelection(
    original: string,
    context: SelectionContext,
    options: { instruction?: string; signal?: AbortSignal } = {},
  ): Promise<string> {
    return improveSelection('custom', original, context, options)
  }

  async function expandStoryOutline(
    options: { seed?: string; signal?: AbortSignal } = {},
  ): Promise<string> {
    const project = requireProject()
    const { modelRef, contextTokens } = resolveModel('outline')
    const payload = await runStructuredLoop({
      modelRef,
      contextTokens,
      system: `You are a story architect. Expand the project premise into a compact story blueprint at the story level, never chapter-by-chapter. Respond with JSON only: {"outline":"..."}. Cover premise, central conflict and stakes, the major turning points of the full arc, character functions, and thematic direction. 120-260 words. Write in the project language.`,
      contextBlocks: [
        `Project: ${project.name}. Genre: ${project.genre}. Reader: ${project.targetReader}. Language: ${project.language}.`,
        project.theme ? `Theme: ${project.theme}` : '',
        buildCharacterContextForTask(project.characters, 'outlining'),
        options.seed?.trim() ? `Existing outline draft:\n${options.seed.trim()}` : '',
      ].filter(Boolean),
      prompt: options.seed?.trim()
        ? 'Expand and tighten this outline into the story blueprint.'
        : 'Write the story blueprint from the project premise.',
      temperature: 0.7,
      maxTokens: 64000,
      signal: options.signal,
    })
    const outline = String(payload.outline ?? '').trim()
    if (!outline) throw new Error('The outline agent returned no outline.')
    return outline
  }

  async function draftStorySeed(
    idea: string,
    options: {
      language?: string
      /** 0 plans an open-ended story: an arc plus the chapters that start it. */
      targetChapters?: number
      onToken?: (token: string) => void
      signal?: AbortSignal
    } = {},
  ): Promise<StorySeedDraft> {
    const requested = Number(options.targetChapters)
    const targetChapters = Number.isFinite(requested) ? Math.max(0, Math.min(99, Math.trunc(requested))) : 12
    const plannedChapters = targetChapters || 5
    const lengthPlan = targetChapters
      ? `Plan exactly ${targetChapters} chapters: "chapterCount" must be exactly ${targetChapters}, the "chapters" array must contain exactly ${targetChapters} entries in reading order (one-line title plus one-sentence objective each), and the outline must cover every one of those chapters in order.`
      : `The story has no fixed length: "chapterCount" must be 0, the "chapters" array must contain exactly ${plannedChapters} entries in reading order (one-line title plus one-sentence objective each) covering the opening, and the outline must describe the whole arc in acts so later chapters can be planned while writing.`
    const { modelRef, contextTokens } = resolveModel('storyPlanner')
    const payload = await runStructuredLoop({
      modelRef,
      contextTokens,
      system: `You are a story architect. Expand a seed idea into a novel blueprint. Respond with JSON only: {"name","theme","genre","targetReader","chapterCount","outline","chapters":[{"title","objective"}],"characters":[{"name","role":"protagonist|antagonist|supporting|minor","personality":[],"appearance","motivation","goals","conflicts"}]}. ${lengthPlan} The outline is the complete chapter-by-chapter master outline as plain text. 4-8 characters. Never invent real-world brands or real people.`,
      contextBlocks: options.language ? [`Language: ${options.language}`] : [],
      prompt: `Seed idea: ${idea}`,
      temperature: 0.8,
      maxTokens: 16384,
      signal: options.signal,
    }, { onToken: options.onToken })

    const chapterCount = targetChapters
      ? Math.max(1, Math.min(99, Number(payload.chapterCount) || targetChapters))
      : 0
    const chapters = Array.isArray(payload.chapters)
      ? payload.chapters.slice(0, targetChapters || plannedChapters).map((item: any, index: number) => ({
          title: String(item?.title ?? '').trim(),
          objective: String(item?.objective ?? '').trim(),
        }))
      : []
    while (chapters.length < plannedChapters) {
      chapters.push({ title: `Chapter ${chapters.length + 1}`, objective: '' })
    }

    return {
      name: String(payload.name ?? '').trim(),
      theme: String(payload.theme ?? '').trim(),
      genre: String(payload.genre ?? '').trim(),
      targetReader: String(payload.targetReader ?? '').trim(),
      chapterCount,
      outline: String(payload.outline ?? '').trim(),
      chapters,
      characters: Array.isArray(payload.characters)
        ? payload.characters.map((item: any) => ({
            name: String(item?.name ?? '').trim(),
            role: ['protagonist', 'antagonist', 'supporting', 'minor'].includes(item?.role) ? item.role : 'supporting',
            personality: Array.isArray(item?.personality) ? item.personality.map(String) : [],
            appearance: String(item?.appearance ?? '').trim(),
            motivation: String(item?.motivation ?? '').trim(),
            goals: String(item?.goals ?? '').trim(),
            conflicts: String(item?.conflicts ?? '').trim(),
          }))
        : [],
    }
  }

  return {
    improveSelection,
    humanizeText,
    humanizeChapter,
    continueChapter,
    recap,
    askCopilot,
    proposeChapterPlan,
    acceptChapterPlan,
    applyChapterPlan,
    createBlankChapter,
    proofreadChapter,
    polishChapter,
    inlineAgentTurn,
    polishSelection,
    ...elementActions,
    draftStorySeed,
    expandStoryOutline,
  }
}

export type StudioActions = ReturnType<typeof useStudioActions>
