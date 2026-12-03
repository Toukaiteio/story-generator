/**
 * Tool results are the only channel the model sees. Every failure carries the
 * tool name, what was attempted, why it failed, and whether project data
 * changed, so the model can recover or report a precise error.
 */
export interface ToolErrorInfo {
  tool: string
  code: string
  message: string
  hint?: string
  target?: string
  received?: unknown
  changed: boolean
}

export interface ToolFailureOptions {
  hint?: string
  target?: string
  received?: unknown
  changed?: boolean
}

export interface ParsedToolFeedback {
  ok: boolean
  cancelled: boolean
  message: string
  hint?: string
}

export function toolFailure(tool: string, code: string, message: string, options: ToolFailureOptions = {}): string {
  const error: ToolErrorInfo = {
    tool,
    code,
    message,
    changed: options.changed ?? false,
  }
  if (options.hint) error.hint = options.hint
  if (options.target) error.target = options.target
  if (options.received !== undefined) error.received = options.received
  return JSON.stringify({ ok: false, error })
}

export function toolCancelled(tool: string, message: string, options: ToolFailureOptions = {}): string {
  const error: ToolErrorInfo = {
    tool,
    code: 'user_aborted',
    message,
    hint: options.hint ?? 'Do not retry; wait for the next user instruction.',
    changed: options.changed ?? false,
  }
  if (options.target) error.target = options.target
  return JSON.stringify({ ok: false, cancelled: true, error })
}

export function toolSuccess(data: Record<string, unknown>): string {
  return JSON.stringify({ ok: true, ...data })
}

/** Reads the human-readable failure out of a stored tool result. */
export function parseToolFeedback(raw: string | null | undefined): ParsedToolFeedback | null {
  const text = (raw ?? '').trim()
  if (!text) return null
  if (!text.startsWith('{')) return { ok: false, cancelled: false, message: text }

  try {
    const parsed = JSON.parse(text)
    const cancellation = parsed?.cancelled === true
    const error = parsed?.error
    const message = typeof error === 'string'
      ? error
      : typeof error?.message === 'string'
        ? error.message
        : ''
    // Transcripts written before the cancellation contract only say "Aborted".
    if (!cancellation && message === 'Aborted') {
      return {
        ok: false,
        cancelled: true,
        message: 'The user stopped the run before this tool finished.',
      }
    }
    return {
      ok: !cancellation && parsed?.ok !== false && !message,
      cancelled: cancellation,
      message,
      hint: typeof error?.hint === 'string' ? error.hint : undefined,
    }
  } catch {
    return { ok: false, cancelled: false, message: text }
  }
}
