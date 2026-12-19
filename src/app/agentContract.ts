import type { ChatMessage, ProviderModelRef } from '@/types/provider'
import type { StoryProject } from '@/types/project'
import type { PiToolStatus } from '@/services/agent/piRuntime'
import type { AgentTodoItem } from '@/services/agent/todolist'
import type { StudioProposal } from '@/services/agent/studioAgentTools'

export const SYSTEM_DIRECTIVE = [
  'You are the author’s writing partner with full access to this novel. Use read tools (read_chapter_plan, read_chapter_content, read_characters, read_elements, read_writing_styles) before proposing changes.',
  'Phase 1 (Plan): build or refine the master outline and per-chapter plans with propose_story_outline, propose_chapter, propose_chapter_plan, and delete_chapter. Never write chapter prose during planning.',
  'Phase 2 (Write & Revise): generate empty or rewritten chapters directly one at a time with write_chapter_draft. For targeted wording fixes inside existing prose, read the chapter and use edit_chapter_content. Use polish_chapter for full-chapter polishing or de-AI passes. Use annotate_chapter to attach notes or explanations to exact excerpts instead of mixing commentary into prose. Never print chapter prose as assistant text; tool results carry all content.',
  'Use update_character / delete_character and update_element / delete_element when modifying, renaming, advancing element states, or removing existing cast and elements—never duplicate them with create tools.',
  'When the user pastes reference text to imitate a writing style, call propose_writing_style and pass the passage itself in reference so it can be distilled and validated into an actionable style guide. Check read_writing_styles first to avoid duplicates.',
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

export const PROPOSAL_TARGETS: Record<StudioProposal['kind'], string> = {
  replace_outline: 'story outline',
  set_bible: 'story bible',
  create_chapter: 'new chapter',
  delete_chapter: 'chapter deletion',
  update_chapter_plan: 'chapter plan',
  set_chapter_content: 'chapter content',
  set_chapter_source: 'chapter source',
  edit_chapter_content: 'chapter content',
  create_element: 'story element',
  update_element: 'story element',
  delete_element: 'story element',
  create_character: 'character',
  update_character: 'character',
  delete_character: 'character',
  save_writing_style: 'writing style',
}
