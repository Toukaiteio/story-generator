import { describe, expect, it } from 'vitest'
import { readReasoningText } from '../openai'

describe('readReasoningText', () => {
  it('reads reasoning_content and the reasoning aliases relays use', () => {
    expect(readReasoningText({ reasoning_content: 'deepseek style' })).toBe('deepseek style')
    expect(readReasoningText({ reasoning: 'openrouter style' })).toBe('openrouter style')
    expect(readReasoningText({ thinking: 'anthropic style' })).toBe('anthropic style')
  })

  it('joins reasoning_details text fragments', () => {
    expect(readReasoningText({
      reasoning_details: [
        { type: 'reasoning.text', text: 'first ' },
        { type: 'reasoning.text', text: 'second' },
      ],
    })).toBe('first second')
  })

  it('ignores missing or non-string fields', () => {
    expect(readReasoningText(null)).toBe('')
    expect(readReasoningText({ reasoning: { text: 'nested' } })).toBe('')
    expect(readReasoningText({ content: 'plain text' })).toBe('')
  })
})
