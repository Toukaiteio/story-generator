import type { ToolDefinition } from '@/services/provider/tools'

export const ASK_USER_TOOL_NAME = 'ask_user'

export function getAskUserTool(): ToolDefinition {
  return {
    name: ASK_USER_TOOL_NAME,
    description:
      'Ask the user a question when a requirement is ambiguous or a decision changes the direction of the story. '
      + 'The conversation pauses until the user answers, so ask only what you cannot reasonably decide yourself. '
      + 'Group related questions into one call.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'The concrete question to ask the user.' },
        context: { type: 'string', description: 'Brief context explaining why the answer matters.' },
        choices: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional suggested answers the user can pick from.',
        },
      },
      required: ['question'],
    },
  }
}

export interface AskUserDraft {
  question: string
  context: string
  choices: string[]
}

export function readAskUserDraft(args: Record<string, any>): AskUserDraft | { error: string } {
  const question = typeof args.question === 'string' ? args.question.trim() : ''
  if (!question) return { error: 'question is required' }
  const context = typeof args.context === 'string' ? args.context.trim() : ''
  const choices = Array.isArray(args.choices)
    ? args.choices.filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0)
    : []
  return { question, context, choices }
}
