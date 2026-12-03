import type { ChatMessage, ProviderModelRef } from '@/types/provider'
import type { ToolCall, ToolResult } from '@/services/provider/tools'
import type { ToolDefinition } from '@/services/provider/tools'
import type { PiToolStatus } from '@/services/agent/piRuntime'
import { runAgentLoop, type LoopCallbacks } from '@/services/agent/loop'
import { ASK_USER_TOOL_NAME, readAskUserDraft } from '@/services/agent/askUserTool'
import { toolCancelled, toolFailure, toolSuccess } from '@/services/agent/toolFeedback'
import type { StorySeedDraft } from './interactions'
import { createStoryFromSeed } from './storyCreation'
import { useStudioActions } from './interactions'
import { resolveModel } from './modelResolver'
import type { StoryProject } from '@/types/project'

const CREATE_TOOL_NAME = 'create_story'

const CREATION_SYSTEM = [
  'You are a story architect helping the user start a new novel.',
  'Hold a short conversation: ask the user about genre, premise, tone, and length only when the request leaves them unclear. Use ask_user at most a few times, then create the story.',
  'When you have enough direction, call create_story with a concise, concrete premise that captures everything the user said. The tool expands it into the full plan, so never write the outline or chapters yourself.',
  'After the tool succeeds, give a one-sentence confirmation. Do not print the blueprint as text.',
].join('\n')

function createStoryTool(): ToolDefinition {
  return {
    name: CREATE_TOOL_NAME,
    description: 'Expand the collected premise into a complete story plan and create the project. Call once, after clarifying the premise.',
    parameters: {
      type: 'object',
      properties: {
        premise: { type: 'string', description: 'A detailed premise combining the user’s idea, genre, tone, and constraints.' },
        language: { type: 'string', description: 'Language code, e.g. zh or English.' },
        chapterCount: { type: 'number', description: 'Number of chapters (12, 24, or 48).' },
        title: { type: 'string', description: 'Optional working title.' },
      },
      required: ['premise'],
    },
  }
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
  language: string
  chapterCount: number
  format: 'plaintext' | 'markdown'
  styleId: string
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

    if (name === CREATE_TOOL_NAME) {
      const premise = typeof args.premise === 'string' ? args.premise.trim() : ''
      if (!premise) {
        return fail(toolCall, 'invalid_arguments', 'create_story requires a non-empty premise describing the story to build.', {
          hint: 'Pass the genre, premise, tone, and constraints the user gave you.',
        })
      }
      try {
        const chapterCount = Number.isFinite(Number(args.chapterCount))
          ? Math.max(1, Math.min(99, Math.trunc(Number(args.chapterCount))))
          : options.chapterCount
        const actions = useStudioActions()
        const seed: StorySeedDraft = await withAbort(options.signal, actions.draftStorySeed(premise, {
          language: options.language,
          targetChapters: chapterCount,
        }))
        if (typeof args.title === 'string' && args.title.trim()) seed.name = args.title.trim()
        created = await withAbort(
          options.signal,
          createStoryFromSeed(seed, {
            language: options.language,
            format: options.format,
            styleId: options.styleId,
          }),
        )
        return {
          tool_call_id: toolCall.id,
          content: toolSuccess({ projectId: created.id, name: created.name, chapterCount }),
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
    tools: [createStoryTool()],
    executeTool,
    maxRounds: 8,
    maxTokens: modelMaxTokens ?? 8192,
    signal: options.signal,
    language: options.language,
  }, callbacks)

  return { project: created, content: result.content.trim() }
}

export const CREATION_AGENT_SCOPE = 'studio-agent-creation'
