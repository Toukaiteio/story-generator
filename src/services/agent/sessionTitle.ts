import type { ChatMessage, ProviderModelRef } from '@/types/provider'
import { providerManager } from '@/services/provider'

export type SessionTitleSource = 'fallback' | 'auto' | 'manual'

export interface SessionTitleInput {
  userPrompt: string
  assistantReply?: string
  projectName?: string
  language?: string
}

export interface GenerateSessionTitleOptions extends SessionTitleInput {
  modelRef: ProviderModelRef
  signal?: AbortSignal
  timeoutMs?: number
}

const SESSION_TITLE_TIMEOUT_MS = 15_000
const MAX_PROMPT_EXCERPT_CHARS = 600
const FALLBACK_CJK_MAX_CHARS = 24
const FALLBACK_LATIN_MAX_CHARS = 48
const GENERATED_CJK_MAX_CHARS = 20
const GENERATED_LATIN_MAX_CHARS = 56

const CJK_PATTERN = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g
const THINK_BLOCK_PATTERN = /<think>[\s\S]*?<\/think>/gi
const PREFIX_PATTERN = /^(?:title|topic|summary|subject|conversation title|session title|标题|主题|摘要|对话标题)\s*[:：\-—]\s*/i
const MARKDOWN_LEAD_PATTERN = /^(?:#+\s*|[-*•]\s*|\d+[.)、]\s*)/
const WRAPPER_CHARS_PATTERN = /^["'`*_“”‘’「」『』《》【】\s]+|["'`*_“”‘’「」『』《》【】\s]+$/g
const TRAILING_PUNCTUATION_PATTERN = /[。！!？?；;，,：:.]+$/
const GENERIC_TITLES = new Set([
  'new chat',
  'new story',
  'untitled',
  'untitled chat',
  'conversation',
  '新对话',
  '新故事',
  '未命名',
  '无标题',
  '对话',
])

const SYSTEM_PROMPT = [
  'Generate a concise title for this conversation.',
  '- Match the language of the user message (Chinese for Chinese, English for English).',
  '- Aim for 4 to 10 Chinese characters, or 3 to 6 English words.',
  '- Capture the core intent as a short noun or verb phrase, not a full sentence.',
  '- Output only the title text: no quotes, no prefixes, no markdown, no trailing punctuation.',
].join('\n')

function isCjkDominant(text: string): boolean {
  const matches = text.match(CJK_PATTERN)
  if (!matches) return false
  return matches.length >= 3 || matches.length / Math.max(1, text.length) >= 0.3
}

function truncateTitle(text: string, maxCjk: number, maxLatin: number): string {
  if (isCjkDominant(text)) {
    if (text.length <= maxCjk) return text
    return `${text.slice(0, maxCjk - 1).trimEnd()}…`
  }
  if (text.length <= maxLatin) return text
  const slice = text.slice(0, maxLatin - 1)
  const lastSpace = slice.lastIndexOf(' ')
  const cut = lastSpace >= Math.floor(maxLatin * 0.5) ? slice.slice(0, lastSpace) : slice
  return `${cut.trimEnd()}…`
}

function clipExcerpt(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (normalized.length <= MAX_PROMPT_EXCERPT_CHARS) return normalized
  return `${normalized.slice(0, MAX_PROMPT_EXCERPT_CHARS)}…`
}

/** Immediate display title derived from the first user prompt before AI summarization completes. */
export function deriveFallbackSessionTitle(raw: string): string {
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .find(Boolean) ?? ''
  const normalized = cleaned
    .replace(MARKDOWN_LEAD_PATTERN, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!normalized) return ''
  return truncateTitle(normalized, FALLBACK_CJK_MAX_CHARS, FALLBACK_LATIN_MAX_CHARS)
}

/** Sanitizes raw LLM output into a clean single-line session title, or empty string if unusable. */
export function cleanGeneratedSessionTitle(raw: string): string {
  const withoutThinking = raw.replace(THINK_BLOCK_PATTERN, '').trim()
  const firstLine = withoutThinking
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .find(Boolean) ?? ''
  if (!firstLine) return ''

  let title = firstLine
    .replace(MARKDOWN_LEAD_PATTERN, '')
    .replace(PREFIX_PATTERN, '')
    .replace(WRAPPER_CHARS_PATTERN, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(TRAILING_PUNCTUATION_PATTERN, '')
    .replace(WRAPPER_CHARS_PATTERN, '')
    .trim()

  if (!title || GENERIC_TITLES.has(title.toLowerCase())) return ''
  return truncateTitle(title, GENERATED_CJK_MAX_CHARS, GENERATED_LATIN_MAX_CHARS)
}

export function buildSessionTitlePrompt(input: SessionTitleInput): ChatMessage[] {
  const lines: string[] = []
  if (input.projectName?.trim()) lines.push(`Project: ${input.projectName.trim()}`)
  lines.push(`User message:\n${clipExcerpt(input.userPrompt)}`)
  if (input.assistantReply?.trim()) {
    lines.push(`Assistant reply:\n${clipExcerpt(input.assistantReply)}`)
  }
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: lines.join('\n\n') },
  ]
}

export async function generateSessionTitle(
  options: GenerateSessionTitleOptions,
  chatFn: typeof providerManager.chat = (...args) => providerManager.chat(...args),
): Promise<string> {
  if (!options.userPrompt.trim()) return ''
  const controller = new AbortController()
  const timeoutMs = options.timeoutMs ?? SESSION_TITLE_TIMEOUT_MS
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onCallerAbort = () => controller.abort()
  options.signal?.addEventListener('abort', onCallerAbort, { once: true })

  try {
    const messages = buildSessionTitlePrompt(options)
    const raw = await chatFn(messages, options.modelRef, 256, 0.3, controller.signal)
    return cleanGeneratedSessionTitle(raw)
  } catch {
    return ''
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onCallerAbort)
  }
}
