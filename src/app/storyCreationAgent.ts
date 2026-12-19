import type { ChatMessage, ProviderModelRef } from '@/types/provider'
import type { ToolCall, ToolResult } from '@/services/provider/tools'
import type { ToolDefinition } from '@/services/provider/tools'
import type { PiToolStatus } from '@/services/agent/piRuntime'
import { runAgentLoop, type LoopCallbacks } from '@/services/agent/loop'
import { ASK_USER_TOOL_NAME, getAskUserTool, readAskUserDraft } from '@/services/agent/askUserTool'
import { WRITING_STYLE_PARAMETERS, readWritingStyleProposalDraft } from '@/services/agent/studioAgentTools'
import { toolCancelled, toolFailure, toolSuccess } from '@/services/agent/toolFeedback'
import type { StorySeedDraft } from './interactions'
import { createStoryFromSeed } from './storyCreation'
import { useStudioActions } from './interactions'
import { useWritingStyleLibrary } from './data'
import { resolveModel } from './modelResolver'
import type { StoryProject } from '@/types/project'

const CREATE_TOOL_NAME = 'create_story'
const CREATE_STYLE_TOOL_NAME = 'create_writing_style'

const CREATION_SYSTEM = [
  'You are a story architect helping the user start a new novel.',
  'You own the story settings: language, chapter count, and writing style. Read them out of the user’s own words — the language they write in, the length they imply, and any author or tone they name as the style directive.',
  'When the user pastes reference text to imitate, call create_writing_style first with the passage itself in reference plus a name, and pass its returned styleId to create_story. The passage is decompiled automatically so chapters compile in that voice.',
  'Ask with ask_user only about a setting the request genuinely leaves open and that would change the book, such as a length the user seems to care about. Phrase the question and its choices in the language the user writes in, include an open-ended choice, and accept their free-text answer. Use ask_user at most a few times, then create the story.',
  'chapterCount 0 means open-ended: the story grows chapter by chapter and stops when its arc resolves. Pass 0 when the user wants to write freely, continue indefinitely, or has no length in mind.',
  'When you have enough direction, call create_story with a concise, concrete premise that captures everything the user said, plus the language, chapterCount, and style you settled on. The tool expands it into the full plan, so never write the outline or chapters yourself.',
  'After the tool succeeds, give a one-sentence confirmation naming the language, length, and style you used. Do not print the blueprint as text.',
].join('\n')

function createStyleTool(): ToolDefinition {
  return {
    name: CREATE_STYLE_TOOL_NAME,
    description: 'Extract and save a new writing style guide from reference text into the library so create_story (or any future book) can bind its styleId.',
    parameters: WRITING_STYLE_PARAMETERS,
  }
}

function createStoryTool(savedStyles: Array<{ id: string; name: string }>): ToolDefinition {
  const styleList = savedStyles.map(style => `${style.id}=${style.name}`).join(', ')
  return {
    name: CREATE_TOOL_NAME,
    description: 'Expand the collected premise into a complete story plan and create the project. Call once, after clarifying the premise.',
    parameters: {
      type: 'object',
      properties: {
        premise: { type: 'string', description: 'A detailed premise combining the user’s idea, genre, tone, and constraints.' },
        language: { type: 'string', description: 'Language of the prose, named the way the user names it, e.g. "中文", "English", "日本語".' },
        chapterCount: { type: 'number', description: 'Planned chapters, 1-99. Pass 0 for open-ended length: chapters are added while writing and the story stops when it resolves.' },
        style: { type: 'string', description: 'Voice directive for the prose in the user’s terms, e.g. "第一人称，短句，克制的硬汉腔". Empty means the default voice.' },
        styleId: { type: 'string', description: styleList ? `Optional saved style to bind instead of writing a directive. Saved styles: ${styleList}.` : 'No saved styles exist; leave this unset.' },
        customRequirements: { type: 'string', description: 'Concise summary of the user’s explicit preferences, pacing, tone notes, and taboos from the conversation so future turns remember them.' },
        title: { type: 'string', description: 'Optional working title.' },
      },
      required: ['premise', 'language', 'chapterCount'],
    },
  }
}

