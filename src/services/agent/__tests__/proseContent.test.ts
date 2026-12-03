import { describe, expect, it } from 'vitest'
import { proseFromContent, textFromContent } from '../piMessages'

describe('proseFromContent', () => {
  it('keeps only text blocks so thinking never leaks into assistant prose', () => {
    const content = [
      { type: 'thinking', thinking: 'The user asked to expand chapter 1...' },
      { type: 'text', text: '第一章已经扩写完成。' },
      { type: 'thinking', thinking: 'Check the outline next.' },
    ]
    expect(proseFromContent(content)).toBe('第一章已经扩写完成。')
    expect(textFromContent(content)).toContain('The user asked')
  })

  it('returns plain strings unchanged and ignores malformed input', () => {
    expect(proseFromContent('plain response')).toBe('plain response')
    expect(proseFromContent(null)).toBe('')
    expect(proseFromContent([{ type: 'toolCall', name: 'read_chapters' }])).toBe('')
  })

  it('joins multiple text blocks without losing order', () => {
    const content = [
      { type: 'text', text: 'first ' },
      { type: 'thinking', thinking: 'skip me' },
      { type: 'text', text: 'second' },
    ]
    expect(proseFromContent(content)).toBe('first second')
  })
})
