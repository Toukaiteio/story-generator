import type { ChatMessage, ProviderModelRef } from '@/types/provider'
import type { ToolCall, ToolResult } from '@/services/provider/tools'
import type { ToolCallStatusItem } from '@/components/ui/ToolCallStatus.vue'
import {
  GLOBAL_CHAT_PROJECT_ID,
  type StoredVibeChatMessage,
  type VibeConversationHistoryEntry,
} from '@/services/vibeChatStorage'
import type { StoryProject } from '@/types/project'
import type { Chapter } from '@/types/chapter'
import type { Character } from '@/types/character'
import type { StoryElement } from '@/types/element'
import { runAgentLoop, type LoopCallbacks } from '@/services/agent/loop'
import type { PiToolStatus } from '@/services/agent/piRuntime'
import { ASK_USER_TOOL_NAME, readAskUserDraft } from '@/services/agent/askUserTool'
import {
  getStudioTools,
  isStudioWriteTool,
  readProposalDraft,
  readStudioResource,
  type StudioProposal,
} from '@/services/agent/studioAgentTools'
import { generateChapterDraft } from '@/services/pipeline/chapterGeneration'
import { toolCancelled, toolFailure, toolSuccess } from '@/services/agent/toolFeedback'
import { generateId } from '@/lib/id'
import { useStoryProject } from './data'
import { resolveModel } from './modelResolver'

export { parseToolFeedback } from '@/services/agent/toolFeedback'
export type { ParsedToolFeedback } from '@/services/agent/toolFeedback'

const AGENT_SCOPE_KEY = 'studio-agent'
const SYSTEM_DIRECTIVE = [
  'You are the author’s writing partner with full access to this novel. Use the read tools to inspect the story before proposing changes.',
  'Work in two distinct phases. First plan: build or refine the master outline and per-chapter plans with propose_story_outline and propose_chapter_plan. Never write chapter prose during planning.',
  'Second, generate prose one chapter at a time with write_chapter_draft. Each call handles exactly one chapter. Never print chapter prose as assistant text; tool results carry all content.',
  'When a requirement is ambiguous or a decision would change the direction of the story, call ask_user and wait for the answer instead of guessing.',
  'Write tools only propose changes for review. State briefly what you proposed and let the user accept it.',
  'Finish every completed task with a short summary in your own text: which chapters or fields changed, what the user should review, and the next sensible step. Never end a turn on a tool call alone.',
].join('\n')

export interface StudioAgentQuestion {
  id: string
  question: string
  context: string
  choices: string[]
}

export interface StudioProposalDecision {
  accepted: boolean
  /** The user explicitly declined; nothing was changed. */
  declined?: boolean
  /** Applying the proposal failed; the message explains what prevented it. */
  error?: string
}

export interface StudioAgentTurnOptions {
  prompt: string
  history: ChatMessage[]
  project: StoryProject
  /**
   * Live project state. Reads and chapter generation use this instead of the
   * turn snapshot so writes earlier in the same turn are visible.
   */
  getProject?: () => StoryProject | null
  /** Model chosen in the composer; falls back to the studioAgent role binding. */
  modelRef?: ProviderModelRef | null
  /** Apply write proposals immediately instead of waiting for review. */
  autoApprove?: boolean
  signal?: AbortSignal
  onToken?: (token: string) => void
  onReasoningToken?: (token: string) => void
  onToolStatus?: (status: PiToolStatus) => void
  onQuestion?: (question: StudioAgentQuestion) => Promise<string>
  onProposal?: (proposal: StudioProposal) => Promise<StudioProposalDecision>
}

