import { describe, expect, it } from 'vitest'
import {
  parseToolFeedback,
  toolCancelled,
  toolFailure,
  toolSuccess,
} from '../toolFeedback'

describe('tool feedback', () => {
  it('names the tool, the failure, and the recovery hint', () => {
    const raw = toolFailure('write_chapter_draft', 'chapter_not_found', 'Chapter 9 does not exist.', {
      hint: 'Call read_chapters first.',
      target: 'chapter 9',
      changed: false,
    })
    const parsed = JSON.parse(raw)
    expect(parsed.ok).toBe(false)
    expect(parsed.error).toMatchObject({
      tool: 'write_chapter_draft',
      code: 'chapter_not_found',
      message: 'Chapter 9 does not exist.',
      hint: 'Call read_chapters first.',
      target: 'chapter 9',
      changed: false,
    })
  })

  it('marks user aborts as cancelled, not as a tool failure', () => {
    const raw = toolCancelled('write_chapter_draft', 'The user stopped the run.')
    const parsed = JSON.parse(raw)
    expect(parsed.cancelled).toBe(true)
    expect(parsed.error.code).toBe('user_aborted')
    expect(parseToolFeedback(raw)).toMatchObject({
      ok: false,
      cancelled: true,
      message: 'The user stopped the run.',
    })
  })

  it('reads legacy error payloads and plain text details', () => {
    expect(parseToolFeedback(JSON.stringify({ error: 'Aborted' }))).toMatchObject({
      ok: false,
      cancelled: true,
      message: 'The user stopped the run before this tool finished.',
    })
    expect(parseToolFeedback('Command failed: file locked')).toMatchObject({
      ok: false,
      message: 'Command failed: file locked',
    })
  })

  it('recognizes success payloads', () => {
    expect(parseToolFeedback(toolSuccess({ accepted: true }))).toMatchObject({ ok: true, cancelled: false })
  })
})
