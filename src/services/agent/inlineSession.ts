import type { ChatMessage, ProviderModelRef } from '@/types/provider'
import type { ToolCall, ToolDefinition, ToolResult } from '@/services/provider/tools'
import { runAgentLoop } from './loop'

export interface InlineSessionFacts {
  projectId: string
  chapterId: string
  name: string
  genre: string
  targetReader: string
  language: string
}

export interface InlineManuscriptSnapshot {
  chapterNumber: number
  chapterTitle: string
  /** Live chapter draft the tools excerpt from. */
  text: string
  /** Caret/selection offsets into `text`. */
  range: { start: number; end: number }
  /** Selected passage, empty for an insertion point. */
  original: string
}

export interface InlineChapterBrief {
  /** 1-based chapter number in reading order. */
  number: number
  title: string
  words: number
  /** One-line info brief: chapter objective or running summary. */
  brief: string
}

export interface InlineTurnDataProvider {
  /** Story-level outline and theme. */
  storyFacts: () => string
  characters: () => string
  styleGuide: () => string
  /** Chapter objective, previous-chapter summary, and element states. */
  chapterContext: () => string
  /** Every chapter in reading order with a one-line brief. */
  chapterBriefs: () => InlineChapterBrief[]
  /** Full saved text of one chapter (1-based number); null when missing. */
  chapterContent: (chapterNumber: number) => string | null
  /** Project metadata block. */
  projectMeta: () => string
}

export interface InlineAgentTurnRequest {
  facts: InlineSessionFacts
  snapshot: InlineManuscriptSnapshot
  directive: string
  data: InlineTurnDataProvider
  modelRef: ProviderModelRef
  maxTokens: number
  contextTokens: number | null
  signal?: AbortSignal
  onToken?: (token: string) => void
  onReasoningToken?: (token: string) => void
}

export interface InlineAgentTurnResult {
  text: string
  /** The context transformer compacted earlier turns to fit the window. */
  compacted: boolean
  savedTokens: number
}

interface InlineAgentSession {
  system: string
  messages: ChatMessage[]
  lastActivity: number
}

/**
 * A session idle for more than 8 hours starts a fresh context; within the
 * window the transcript (including tool results) persists across requests.
 */
const SESSION_IDLE_MS = 8 * 60 * 60 * 1000

const MAX_WINDOW_CHARS = 6000
const DEFAULT_WINDOW_CHARS = 1200
const MAX_CONTENT_CHARS = 40000
const DEFAULT_CONTENT_CHARS = 12000
const TURN_MAX_ROUNDS = 8

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(min, Math.min(Math.trunc(parsed), max))
}

const sessions = new Map<string, InlineAgentSession>()

const INLINE_SYSTEM_DIRECTIVE = `You are the author's inline writing partner inside the manuscript editor.

This system message is a stable session prefix: it is identical for every turn of this session and never changes. The message list below it persists across requests — earlier user turns, assistant replies, and tool results all remain available, so never pretend a previous exchange did not happen.

Progressive disclosure: a new request arrives with no manuscript context attached. Fetch what you need through the provided function-call tools — surrounding manuscript text, the chapter list and any chapter's saved content, the story outline, characters, chapter context, project metadata, writing style. Tool results stay in the transcript, so fetch each source once per session and reuse it in later turns. Never invent or assume manuscript content you have not actually read from a tool.

Every writing request is answered with ONLY the prose to insert or the rewritten passage: no commentary, no quotes around the result, no headings, no explanations.`

function buildSessionSystem(facts: InlineSessionFacts): string {
  return `${INLINE_SYSTEM_DIRECTIVE}

Project: ${facts.name}. Genre: ${facts.genre}. Reader: ${facts.targetReader}. Language: ${facts.language}.`
}

function sessionKey(facts: InlineSessionFacts): string {
  return `${facts.projectId}:${facts.chapterId}`
}

function clampWindowChars(value: unknown): number {
  return clampInt(value, 80, MAX_WINDOW_CHARS, DEFAULT_WINDOW_CHARS)
}

/** Explicit, bounded tool output: label, content, and a closing marker. */
function labeledBlock(label: string, body: string, emptyNote?: string): string {
  const content = body.trim()
  if (!content) return `[${label}]\n${emptyNote ?? 'Nothing available yet.'}`
  return `[${label}]\n${content}\n[End of ${label}.]`
}

function windowToolDefinition(name: string, description: string): ToolDefinition {
  return {
    name,
    description,
    parameters: {
      type: 'object',
      properties: {
        chars: {
          type: 'number',
          description: `How many characters to return, between 80 and ${MAX_WINDOW_CHARS}. Defaults to ${DEFAULT_WINDOW_CHARS}.`,
        },
      },
      required: [],
    },
  }
}

function textToolDefinition(name: string, description: string): ToolDefinition {
  return { name, description, parameters: { type: 'object', properties: {}, required: [] } }
}