export interface StudioAgentTurnResult {
  content: string
  messages: ChatMessage[]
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

const PROPOSAL_TARGETS: Record<StudioProposal['kind'], string> = {
  replace_outline: 'story outline',
  set_bible: 'story bible',
  create_chapter: 'new chapter',
  update_chapter_plan: 'chapter plan',
  set_chapter_content: 'chapter content',
  create_element: 'story element',
  create_character: 'character',
}

/** Runs one interactive Agent turn with read, ask, and reviewable write tools. */
export async function runStudioAgentTurn(options: StudioAgentTurnOptions): Promise<StudioAgentTurnResult> {
  const resolveProject = () => options.getProject ? options.getProject() : options.project

  const ok = (toolCall: ToolCall, data: Record<string, unknown>): ToolResult => ({
    tool_call_id: toolCall.id,
    content: toolSuccess(data),
  })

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
          hint: 'Proceed only if the missing answer cannot change the story direction; otherwise stop and report what you need.',
        })
      }
      const question: StudioAgentQuestion = { id: toolCall.id, ...draft }
      const answer = await withAbort(options.signal, options.onQuestion(question))
      return ok(toolCall, { answer })
    }

    if (name === 'write_chapter_draft') {
      const rawIndex = args.chapterIndex
      const index = Number(rawIndex)
      if (!Number.isInteger(index) || index < 1) {
        return fail(toolCall, 'invalid_arguments', `write_chapter_draft received chapterIndex=${JSON.stringify(rawIndex)}, which is not a positive integer.`, {
          hint: 'Pass the 1-based number of an existing chapter, for example 3.',
          received: rawIndex,
        })
      }
      const project = resolveProject()
      if (!project) {
        return fail(toolCall, 'no_project', 'No active project is loaded, so chapter generation cannot run.', {
          hint: 'Ask the user to open a project first.',
        })
      }
      const position = project.chapters.findIndex(chapter => chapter.index === index - 1)
      if (position === -1) {
        return fail(toolCall, 'chapter_not_found', `Chapter ${index} does not exist. The story has ${project.chapters.length} chapters, so valid chapter numbers are 1-${project.chapters.length}.`, {
          hint: 'Call read_chapters first, then use an existing 1-based chapter number.',
          target: `chapter ${index}`,
        })
      }
      const title = project.chapters[position].title
      try {
        const instruction = typeof args.instruction === 'string' ? args.instruction : ''
        const requestedWords = Number(args.targetWords)
        const targetWords = Number.isFinite(requestedWords) && requestedWords > 0 ? Math.trunc(requestedWords) : undefined
        const generated: Chapter = await withAbort(
          options.signal,
          generateChapterDraft(project, position, undefined, undefined, instruction, { targetWords }),
        )
        const content = generated.content.trim()
        if (!content) {
          return fail(toolCall, 'empty_draft', `Draft generation for chapter ${index} ("${title}") returned no prose, so nothing was saved.`, {
            hint: 'Retry once with a more specific instruction. If it stays empty, tell the user generation failed instead of claiming success.',
            target: `chapter ${index}`,
          })
        }
        if (!options.onProposal) {
          return fail(toolCall, 'tool_unavailable', 'Write proposals are not available here, so the generated draft was discarded.', {
            hint: 'Report that the chapter could not be saved.',
          })
        }
        const proposal: StudioProposal = { kind: 'set_chapter_content', chapterIndex: index, content }
        const decision = await withAbort(options.signal, options.onProposal(proposal))
        if (decision.error) {
          return fail(toolCall, 'apply_failed', `Chapter ${index} ("${title}") draft was generated but could not be saved: ${decision.error}`, {
            hint: 'Nothing was written to the chapter. Fix the cause before retrying, and do not claim the chapter was updated.',
            target: `chapter ${index}`,
          })
        }
        if (!decision.accepted) {
          return ok(toolCall, {
            accepted: false,
            declined: true,
            chapterIndex: index,
            message: `The user declined the draft for chapter ${index} ("${title}"). Nothing was saved. Do not retry unless the user asks for a revision.`,
          })
        }
        const saved = resolveProject()?.chapters.find(chapter => chapter.index === index - 1)
        if (!saved || saved.content !== content) {
          return fail(toolCall, 'apply_unverified', `Chapter ${index} ("${title}") was reported as saved, but reading the project back does not show the new prose.`, {
            hint: 'The save did not stick. Report this failure to the user; do not assume the chapter changed.',
            target: `chapter ${index}`,
          })
        }
        return ok(toolCall, {
          accepted: true,
          chapterIndex: index,
          characters: content.length,
          message: `Chapter ${index} ("${title}") draft was accepted and saved (${content.length} characters).`,
        })
      } catch (error: any) {
        if (error?.name === 'AbortError' || options.signal?.aborted) throw error
        return fail(toolCall, 'generation_failed', `Draft generation for chapter ${index} ("${title}") failed: ${error?.message || 'unknown error'}`, {
          hint: 'No chapter content was saved. Retry once only if the cause looks transient; otherwise report this failure to the user.',
          target: `chapter ${index}`,
        })
      }
    }

    if (['read_story_bible', 'read_chapters', 'read_chapter_content', 'read_characters', 'read_elements'].includes(name)) {
      const project = resolveProject()
      if (!project) {
        return fail(toolCall, 'no_project', `No active project is loaded, so ${name} cannot read anything.`, {
          hint: 'Ask the user to open a project first.',
        })
      }
      const resource = readStudioResource(name, args, project)
      if (!resource.ok) {
        return fail(toolCall, resource.code, resource.message, {
          hint: resource.hint,
          received: args,
        })
      }
      return { tool_call_id: toolCall.id, content: resource.content }
    }

    if (isStudioWriteTool(name)) {
      const draft = readProposalDraft(name, args)
      if ('error' in draft) {
        return fail(toolCall, 'invalid_arguments', `${name} received invalid arguments: ${draft.error}.`, {
          hint: 'Fix the reported argument and call the tool again.',
          received: args,
        })
      }
      if (!options.onProposal) {
        return fail(toolCall, 'tool_unavailable', `Write proposals are not available here, so ${name} did nothing.`, {
          hint: 'Report that the change could not be proposed.',
        })
      }
      const target = draft.kind === 'set_chapter_content' || draft.kind === 'update_chapter_plan'
        ? `chapter ${draft.chapterIndex}`
        : PROPOSAL_TARGETS[draft.kind]
      const decision = await withAbort(options.signal, options.onProposal(draft))
      if (decision.error) {
        return fail(toolCall, 'apply_failed', `The ${target} change could not be applied: ${decision.error}`, {
          hint: 'No project data was changed. Fix the cause and retry, then verify with a read tool.',
          target,
        })
      }
      if (!decision.accepted) {
        return ok(toolCall, {
          accepted: false,
          declined: true,
          message: `The user declined the ${target} change. Nothing was changed. Do not retry unless the user asks for a revision.`,
        })
      }
      return ok(toolCall, {
        accepted: true,
        applied: true,
        message: `The ${target} change was applied and saved.`,
      })
    }

    return fail(toolCall, 'unsupported_tool', `Tool "${name}" is not available in this workspace.`, {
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
          content: toolCancelled(toolCall.name, `The user stopped the run during ${toolCall.name}. The operation was interrupted; no change was saved.`),
          cancelled: true,
        }
      }
      return fail(toolCall, 'tool_crashed', `Tool ${toolCall.name} crashed with an unexpected error: ${error?.message || String(error)}`, {
        hint: 'No change was confirmed. Retry once if the cause looks transient; otherwise report this failure to the user.',
      })
    }
  }

  const callbacks: LoopCallbacks = {}
  if (options.onToken) callbacks.onToken = options.onToken
  if (options.onReasoningToken) callbacks.onReasoningToken = options.onReasoningToken
  if (options.onToolStatus) callbacks.onToolStatus = options.onToolStatus

  let modelRef: ProviderModelRef
  let contextTokens: number | null
  let modelMaxTokens: number | null
  try {
    ({ modelRef, contextTokens, maxTokens: modelMaxTokens } = resolveModel('studioAgent', options.modelRef))
  } catch {
    ({ modelRef, contextTokens, maxTokens: modelMaxTokens } = resolveModel('editingAI', options.modelRef))
  }

  const system = options.autoApprove
    ? `${SYSTEM_DIRECTIVE}\nAuto-approve is on: write tools apply immediately, so never ask the user to confirm a change. Keep working until the task is complete.`
    : SYSTEM_DIRECTIVE

  const result = await runAgentLoop({
    modelRef,
    contextTokens,
    system,
    history: options.history,
    prompt: options.prompt,
    tools: getStudioTools(),
    executeTool,
    maxRounds: 12,
    maxTokens: modelMaxTokens ?? 8192,
    signal: options.signal,
    language: options.project.language,
  }, callbacks)

  // Models often end a tool round without any prose. Add the summary stage
  // explicitly so every completed task closes with what changed and what's next.
  let content = result.content.trim()
  const lastAssistant = [...result.messages].reverse().find(message => message.role === 'assistant')
  const endedOnToolCalls = Boolean(lastAssistant?.tool_calls?.length)
  if (endedOnToolCalls && !options.signal?.aborted) {
    try {
      const summary = await runAgentLoop({
        modelRef,
        contextTokens,
        system: `${system}\nThe tool work for this turn is finished. Reply with the final completion summary now and do not call tools.`,
        history: result.messages.filter(message => message.role !== 'system'),
        prompt: 'Write the completion summary now: what changed (chapter numbers and fields), what the user should review, and the next step.',
        maxTokens: modelMaxTokens ?? 8192,
        signal: options.signal,
        language: options.project.language,
      }, callbacks)
      content = summary.content.trim() || content
    } catch (error: any) {
      if (error?.name === 'AbortError') throw error
    }
  }

  return { content, messages: result.messages }
}

