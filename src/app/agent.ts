import type { ChatMessage, ProviderModelRef } from '@/types/provider'
import type { ToolCall, ToolResult } from '@/services/provider/tools'
import type { ToolCallStatusItem } from '@/components/ui/ToolCallStatus.vue'
import {
  GLOBAL_CHAT_PROJECT_ID,
  type StoredVibeChatMessage,
  type VibeConversationHistoryEntry,
  type VibeConversationTopicSource,
} from '@/services/vibeChatStorage'
import {
  cleanGeneratedSessionTitle,
  deriveFallbackSessionTitle,
  generateSessionTitle,
  type SessionTitleInput,
} from '@/services/agent/sessionTitle'
import type { StoryProject } from '@/types/project'
import type { Chapter } from '@/types/chapter'
import { runAgentLoop, type LoopCallbacks } from '@/services/agent/loop'
import type { PiToolStatus } from '@/services/agent/piRuntime'
import { ASK_USER_TOOL_NAME, readAskUserDraft } from '@/services/agent/askUserTool'
import { handleTodoListToolCall, isTodoListTool, type AgentTodoItem } from '@/services/agent/todolist'
import {
  STUDIO_READ_TOOL_NAMES,
  applyChapterEdits,
  getStudioTools,
  isStudioWriteTool,
  readChapterEdits,
  readProposalDraft,
  readStudioResource,
  type StudioProposal,
} from '@/services/agent/studioAgentTools'
import { generateChapterDraft } from '@/services/pipeline/chapterGeneration'
import { issueMeetsSeverityThreshold } from '@/services/pipeline/chapterPlanEntries'
import { toolCancelled, toolFailure, toolSuccess } from '@/services/agent/toolFeedback'
import { generateId } from '@/lib/id'
import { useProviderStore } from '@/stores/provider'
import { useStoryProject, useWritingStyleLibrary } from './data'
import { resolveModel } from './modelResolver'

export { applyStudioProposal } from './studioProposalApply'
export { parseToolFeedback } from '@/services/agent/toolFeedback'
export { cleanGeneratedSessionTitle, deriveFallbackSessionTitle }
export type { VibeConversationTopicSource }
export type { ParsedToolFeedback } from '@/services/agent/toolFeedback'
export type { AgentTodoItem } from '@/services/agent/todolist'

const AGENT_SCOPE_KEY = 'studio-agent'
const SYSTEM_DIRECTIVE = [
  'You are the author’s writing partner with full access to this novel. Use the read tools (including read_chapter_plan, read_characters, read_elements) to inspect the story before proposing changes.',
  'Work in two distinct phases. First plan: build or refine the master outline and per-chapter plans with propose_story_outline and propose_chapter_plan. Never write chapter prose during planning.',
  'Second, generate empty or rewritten chapters one at a time with write_chapter_draft. For targeted revisions or fixes inside an existing chapter, read the chapter first and use edit_chapter_content. Use proofread_chapter to audit a chapter for issues and polish_chapter for full-chapter prose polishing or de-AI passes. Use annotate_chapter to attach notes or explanations to exact excerpts instead of putting non-story commentary inside chapter prose. Never print chapter prose as assistant text; tool results carry all content.',
  'Use update_character / delete_character and update_element / delete_element when modifying, renaming, advancing element states, or removing existing cast and elements—never duplicate them with create tools.',
  'When the user pastes reference text to extract or imitate a writing style, inspect saved styles with read_writing_styles if needed, analyze the prose voice (tone, rhythm, diction, POV, pacing, dialogue), and call propose_writing_style with structured skill fields (signature, rules, antiPatterns, exemplars, whenToUse) and a full markdown content guide.',
  'For complex multi-step work (3+ dependent edits, multi-chapter plans, or batch updates), call update_todolist first to set a short checklist (at most one in_progress item) and update it as steps finish.',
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
  onTodoList?: (items: AgentTodoItem[]) => void
  onQuestion?: (question: StudioAgentQuestion) => Promise<string>
  onProposal?: (proposal: StudioProposal, toolCallId?: string) => Promise<StudioProposalDecision>
}