function windowResult(label: string, side: 'before' | 'after', snapshot: InlineManuscriptSnapshot, rawChars: unknown): string {
  const chars = clampWindowChars(rawChars)
  const from = side === 'before'
    ? Math.max(0, snapshot.range.start - chars)
    : snapshot.range.end
  const to = side === 'before'
    ? snapshot.range.start
    : Math.min(snapshot.text.length, snapshot.range.end + chars)
  const content = snapshot.text.slice(from, to)
  if (!content) {
    return side === 'before'
      ? `[${label}]\nThe insertion point is at the very beginning of the chapter; no text precedes it.`
      : `[${label}]\nThe insertion point is at the very end of the chapter; no text follows it.`
  }
  const boundary = side === 'before'
    ? 'This text ends exactly where the insertion point begins. Do not rewrite it.'
    : 'This text begins exactly where the insertion point ends. Do not rewrite it.'
  return labeledBlock(
    label,
    `${content}\n\n(${content.length} characters returned, from offset ${from} to ${to} of the chapter.)\n${boundary}`,
  )
}

function chapterListResult(briefs: InlineChapterBrief[], rawOffset: unknown, rawLimit: unknown): string {
  if (!briefs.length) return '[Chapter list]\nThe project has no chapters yet.'
  const offset = clampInt(rawOffset, 0, briefs.length, 0)
  const limit = clampInt(rawLimit, 1, 100, 20)
  const slice = briefs.slice(offset, offset + limit)
  const lines = slice.map(chapter =>
    `#${chapter.number} ${chapter.title} · ${chapter.words} words${chapter.brief ? ` · ${chapter.brief}` : ''}`)
  return labeledBlock(
    `Chapter list (chapters ${slice[0]?.number}–${slice[slice.length - 1]?.number} of ${briefs.length})`,
    `${lines.join('\n')}\n\nRead one chapter in full with get_chapter_content.`,
  )
}

function chapterContentResult(
  briefs: InlineChapterBrief[],
  fetchChapter: (chapterNumber: number) => string | null,
  rawChapter: unknown,
  rawMaxChars: unknown,
): string {
  const chapterNumber = Number(rawChapter)
  const total = briefs.length
  if (!Number.isFinite(chapterNumber) || !Number.isInteger(chapterNumber) || chapterNumber < 1 || chapterNumber > total) {
    return `[Chapter content]\nNo chapter ${rawChapter} exists. This project has ${total} chapter(s); valid numbers are 1-${total}.`
  }
  const text = fetchChapter(chapterNumber)
  if (text === null || text === undefined) {
    return `[Chapter content]\nChapter ${chapterNumber} exists but has no readable content yet.`
  }
  const maxChars = clampInt(rawMaxChars, 200, MAX_CONTENT_CHARS, DEFAULT_CONTENT_CHARS)
  const truncated = text.length > maxChars
  const body = truncated ? `${text.slice(0, maxChars)}\n[...content truncated...]` : text
  const note = truncated
    ? `${maxChars} of ${text.length} characters returned; call again with a larger maxChars to read the rest.`
    : `${text.length} characters, complete chapter.`
  return labeledBlock(`Chapter ${chapterNumber} content`, `${body}\n\n(${note})`)
}

/**
 * Function-call context tools for the inline session. Every result is
 * explicitly labeled and bounded, and every result stays in the transcript
 * for the rest of the session.
 */
