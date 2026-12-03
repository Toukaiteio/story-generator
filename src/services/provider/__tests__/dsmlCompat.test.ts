import { describe, expect, it } from 'vitest'
import { applyDsmlCompatToFunctionResponse } from '../dsmlCompat'

describe('applyDsmlCompatToFunctionResponse', () => {
  it('keeps reasoning-only responses free of assistant prose', () => {
    const response = applyDsmlCompatToFunctionResponse({
      content: null,
      reasoning_content: 'The user asks to fix "suspected" and "nearer". I should read chapter 1 first.',
      tool_calls: [],
      finish_reason: 'stop',
    })

    expect(response.content).toBeNull()
    expect(response.reasoning_content).toContain('The user asks')
  })

  it('never replaces real content with reasoning', () => {
    const response = applyDsmlCompatToFunctionResponse({
      content: '第一章已经修正完成。',
      reasoning_content: 'I should fix two words and keep everything else intact.',
      tool_calls: [],
      finish_reason: 'stop',
    })

    expect(response.content).toBe('第一章已经修正完成。')
  })

  it('still recovers DSML tool calls from reasoning without promoting the reasoning', () => {
    const response = applyDsmlCompatToFunctionResponse({
      content: null,
      reasoning_content: '<|DSML|invoke name="read_chapter_content"><|DSML|parameter name="chapterIndex">1</|DSML|parameter></|DSML|invoke>',
      tool_calls: [],
      finish_reason: 'stop',
    })

    expect(response.content).toBeNull()
    expect(response.tool_calls).toHaveLength(1)
    expect(response.tool_calls[0]).toMatchObject({ name: 'read_chapter_content', arguments: { chapterIndex: 1 } })
  })
})
