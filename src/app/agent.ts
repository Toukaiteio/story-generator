import type { ChatMessage, ProviderModelRef } from '@/types/provider'
import type { ToolCall, ToolResult } from '@/services/provider/tools'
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
import { toolCancelled, toolFailure, toolSuccess } from '@/services/agent/toolFeedback'
import { generateId } from '@/lib/id'
import { useProviderStore } from '@/stores/provider'
import { useStoryProject, useWritingStyleLibrary } from './data'
import { resolveModel } from './modelResolver'
import {
  PROPOSAL_TARGETS,
  SYSTEM_DIRECTIVE,
  type StudioAgentQuestion,
  type StudioAgentTurnOptions,
  type StudioAgentTurnResult,
} from './agentContract'

export { applyStudioProposal } from './studioProposalApply'
export { parseToolFeedback } from '@/services/agent/toolFeedback'
export { cleanGeneratedSessionTitle, deriveFallbackSessionTitle } from '@/services/agent/sessionTitle'
export type { VibeConversationTopicSource } from '@/services/vibeChatStorage'
export type { ParsedToolFeedback } from '@/services/agent/toolFeedback'
export type { AgentTodoItem } from '@/services/agent/todolist'
export { AGENT_SCOPE, generateAgentSessionTitle, toChatMessages, toStoredMessage, useAgentConversations } from './agentConversations'
export type { AgentConversationPorts, AgentSessionTitleOptions } from './agentConversations'
export type { StudioAgentQuestion, StudioAgentTurnResult, StudioProposalDecision } from './agentContract'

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
    details: { hint?: string; target?: string; received?: unknown; changed?: boolean } = {},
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

    if (name === 'polish_chapter') {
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
          hint: 'Call write_chapter_draft first before polishing.',
          target: `chapter ${index}`,
        })
      }
      try {
        const { useStudioActions } = await import('./interactions')
        const interactions = useStudioActions()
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

    if (name === 'write_chapter_draft' || name === 'compile_chapter') {
      const isCompileOnly = name === 'compile_chapter'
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
      if (isCompileOnly && !project.chapters[position].source?.trim()) {
        return fail(toolCall, 'missing_source', `Chapter ${index} ("${title}") has no saved story structure to compile yet.`, {
          hint: 'Call propose_chapter_source first to record the structure, or call write_chapter_draft to author structure and compile in one step.',
          target: `chapter ${index}`,
        })
      }
      const keepSource = (source: string, propose: NonNullable<StudioAgentTurnOptions['onProposal']>) =>
        withAbort(options.signal, propose({ kind: 'set_chapter_source', chapterIndex: index, source }, toolCall.id))
          .then(decision => decision.accepted && !decision.error)
      try {
        const instruction = typeof args.instruction === 'string' ? args.instruction : ''
        const requestedWords = Number(args.targetWords)
        const targetWords = Number.isFinite(requestedWords) && requestedWords > 0 ? Math.trunc(requestedWords) : undefined
        const generated: Chapter = await withAbort(
          options.signal,
          generateChapterDraft(project, position, undefined, undefined, instruction, { targetWords, reuseSource: isCompileOnly || args.reuseSource === true }),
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
        const proposal: StudioProposal = {
          kind: 'set_chapter_content',
          chapterIndex: index,
          content,
          ...(generated.source?.trim() ? { source: generated.source } : {}),
        }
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
        const sourceKept = error?.name === 'ChapterCompileError' && options.onProposal
          ? await keepSource(error.source, options.onProposal)
          : false
        return fail(toolCall, 'generation_failed', `Draft generation for chapter ${index} ("${title}") failed: ${error?.message || 'unknown error'}`, {
          hint: sourceKept
            ? 'The chapter source was saved but not compiled. Call write_chapter_draft with reuseSource true to compile it; do not write a new source.'
            : 'No chapter content was saved. Retry once only if the cause looks transient; otherwise report this failure to the user.',
          target: `chapter ${index}`,
          changed: sourceKept,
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
      const target = draft.kind === 'set_chapter_content' || draft.kind === 'set_chapter_source' || draft.kind === 'update_chapter_plan'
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
      hint: 'Use only the tools currently listed in the tool definitions. Do not retry this tool; if you need to check a chapter, read it with read_chapter_content and revise with edit_chapter_content.',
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
