import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  streamWithTools: vi.fn(),
}))

vi.mock('@/services/provider', () => ({
  providerManager: { streamWithTools: mocks.streamWithTools, stream: vi.fn() },
}))

import { createProviderStream } from '../piStream'

const model = {
  id: 'inkling-2-small',
  name: 'inkling-2-small',
  api: 'openai-completions',
  provider: 'yoseirouter',
  baseUrl: 'https://example.invalid/v1',
  reasoning: true,
  input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 100000,
  maxTokens: 4096,
} as any

const tool = {
  name: 'read_chapter_content',
  description: 'Read a chapter',
  parameters: { type: 'object', properties: { chapterIndex: { type: 'number' } }, required: ['chapterIndex'] },
} as any

async function collectEvents() {
  const stream = createProviderStream(
    { providerId: 'yoseirouter', modelId: 'inkling-2-small' },
    model,
    () => null,
    {
      modelRef: { providerId: 'yoseirouter', modelId: 'inkling-2-small' },
      messages: [],
      tools: [tool],
      maxTokens: 4096,
      temperature: 0.7,
    },
    { systemPrompt: '', messages: [], tools: [tool] } as any,
  )
  const events: any[] = []
  for await (const event of stream) events.push(event)
  return events
}

describe('createProviderStream reasoning separation', () => {
  beforeEach(() => { mocks.streamWithTools.mockReset() })

  it('never turns a reasoning-only completion into assistant text', async () => {
    mocks.streamWithTools.mockImplementation(async (_messages: any, _model: any, _tools: any, callbacks: any) => {
      callbacks.onReasoningToken('The user asks to fix two words.')
      callbacks.onComplete({
        content: null,
        reasoning_content: 'The user asks to fix two words.',
        tool_calls: [],
        finish_reason: 'stop',
      })
    })

    const events = await collectEvents()
    expect(events.some(event => event.type === 'text_delta')).toBe(false)
    const done = events.find(event => event.type === 'done')
    expect(done.message.content).toEqual([{ type: 'thinking', thinking: 'The user asks to fix two words.' }])
  })

  it('drops a final content echo that duplicates the reasoning', async () => {
    mocks.streamWithTools.mockImplementation(async (_messages: any, _model: any, _tools: any, callbacks: any) => {
      callbacks.onReasoningToken('The user asks to fix two words.')
      callbacks.onComplete({
        content: 'The user asks to fix two words.',
        reasoning_content: 'The user asks to fix two words.',
        tool_calls: [],
        finish_reason: 'stop',
      })
    })

    const events = await collectEvents()
    expect(events.some(event => event.type === 'text_delta')).toBe(false)
    const done = events.find(event => event.type === 'done')
    expect(done.message.content).toEqual([{ type: 'thinking', thinking: 'The user asks to fix two words.' }])
  })
})