export interface StudioAgentTurnResult {
  content: string
  messages: ChatMessage[]
  todoItems?: AgentTodoItem[]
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
  edit_chapter_content: 'chapter content',
  create_element: 'story element',
  update_element: 'story element',
  delete_element: 'story element',
  create_character: 'character',
  update_character: 'character',
  delete_character: 'character',
  save_writing_style: 'writing style',
}

/** Runs one interactive Agent turn with read, ask, and reviewable write tools. */
export async function runStudioAgentTurn(options: StudioAgentTurnOptions): Promise<StudioAgentTurnResult> {
  const resolveProject = () => options.getProject ? options.getProject() : options.project
  const todoContext: { _todoList?: AgentTodoItem[] } = {}
  let userDeclinedProposal = false
  let todoNudges = 0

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

    if (isTodoListTool(name)) {
      const result = await handleTodoListToolCall(toolCall, todoContext, 'Studio Agent')
      try {
        const parsed = JSON.parse(result.content)
        if (parsed?.ok === false) {
          return fail(toolCall, 'invalid_arguments', parsed.error || 'update_todolist received invalid arguments.', {
            hint: parsed.expected || 'Call update_todolist with a non-empty items array of { id, title, status }.',
            received: args,
          })
        }
        const items = [...(todoContext._todoList ?? [])]
        options.onTodoList?.(items)
        return ok(toolCall, {
          total: parsed.total ?? items.length,
          done: parsed.done ?? items.filter(item => item.status === 'done').length,
          inProgress: parsed.inProgress ?? null,
        })
      } catch {
        return result
      }
    }

    if (name === 'annotate_chapter') {
      const rawIndex = args.chapterIndex
      const index = Number(rawIndex)
      if (!Number.isInteger(index) || index < 1) {
        return fail(toolCall, 'invalid_arguments', `annotate_chapter received chapterIndex=${JSON.stringify(rawIndex)}, which is not a positive integer.`, {
          hint: 'Pass the 1-based number of an existing chapter.',
          received: rawIndex,
        })
      }
      const project = resolveProject()
      if (!project) {
        return fail(toolCall, 'no_project', 'No active project is loaded.')
      }
      const chapter = project.chapters.find(item => item.index === index - 1)
      if (!chapter) {
        return fail(toolCall, 'chapter_not_found', `Chapter ${index} does not exist. Valid chapter numbers are 1-${project.chapters.length}.`)
      }
      const rawList = Array.isArray(args.annotations) ? args.annotations : []
      const now = new Date().toISOString()
      const items = rawList
        .map((entry: any) => ({
          id: generateId(),
          excerpt: typeof entry?.excerpt === 'string' ? entry.excerpt.trim() : '',
          note: typeof entry?.note === 'string' ? entry.note.trim() : '',
          author: 'agent' as const,
          createdAt: now,
        }))
        .filter(item => item.excerpt && item.note)
      if (!items.length) {
        return fail(toolCall, 'invalid_arguments', 'annotate_chapter requires at least one item with non-empty excerpt and note.')
      }
      const projectStore = useStoryProject()
      const nextChapters = project.chapters.map(item =>
        item.id === chapter.id
          ? { ...item, annotations: [...(item.annotations ?? []), ...items], updatedAt: now }
          : item,
      )
      await projectStore.updateProject(project.id, { chapters: nextChapters })
      return ok(toolCall, {
        chapterIndex: index,
        added: items.length,
        total: (chapter.annotations?.length ?? 0) + items.length,
      })
    }

    if (name === 'proofread_chapter' || name === 'polish_chapter') {
      const rawIndex = args.chapterIndex
      const index = Number(rawIndex)
      if (!Number.isInteger(index) || index < 1) {
        return fail(toolCall, 'invalid_arguments', `${name} received chapterIndex=${JSON.stringify(rawIndex)}, which is not a positive integer.`, {
          hint: 'Pass the 1-based number of an existing chapter, for example 3.',
          received: rawIndex,
        })
      }
      const project = resolveProject()
      if (!project) {
        return fail(toolCall, 'no_project', 'No active project is loaded.', {
          hint: 'Ask the user to open a project first.',
        })
      }
      const chapter = project.chapters.find(item => item.index === index - 1)
      if (!chapter) {
        return fail(toolCall, 'chapter_not_found', `Chapter ${index} does not exist. Valid chapter numbers are 1-${project.chapters.length}.`, {
          hint: 'Call read_chapters first, then use an existing 1-based chapter number.',
          target: `chapter ${index}`,
        })
      }
      if (!chapter.content.trim()) {
        return fail(toolCall, 'empty_chapter', `Chapter ${index} ("${chapter.title}") has no prose yet.`, {
          hint: 'Call write_chapter_draft first before proofreading or polishing.',
          target: `chapter ${index}`,
        })
      }
      try {
        const { useStudioActions } = await import('./interactions')
        const interactions = useStudioActions()
        if (name === 'proofread_chapter') {
          await withAbort(options.signal, interactions.proofreadChapter(chapter.id))
          const refreshed = resolveProject()?.chapters.find(item => item.id === chapter.id) ?? chapter
          const minSeverity = useProviderStore().toolWorkflowSettings.minIssueSeverity
          const allIssues = refreshed.proofreadingIssues ?? []
          const matched = allIssues.filter(issue => !issue.ignored && issueMeetsSeverityThreshold(issue, minSeverity))
          return ok(toolCall, {
            chapterIndex: index,
            title: chapter.title,
            minSeverity,
            totalFound: allIssues.length,
            count: matched.length,
            issues: matched.slice(0, 20).map(issue => ({
              severity: issue.severity,
              category: issue.category,
              title: issue.title,
              excerpt: issue.excerpt,
              explanation: issue.explanation,
              suggestedFix: issue.suggestedFix,
            })),
          })
        }
        const instruction = typeof args.instruction === 'string' ? args.instruction.trim() : ''
        const polished = String(await withAbort(options.signal, interactions.polishChapter(chapter.id, instruction))).trim()
        if (!polished) {
          return fail(toolCall, 'empty_polish', `Polishing chapter ${index} ("${chapter.title}") returned empty text.`, {
            hint: 'Retry once or use edit_chapter_content for targeted improvements.',
            target: `chapter ${index}`,
          })
        }
        if (!options.onProposal) {
          return fail(toolCall, 'tool_unavailable', 'Write proposals are not available here, so the polished chapter was discarded.', {
            hint: 'Report that the polished chapter could not be proposed.',
          })
        }
        const proposal: StudioProposal = { kind: 'set_chapter_content', chapterIndex: index, content: polished }
        const decision = await withAbort(options.signal, options.onProposal(proposal, toolCall.id))
        if (decision.error) {
          return fail(toolCall, 'apply_failed', `Could not apply the polished chapter ${index}: ${decision.error}`, {
            hint: 'Report the failure to the user.',
            target: `chapter ${index}`,
          })
        }
        if (!decision.accepted) {
          userDeclinedProposal = true
          return ok(toolCall, {
            accepted: false,
            declined: true,
            chapterIndex: index,
            message: `The user declined the polished draft for chapter ${index}. Nothing was changed.`,
          })
        }
        return ok(toolCall, {
          accepted: true,
          applied: true,
          chapterIndex: index,
          length: polished.length,
          message: `The polished draft for chapter ${index} was applied and saved.`,
        })
      } catch (error: any) {
        if (error?.name === 'AbortError' || options.signal?.aborted) throw error
        return fail(toolCall, 'tool_failed', `${name} failed for chapter ${index}: ${error?.message || String(error)}`, {
          hint: 'Report this error to the user.',
          target: `chapter ${index}`,
        })
      }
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
        const decision = await withAbort(options.signal, options.onProposal(proposal, toolCall.id))
        if (decision.error) {
          return fail(toolCall, 'apply_failed', `Chapter ${index} ("${title}") draft was generated but could not be saved: ${decision.error}`, {
            hint: 'Nothing was written to the chapter. Fix the cause before retrying, and do not claim the chapter was updated.',
            target: `chapter ${index}`,
          })
        }
        if (!decision.accepted) {
          userDeclinedProposal = true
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

    if (name === 'edit_chapter_content') {
      const index = Number(args.chapterIndex)
      if (!Number.isInteger(index) || index < 1) {
        return fail(toolCall, 'invalid_arguments', `edit_chapter_content received chapterIndex=${JSON.stringify(args.chapterIndex)}, which is not a positive integer.`, {
          hint: 'Pass the 1-based number of an existing chapter, for example 1.',
          received: args.chapterIndex,
        })
      }
      const parsedEdits = readChapterEdits(args)
      if ('error' in parsedEdits) {
        return fail(toolCall, 'invalid_arguments', `edit_chapter_content received invalid edits: ${parsedEdits.error}.`, {
          hint: 'Provide edits as a non-empty array of { oldText, newText }.',
          received: args.edits,
        })
      }
      const project = resolveProject()
      if (!project) {
        return fail(toolCall, 'no_project', 'No active project is loaded, so the chapter cannot be edited.', {
          hint: 'Ask the user to open a project first.',
        })
      }
      const chapter = project.chapters.find(item => item.index === index - 1)
      if (!chapter) {
        return fail(toolCall, 'chapter_not_found', `Chapter ${index} does not exist. The story has ${project.chapters.length} chapters, so valid chapter numbers are 1-${project.chapters.length}.`, {
          hint: 'Call read_chapters first, then use an existing 1-based chapter number.',
          target: `chapter ${index}`,
        })
      }
      const applied = applyChapterEdits(chapter.content, parsedEdits, index)
      if (!applied.ok) {
        return fail(toolCall, applied.code, applied.message, { hint: applied.hint, target: `chapter ${index}` })
      }
      if (!options.onProposal) {
        return fail(toolCall, 'tool_unavailable', 'Write proposals are not available here, so the edits were discarded.', {
          hint: 'Report that the chapter could not be updated.',
        })
      }
      const proposal: StudioProposal = {
        kind: 'edit_chapter_content',
        chapterIndex: index,
        content: applied.content,
        edits: parsedEdits,
      }
      const decision = await withAbort(options.signal, options.onProposal(proposal, toolCall.id))
      if (decision.error) {
        return fail(toolCall, 'apply_failed', `Chapter ${index} ("${chapter.title}") edits could not be saved: ${decision.error}`, {
          hint: 'Nothing was written to the chapter. Fix the cause before retrying.',
          target: `chapter ${index}`,
        })
      }
      if (!decision.accepted) {
        userDeclinedProposal = true
        return ok(toolCall, {
          accepted: false,
          declined: true,
          chapterIndex: index,
          message: `The user declined the edits for chapter ${index} ("${chapter.title}"). Nothing was saved.`,
        })
      }
      return ok(toolCall, {
        accepted: true,
        applied: true,
        chapterIndex: index,
        edits: parsedEdits.length,
        message: `Applied ${parsedEdits.length} edit(s) to chapter ${index} ("${chapter.title}").`,
      })
    }

    if (STUDIO_READ_TOOL_NAMES.has(name)) {
      const project = resolveProject()
      if (!project) {
        return fail(toolCall, 'no_project', `No active project is loaded, so ${name} cannot read anything.`, {
          hint: 'Ask the user to open a project first.',
        })
      }
      const styles = name === 'read_writing_styles' ? useWritingStyleLibrary().styles : undefined
      const resource = readStudioResource(name, args, project, styles)
      if (!resource.ok) {
        return fail(toolCall, resource.code, resource.message, {
          hint: resource.hint,
          received: args,
        })
      }
      return { tool_call_id: toolCall.id, content: resource.content }
    }

    if (isStudioWriteTool(name)) {
      const savedStyles = name === 'propose_writing_style' ? useWritingStyleLibrary().styles : undefined
      const draft = readProposalDraft(name, args, { savedStyles })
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
      const decision = await withAbort(options.signal, options.onProposal(draft, toolCall.id))
      if (decision.error) {
        return fail(toolCall, 'apply_failed', `The ${target} change could not be applied: ${decision.error}`, {
          hint: 'No project data was changed. Fix the cause and retry, then verify with a read tool.',
          target,
        })
      }
      if (!decision.accepted) {
        userDeclinedProposal = true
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

  let maxRounds = 16
  try {
    const configuredRounds = useProviderStore().toolWorkflowSettings.maxToolCallRounds
    if (Number.isFinite(configuredRounds) && configuredRounds > 0) maxRounds = Math.trunc(configuredRounds)
  } catch {
    // Tests and headless callers may run without an active Pinia instance.
  }

  const result = await runAgentLoop({
    modelRef,
    contextTokens,
    system,
    history: options.history,
    prompt: options.prompt,
    tools: getStudioTools(),
    executeTool,
    maxRounds,
    maxTokens: modelMaxTokens ?? 64000,
    signal: options.signal,
    language: options.project.language,
    onTurnEnd: turn => {
      if (turn.toolCalls.length || userDeclinedProposal || options.signal?.aborted || todoNudges >= 2) return
      const openTodos = (todoContext._todoList ?? []).filter(
        item => item.status === 'todo' || item.status === 'in_progress',
      )
      if (!openTodos.length) return
      todoNudges += 1
      return {
        followUp: `The todolist still has ${openTodos.length} unfinished item(s): ${openTodos.map(item => `${item.id}: ${item.title} (${item.status})`).join('; ')}. Continue executing the remaining steps or update_todolist (mark completed items done, or blocked if a prerequisite stopped progress).`,
      }
    },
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
        maxTokens: modelMaxTokens ?? 64000,
        signal: options.signal,
        language: options.project.language,
      }, callbacks)
      content = summary.content.trim() || content
    } catch (error: any) {
      if (error?.name === 'AbortError') throw error
    }
  }

  const todoItems = todoContext._todoList?.length ? [...todoContext._todoList] : undefined
  return { content, messages: result.messages, ...(todoItems ? { todoItems } : {}) }
}

export interface AgentSessionTitleOptions extends SessionTitleInput {
  modelRef?: ProviderModelRef | null
  signal?: AbortSignal
}

/**
 * Generates a short semantic title for a conversation using the active agent model.
 * Fails softly to '' when no provider is configured or the request fails.
 */
export async function generateAgentSessionTitle(options: AgentSessionTitleOptions): Promise<string> {
  try {
    const { modelRef } = resolveModel('studioAgent', options.modelRef)
    return await generateSessionTitle({
      userPrompt: options.userPrompt,
      assistantReply: options.assistantReply,
      projectName: options.projectName,
      language: options.language,
      modelRef,
      signal: options.signal,
    })
  } catch {
    return ''
  }
}

export interface AgentConversationPorts {
  loadConversation: (key: string) => Promise<StoredVibeChatMessage[]>
  saveConversation: (key: string, messages: StoredVibeChatMessage[]) => Promise<boolean>
  listHistory: () => Promise<VibeConversationHistoryEntry[]>
  listHistoryFor: (projectId: string, directoryPath?: string) => Promise<VibeConversationHistoryEntry[]>
  createSession: (topic?: string) => Promise<VibeConversationHistoryEntry>
  createSessionFor: (projectId: string, directoryPath?: string, topic?: string) => Promise<VibeConversationHistoryEntry>
  renameSession: (
    id: string,
    topic?: string,
    messageCount?: number,
    topicSource?: VibeConversationTopicSource,
  ) => Promise<void>
  renameSessionFor?: (
    projectId: string,
    directoryPath: string | undefined,
    id: string,
    topic: string,
    options?: {
      topicSource?: VibeConversationTopicSource
      onlyIfSourceIn?: Array<VibeConversationTopicSource | undefined>
      updatedAt?: string
    },
  ) => Promise<boolean>
  deleteSession: (id: string) => Promise<boolean>
  deleteSessionFor: (projectId: string, directoryPath: string | undefined, id: string) => Promise<boolean>
  adoptSession: (
    projectId: string,
    directoryPath: string | undefined,
    topic: string,
    messages: StoredVibeChatMessage[],
    topicSource?: VibeConversationTopicSource,
  ) => Promise<VibeConversationHistoryEntry>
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
    listHistoryFor: async (projectId, directoryPath) => {
      if (!projectId) return []
      const { listVibeConversationHistory } = await import('./vibe')
      return listVibeConversationHistory(projectId, directoryPath, scopeKey)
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
    createSessionFor: async (projectId, directoryPath, topic) => {
      const { createVibeConversationHistoryEntry } = await import('./vibe')
      return createVibeConversationHistoryEntry(projectId, directoryPath, scopeKey, {
        category: 'agent',
        event: 'chat',
        topic,
      })
    },
    renameSession: async (id, topic, messageCount, topicSource) => {
      const s = scope()
      const { updateVibeConversationHistoryEntry } = await import('./vibe')
      await updateVibeConversationHistoryEntry(s.projectId, s.directoryPath, s.scopeKey, id, {
        ...(topic === undefined ? {} : { topic }),
        ...(topicSource === undefined ? {} : { topicSource }),
        ...(messageCount === undefined ? {} : { messageCount }),
      })
    },
    renameSessionFor: async (projectId, directoryPath, id, topic, renameOptions) => {
      const targetProjectId = options.global ? GLOBAL_CHAT_PROJECT_ID : projectId
      if (!targetProjectId || !id) return false
      const { updateVibeConversationHistoryEntry } = await import('./vibe')
      const updated = await updateVibeConversationHistoryEntry(
        targetProjectId,
        options.global ? undefined : directoryPath,
        scopeKey,
        id,
        {
          topic,
          ...(renameOptions?.topicSource ? { topicSource: renameOptions.topicSource } : {}),
          ...(renameOptions?.updatedAt ? { updatedAt: renameOptions.updatedAt } : {}),
        },
        renameOptions?.onlyIfSourceIn ? { onlyIfSourceIn: renameOptions.onlyIfSourceIn } : undefined,
      )
      return Boolean(updated)
    },
    deleteSession: async id => {
      const s = scope()
      const { removeVibeConversationHistoryEntry } = await import('./vibe')
      return removeVibeConversationHistoryEntry(s.projectId, s.directoryPath, s.scopeKey, id)
    },
    deleteSessionFor: async (projectId, directoryPath, id) => {
      const { removeVibeConversationHistoryEntry } = await import('./vibe')
      return removeVibeConversationHistoryEntry(projectId, directoryPath, scopeKey, id)
    },
    adoptSession: async (targetProjectId, targetDirectoryPath, topic, messages, topicSource) => {
      const {
        createVibeConversationHistoryEntry,
        saveVibeConversation,
        updateVibeConversationHistoryEntry,
      } = await import('./vibe')
      const entry = await createVibeConversationHistoryEntry(targetProjectId, targetDirectoryPath, AGENT_SCOPE_KEY, {
        category: 'agent',
        event: 'chat',
        topic,
        topicSource,
      })
      await saveVibeConversation(targetProjectId, targetDirectoryPath, entry.storageKey, messages)
      await updateVibeConversationHistoryEntry(targetProjectId, targetDirectoryPath, AGENT_SCOPE_KEY, entry.id, {
        topic,
        ...(topicSource ? { topicSource } : {}),
        messageCount: messages.length,
      })
      return entry
    },
  }
}

function messageHistoryText(message: StoredVibeChatMessage): string {
  const contentBlocks = message.workBlocks
    ?.filter(block => block.type === 'content' && block.text?.trim())
    .map(block => block.text.trim())
  if (contentBlocks?.length) return contentBlocks.join('\n\n')
  return message.content
}

/** Converts transcript messages into the shape runAgentLoop expects. */
export function toChatMessages(messages: StoredVibeChatMessage[]): ChatMessage[] {
  return messages
    .filter(message => message.role === 'user' || message.role === 'assistant')
    .map(message => ({ role: message.role, content: messageHistoryText(message) }))
}

/** Wraps a plain chat message for persistence, carrying its work artifacts. */
export function toStoredMessage(
  role: StoredVibeChatMessage['role'],
  content: string,
  reasoning = '',
  extras: Pick<StoredVibeChatMessage, 'toolStatuses' | 'proposals' | 'workBlocks' | 'todoItems'> & {
    id?: string
    timestamp?: string
  } = {},
): StoredVibeChatMessage {
  return {
    id: extras.id || generateId(),
    role,
    content,
    ...(reasoning ? { reasoning } : {}),
    ...(extras.toolStatuses?.length ? { toolStatuses: extras.toolStatuses } : {}),
    ...(extras.workBlocks?.length ? { workBlocks: extras.workBlocks } : {}),
    ...(extras.proposals?.length ? { proposals: extras.proposals } : {}),
    ...(extras.todoItems?.length ? { todoItems: extras.todoItems } : {}),
    timestamp: extras.timestamp || new Date().toISOString(),
  }
}

export const AGENT_SCOPE = AGENT_SCOPE_KEY