/**
 * Applies an accepted proposal to the project store. Throws when the target
 * does not exist or the store rolls the change back, so callers never report
 * a failed write as accepted.
 */
export async function applyStudioProposal(project: StoryProject, proposal: StudioProposal): Promise<void> {
  const store = useStoryProject()
  const now = new Date().toISOString()

  const commit = async (what: string, updates: Partial<StoryProject>) => {
    const saved = await store.updateProject(project.id, updates)
    if (!saved) {
      throw new Error(`Saving the ${what} failed: the project file could not be written, so the change was rolled back.`)
    }
    return saved
  }

  const chapterAt = (chapterIndex: number) => {
    const chapter = project.chapters.find(item => item.index === chapterIndex - 1)
    if (!chapter) {
      throw new Error(`Chapter ${chapterIndex} does not exist; the story has ${project.chapters.length} chapters.`)
    }
    return chapter
  }

  switch (proposal.kind) {
    case 'replace_outline':
      await commit('story outline', {
        outline: proposal.outline,
        ...(proposal.summary ? { summary: proposal.summary } : {}),
      })
      return
    case 'set_bible': {
      const patch: Record<string, any> = {}
      for (const field of ['theme', 'genre', 'targetReader', 'summary'] as const) {
        const value = (proposal as Record<string, any>)[field]
        if (typeof value === 'string' && value) patch[field] = value
      }
      if (!Object.keys(patch).length) throw new Error('The story bible proposal contained no fields to change.')
      await commit('story bible', patch)
      return
    }
    case 'create_chapter': {
      const nextIndex = project.chapters.length
      const chapter: Chapter = {
        id: generateId(),
        index: nextIndex,
        title: proposal.title,
        outline: {
          objective: proposal.objective,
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
      await commit(`new chapter "${proposal.title}"`, {
        chapters: [...project.chapters, chapter],
        chapterCount: Math.max(project.chapterCount, nextIndex + 1),
      })
      return
    }
    case 'update_chapter_plan': {
      chapterAt(proposal.chapterIndex)
      const chapters = project.chapters.map(chapter => {
        if (chapter.index !== proposal.chapterIndex - 1) return chapter
        const outline = { ...chapter.outline }
        if (proposal.objective) outline.objective = proposal.objective
        if (proposal.conflict) outline.conflict = proposal.conflict
        if (proposal.keyEvents) outline.keyEvents = proposal.keyEvents
        if (proposal.endingHook) outline.endingHook = proposal.endingHook
        return {
          ...chapter,
          title: proposal.title ?? chapter.title,
          outline,
          updatedAt: now,
        }
      })
      await commit(`plan for chapter ${proposal.chapterIndex}`, { chapters })
      return
    }
    case 'set_chapter_content': {
      chapterAt(proposal.chapterIndex)
      if (!proposal.content.trim()) {
        throw new Error(`Chapter ${proposal.chapterIndex} draft is empty; nothing was saved.`)
      }
      const chapters = project.chapters.map(chapter =>
        chapter.index === proposal.chapterIndex - 1
          ? { ...chapter, content: proposal.content, status: 'draft' as const, updatedAt: now }
          : chapter,
      )
      const saved = await commit(`content for chapter ${proposal.chapterIndex}`, { chapters })
      const savedChapter = saved.chapters.find(chapter => chapter.index === proposal.chapterIndex - 1)
      if (!savedChapter || savedChapter.content !== proposal.content) {
        throw new Error(`Chapter ${proposal.chapterIndex} was saved but the stored prose does not match the generated draft.`)
      }
      return
    }
    case 'create_element': {
      const element: StoryElement = {
        id: generateId(),
        kind: proposal.elementKind,
        name: proposal.name,
        aliases: proposal.aliases,
        states: [{
          id: generateId(),
          chapterIndex: -1,
          summary: proposal.summary,
          status: proposal.status,
          createdAt: now,
        }],
        createdAt: now,
        updatedAt: now,
      }
      await commit(`story element "${proposal.name}"`, { elements: [...(project.elements ?? []), element] })
      return
    }
    case 'create_character': {
      const character: Character = {
        id: generateId(),
        name: proposal.name,
        role: proposal.role,
        personality: proposal.personality,
        appearance: proposal.appearance,
        backstory: proposal.backstory,
        motivation: proposal.motivation,
        goals: proposal.goals,
        conflicts: proposal.conflicts,
        currentState: '',
        relations: [],
        createdAt: now,
        updatedAt: now,
      }
      await commit(`character "${proposal.name}"`, { characters: [...project.characters, character] })
      return
    }
  }
}

export interface AgentConversationPorts {
  loadConversation: (key: string) => Promise<StoredVibeChatMessage[]>
  saveConversation: (key: string, messages: StoredVibeChatMessage[]) => Promise<boolean>
  listHistory: () => Promise<VibeConversationHistoryEntry[]>
  createSession: (topic?: string) => Promise<VibeConversationHistoryEntry>
  renameSession: (id: string, topic: string, messageCount?: number) => Promise<void>
  deleteSession: (id: string) => Promise<boolean>
}

/**
 * Agent transcripts live in the existing Vibe chat store, scoped per project.
 * Sessions are history entries; each entry's storageKey holds one conversation.
 * A global scope keeps project-less conversations (story creation) in app data.
 */
export function useAgentConversations(options: {
  scopeKey?: string
  global?: boolean
} = {}): AgentConversationPorts {
  const store = useStoryProject()
  const project = () => store.activeProject
  const scopeKey = options.scopeKey ?? AGENT_SCOPE_KEY
  const scope = () => options.global
    ? { projectId: GLOBAL_CHAT_PROJECT_ID, directoryPath: undefined, scopeKey }
    : {
      projectId: project()?.id ?? '',
      directoryPath: project()?.directoryPath,
      scopeKey,
    }

  return {
    loadConversation: async key => {
      const s = scope()
      if (!s.projectId || !key) return []
      const { loadVibeConversation } = await import('./vibe')
      const stored = await loadVibeConversation(s.projectId, s.directoryPath, key)
      return stored?.messages ?? []
    },
    saveConversation: async (key, messages) => {
      const s = scope()
      if (!s.projectId || !key) return false
      const { saveVibeConversation } = await import('./vibe')
      return saveVibeConversation(s.projectId, s.directoryPath, key, messages)
    },
    listHistory: async () => {
      const s = scope()
      if (!s.projectId) return []
      const { listVibeConversationHistory } = await import('./vibe')
      return listVibeConversationHistory(s.projectId, s.directoryPath, s.scopeKey)
    },
    createSession: async topic => {
      const s = scope()
      const { createVibeConversationHistoryEntry } = await import('./vibe')
      return createVibeConversationHistoryEntry(s.projectId, s.directoryPath, s.scopeKey, {
        category: 'agent',
        event: 'chat',
        topic,
      })
    },
    renameSession: async (id, topic, messageCount) => {
      const s = scope()
      const { updateVibeConversationHistoryEntry } = await import('./vibe')
      await updateVibeConversationHistoryEntry(s.projectId, s.directoryPath, s.scopeKey, id, {
        topic,
        ...(messageCount === undefined ? {} : { messageCount }),
      })
    },
    deleteSession: async id => {
      const s = scope()
      const { removeVibeConversationHistoryEntry } = await import('./vibe')
      return removeVibeConversationHistoryEntry(s.projectId, s.directoryPath, s.scopeKey, id)
    },
  }
}

/** Converts transcript messages into the shape runAgentLoop expects. */
export function toChatMessages(messages: StoredVibeChatMessage[]): ChatMessage[] {
  return messages
    .filter(message => message.role === 'user' || message.role === 'assistant')
    .map(message => ({ role: message.role, content: message.content }))
}

/** Wraps a plain chat message for persistence, carrying its work artifacts. */
export function toStoredMessage(
  role: StoredVibeChatMessage['role'],
  content: string,
  reasoning = '',
  extras: Pick<StoredVibeChatMessage, 'toolStatuses' | 'proposals' | 'workBlocks'> = {},
): StoredVibeChatMessage {
  return {
    id: generateId(),
    role,
    content,
    ...(reasoning ? { reasoning } : {}),
    ...(extras.toolStatuses?.length ? { toolStatuses: extras.toolStatuses } : {}),
    ...(extras.workBlocks?.length ? { workBlocks: extras.workBlocks } : {}),
    ...(extras.proposals?.length ? { proposals: extras.proposals } : {}),
    timestamp: new Date().toISOString(),
  }
}

export const AGENT_SCOPE = AGENT_SCOPE_KEY