export function buildInlineContextTools(
  snapshot: InlineManuscriptSnapshot,
  data: InlineTurnDataProvider,
): { tools: ToolDefinition[]; executeTool: (toolCall: ToolCall) => Promise<ToolResult> } {
  const tools: ToolDefinition[] = [
    windowToolDefinition(
      'get_preceding_text',
      'Read the manuscript text immediately before the insertion point or selection. Call this before writing so the new prose connects seamlessly.',
    ),
    windowToolDefinition(
      'get_following_text',
      'Read the manuscript text immediately after the insertion point or selection. Useful to keep continuity with what comes next.',
    ),
    textToolDefinition(
      'get_selection',
      'Read the exact passage the author selected for rewriting. Returns an explicit notice when the cursor is an insertion point with nothing selected.',
    ),
    textToolDefinition(
      'get_story_outline',
      'Read the story-level outline and theme of the project.',
    ),
    textToolDefinition(
      'get_characters',
      'Read the character profiles relevant to writing this chapter.',
    ),
    textToolDefinition(
      'get_chapter_context',
      'Read this chapter\'s objective, the summary of the previous chapter, and the story elements active in this chapter.',
    ),
    textToolDefinition(
      'get_writing_style',
      'Read the configured writing style guide for this project.',
    ),
    {
      name: 'get_chapter_list',
      description:
        'List the chapters of this project in reading order, each with a one-line info brief and word count. Supports ranges for long projects.',
      parameters: {
        type: 'object',
        properties: {
          offset: { type: 'number', description: 'Number of chapters to skip from the start. Defaults to 0.' },
          limit: { type: 'number', description: 'How many chapters to list, 1-100. Defaults to 20.' },
        },
        required: [],
      },
    },
    {
      name: 'get_chapter_content',
      description:
        'Read the saved text of one chapter by its 1-based chapter number. For the chapter currently being edited, prefer get_preceding_text/get_following_text instead — they read the live draft.',
      parameters: {
        type: 'object',
        properties: {
          chapter: { type: 'number', description: '1-based chapter number, as shown by get_chapter_list.' },
          maxChars: { type: 'number', description: `Character cap for the returned text, 200-${MAX_CONTENT_CHARS}. Defaults to ${DEFAULT_CONTENT_CHARS}.` },
        },
        required: ['chapter'],
      },
    },
    textToolDefinition(
      'get_project_metadata',
      'Read the project metadata: name, genre, target reader, language, theme, chapter count.',
    ),
  ]

  async function executeTool(toolCall: ToolCall): Promise<ToolResult> {
    const respond = (content: string): ToolResult => ({ tool_call_id: toolCall.id, content })
    switch (toolCall.name) {
      case 'get_preceding_text':
        return respond(windowResult('Preceding manuscript text', 'before', snapshot, toolCall.arguments.chars))
      case 'get_following_text':
        return respond(windowResult('Following manuscript text', 'after', snapshot, toolCall.arguments.chars))
      case 'get_selection':
        return respond(snapshot.original.trim()
          ? labeledBlock(
            'Selected passage',
            `${snapshot.original}\n\n(${snapshot.original.length} characters; rewrite exactly this range.)`,
            'No passage is selected.',
          )
          : '[Selected passage]\nThere is no selection: the cursor is an insertion point.')
      case 'get_story_outline':
        return respond(labeledBlock('Story outline and theme', data.storyFacts(), 'The project has no story outline or theme yet.'))
      case 'get_characters':
        return respond(labeledBlock('Character profiles', data.characters(), 'No characters are defined for this project.'))
      case 'get_chapter_context':
        return respond(labeledBlock('Chapter context', data.chapterContext(), 'No chapter-specific context is available.'))
      case 'get_writing_style':
        return respond(labeledBlock('Writing style guide', data.styleGuide(), 'No writing style is configured for this project.'))
      case 'get_chapter_list':
        return respond(chapterListResult(data.chapterBriefs(), toolCall.arguments.offset, toolCall.arguments.limit))
      case 'get_chapter_content':
        return respond(chapterContentResult(
          data.chapterBriefs(),
          data.chapterContent,
          toolCall.arguments.chapter,
          toolCall.arguments.maxChars,
        ))
      case 'get_project_metadata':
        return respond(labeledBlock('Project metadata', data.projectMeta(), 'No project metadata is available.'))
      default:
        return respond(`Unknown tool: ${toolCall.name}. Available tools: ${tools.map(tool => tool.name).join(', ')}.`)
    }
  }

  return { tools, executeTool }
}

function buildTurnMessage(snapshot: InlineManuscriptSnapshot, directive: string): string {
  const target = snapshot.original.trim()
    ? `Selected passage to rewrite (available in full via get_selection):\n${snapshot.original}`
    : snapshot.chapterNumber > 0
      ? 'Target: an insertion point inside the chapter (nothing is selected).'
      : 'Target: an insertion point inside the story bible (nothing is selected).'
  const location = snapshot.chapterNumber > 0
    ? `Chapter ${snapshot.chapterNumber}: ${snapshot.chapterTitle}`
    : `Document: ${snapshot.chapterTitle || 'Story bible'}`
  return [
    location,
    target,
    `Author request:\n${directive.trim()}`,
  ].join('\n\n')
}

export async function runInlineAgentTurn(request: InlineAgentTurnRequest): Promise<InlineAgentTurnResult> {
  const now = Date.now()
  const key = sessionKey(request.facts)
  const freshSystem = buildSessionSystem(request.facts)
  let session = sessions.get(key)
  // Idle past the window, or the frozen project identity changed: new context.
  if (!session || now - session.lastActivity > SESSION_IDLE_MS || session.system !== freshSystem) {
    session = { system: freshSystem, messages: [], lastActivity: now }
    sessions.set(key, session)
  }

  const { tools, executeTool } = buildInlineContextTools(request.snapshot, request.data)
  const result = await runAgentLoop(
    {
      modelRef: request.modelRef,
      // Same stable prefix every turn; the transcript is appended, compacted
      // only by the context transformer, never reordered or trimmed here.
      system: session.system,
      history: session.messages,
      prompt: buildTurnMessage(request.snapshot, request.directive),
      tools,
      executeTool,
      maxTokens: request.maxTokens,
      contextTokens: request.contextTokens,
      temperature: 0.7,
      maxRounds: TURN_MAX_ROUNDS,
      signal: request.signal,
    },
    { onToken: request.onToken, onReasoningToken: request.onReasoningToken },
  )

  // Adopt the post-compaction transcript so tool results survive into the
  // next turn and the window keeps holding across requests.
  session.messages = result.messages.filter(message => message.role !== 'system')
  session.lastActivity = Date.now()

  return {
    text: result.content.trim(),
    compacted: result.compression.compressed,
    savedTokens: result.compression.savedTokens,
  }
}

/** Test/teardown hook: drops every stored inline session. */
export function resetInlineSessions(): void {
  sessions.clear()
}

export const INLINE_SESSION_IDLE_MS = SESSION_IDLE_MS