function readChapterCount(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(0, Math.min(99, Math.trunc(parsed))) : 0
}

export interface CreationQuestion {
  id: string
  question: string
  context: string
  choices: string[]
}

export interface StoryCreationResult {
  project: StoryProject | null
  content: string
}

export interface CreationTurnOptions {
  prompt: string
  history: ChatMessage[]
  /** Used when the agent does not name a language. */
  language: string
  format: 'plaintext' | 'markdown'
  modelRef?: ProviderModelRef | null
  signal?: AbortSignal
  onToken?: (token: string) => void
  onReasoningToken?: (token: string) => void
  onToolStatus?: (status: PiToolStatus) => void
  onQuestion?: (question: CreationQuestion) => Promise<string>
}

function withAbort<T>(signal: AbortSignal | undefined, work: Promise<T>): Promise<T> {
  if (!signal) return work
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      const error = new Error('Aborted')
      error.name = 'AbortError'
      reject(error)
      return
    }
    const onAbort = () => {
      const error = new Error('Aborted')
      error.name = 'AbortError'
      reject(error)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    work.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value) },
      error => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

/** Runs a short creation conversation that ends by materializing a new project. */
export async function runStoryCreationAgent(options: CreationTurnOptions): Promise<StoryCreationResult> {
  let created: StoryProject | null = null
  const savedStyles = useWritingStyleLibrary().styles.map(style => ({ id: style.id, name: style.name }))

  const fail = (
    toolCall: ToolCall,
    code: string,
    message: string,
    details: { hint?: string; target?: string; received?: unknown } = {},
  ): ToolResult => ({
    tool_call_id: toolCall.id,
    content: toolFailure(toolCall.name, code, message, details),
  })

  const executeToolInner = async (toolCall: ToolCall): Promise<ToolResult> => {
    const { name } = toolCall
    const args = toolCall.arguments ?? {}
    if (name === ASK_USER_TOOL_NAME) {
      const draft = readAskUserDraft(args)
      if ('error' in draft) {
        return fail(toolCall, 'invalid_arguments', `ask_user received invalid arguments: ${draft.error}.`, {
          hint: 'Provide the question string; context and choices are optional.',
          received: args,
        })
      }
      if (!options.onQuestion) {
        return fail(toolCall, 'tool_unavailable', 'ask_user is not available here, so no question was shown to the user.', {
          hint: 'Proceed only if the missing answer cannot change the premise; otherwise stop and report what you need.',
        })
      }
      const question: CreationQuestion = { id: toolCall.id, ...draft }
      const answer = await withAbort(options.signal, options.onQuestion(question))
      return { tool_call_id: toolCall.id, content: toolSuccess({ answer }) }
    }

    if (name === CREATE_STYLE_TOOL_NAME) {
      const library = useWritingStyleLibrary()
      const draft = readWritingStyleProposalDraft(args, library.styles)
      if ('error' in draft) {
        return fail(toolCall, 'invalid_arguments', `${CREATE_STYLE_TOOL_NAME} received invalid arguments: ${draft.error}.`, {
          hint: 'Provide name and reference prose (or a markdown content guide, plus optional signature, rules, antiPatterns, exemplars).',
          received: args,
        })
      }
      if (draft.styleId === 'default') {
        return { tool_call_id: toolCall.id, content: toolSuccess({ styleId: 'default', name: draft.name }) }
      }
      const existing = draft.styleId ? library.getStyleById(draft.styleId) : undefined
      const savedStyle = existing
        ? existing
        : library.createStyle({
            name: draft.name,
            description: draft.description ?? '',
            content: draft.content,
            source: 'ai-generated',
            tags: draft.tags ?? [],
            ...(draft.skill ? { skill: draft.skill } : {}),
            ...(draft.reference ? { reference: draft.reference } : {}),
          })
      return {
        tool_call_id: toolCall.id,
        content: toolSuccess({ styleId: savedStyle.id, name: savedStyle.name }),
      }
    }

    if (name === CREATE_TOOL_NAME) {
      const premise = typeof args.premise === 'string' ? args.premise.trim() : ''
      if (!premise) {
        return fail(toolCall, 'invalid_arguments', 'create_story requires a non-empty premise describing the story to build.', {
          hint: 'Pass the genre, premise, tone, and constraints the user gave you.',
        })
      }
      try {
        const language = typeof args.language === 'string' && args.language.trim()
          ? args.language.trim()
          : options.language
        const chapterCount = readChapterCount(args.chapterCount)
        const styleNote = typeof args.style === 'string' ? args.style.trim() : ''
        const customRequirements = typeof args.customRequirements === 'string' ? args.customRequirements.trim() : ''
        const styleId = typeof args.styleId === 'string' && useWritingStyleLibrary().getStyleById(args.styleId)
          ? String(args.styleId)
          : 'default'
        const actions = useStudioActions()
        const seed: StorySeedDraft = await withAbort(options.signal, actions.draftStorySeed(premise, {
          language,
          targetChapters: chapterCount,
        }))
        if (typeof args.title === 'string' && args.title.trim()) seed.name = args.title.trim()
        created = await withAbort(
          options.signal,
          createStoryFromSeed(seed, {
            language,
            format: options.format,
            styleId,
            styleNote,
            customRequirements,
          }),
        )
        return {
          tool_call_id: toolCall.id,
          content: toolSuccess({
            projectId: created.id,
            name: created.name,
            language,
            chapterCount,
            styleId,
            chapterPlan: seed.chapters.length,
          }),
        }
      } catch (error: any) {
        if (error?.name === 'AbortError' || options.signal?.aborted) throw error
        return fail(toolCall, 'creation_failed', `create_story failed while building the project: ${error?.message || 'unknown error'}`, {
          hint: 'No project was created. Retry once only if the cause looks transient; otherwise report this failure to the user.',
        })
      }
    }

    return fail(toolCall, 'unsupported_tool', `Tool "${name}" is not available in this conversation.`, {
      hint: 'Use only the tools listed in the tool definitions.',
    })
  }

  const executeTool = async (toolCall: ToolCall): Promise<ToolResult> => {
    try {
      return await executeToolInner(toolCall)
    } catch (error: any) {
      if (error?.name === 'AbortError' || options.signal?.aborted) {
        return {
          tool_call_id: toolCall.id,
          content: toolCancelled(toolCall.name, `The user stopped the run during ${toolCall.name}. The operation was interrupted; no project was created.`),
          cancelled: true,
        }
      }
      return fail(toolCall, 'tool_crashed', `Tool ${toolCall.name} crashed with an unexpected error: ${error?.message || String(error)}`, {
        hint: 'No project was created. Retry once if the cause looks transient; otherwise report this failure to the user.',
      })
    }
  }

  const callbacks: LoopCallbacks = {}
  if (options.onToken) callbacks.onToken = options.onToken
  if (options.onReasoningToken) callbacks.onReasoningToken = options.onReasoningToken
  if (options.onToolStatus) callbacks.onToolStatus = options.onToolStatus

  const { modelRef, contextTokens, maxTokens: modelMaxTokens } = resolveModel('studioAgent', options.modelRef)
  const result = await runAgentLoop({
    modelRef,
    contextTokens,
    system: CREATION_SYSTEM,
    history: options.history,
    prompt: options.prompt,
    tools: [getAskUserTool(), createStyleTool(), createStoryTool(savedStyles)],
    executeTool,
    maxRounds: 8,
    maxTokens: modelMaxTokens ?? 64000,
    signal: options.signal,
    language: options.language,
  }, callbacks)

  return { project: created, content: result.content.trim() }
}

export const CREATION_AGENT_SCOPE = 'studio-agent-creation'
