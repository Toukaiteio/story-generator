import { describe, expect, it } from 'vitest'
import { getAskUserTool, readAskUserDraft, ASK_USER_TOOL_NAME } from '../askUserTool'

describe('ask user tool', () => {
  it('declares a required question', () => {
    const tool = getAskUserTool()
    expect(tool.name).toBe(ASK_USER_TOOL_NAME)
    expect(tool.parameters.required).toContain('question')
  })

  it('reads a question with context and choices', () => {
    expect(readAskUserDraft({ question: ' Which genre? ', context: ' Needed for outline ', choices: ['Fantasy', '', 'Mystery'] }))
      .toEqual({ question: 'Which genre?', context: 'Needed for outline', choices: ['Fantasy', 'Mystery'] })
  })

  it('rejects an empty question', () => {
    expect(readAskUserDraft({ question: '   ' })).toEqual({ error: 'question is required' })
  })
})
