import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const mocks = vi.hoisted(() => ({ streamWithTools: vi.fn(), stream: vi.fn() }))

vi.mock('@/services/provider', () => ({
  providerManager: {
    getModelConfigForRef: () => ({
      provider: { id: 'mock', type: 'openai', baseUrl: 'http://127.0.0.1:1/v1' },
      model: { id: 'mock-model', name: 'Mock', reasoning: { enabled: false, effort: 'low' }, contextTokens: 32000, maxTokens: 4096 },
    }),
    streamWithTools: mocks.streamWithTools,
    stream: mocks.stream,
  },
}))

import { AuthorExpert } from '../author'
import { CompilerExpert } from '../compiler'
import { WriterExpert } from '../writer'

const SOURCE = `# 场景 1: 厨房 | 清晨 | 林霜
## 节拍 1: 经过房门
- 动作: 林霜踮脚经过房门。
## 节拍 2: 拿信
- 动作: 她把信塞进袖口。`
const FIRST = '林霜踮脚经过房门，地板第三块响了一下。'
const SECOND = '她把信塞进袖口，没回头看灶台。'

type Scripted = { tool: string; args: Record<string, unknown> } | { text: string }

function scriptStream(responses: Scripted[]) {
  let index = 0
  mocks.streamWithTools.mockImplementation(async (_messages: any, _modelRef: any, _tools: any, callbacks: any) => {
    const next = responses[Math.min(index++, responses.length - 1)]
    if ('text' in next) {
      callbacks.onComplete({ content: next.text, reasoning_content: null, tool_calls: [], finish_reason: 'stop' })
      return
    }
    const toolCall = { id: `call-${index}`, name: next.tool, arguments: next.args }
    callbacks.onToolCall(toolCall)
    callbacks.onComplete({ content: null, reasoning_content: null, tool_calls: [toolCall], finish_reason: 'tool_calls' })
  })
}

function modelOf(agent: { setModel: (...args: any[]) => void }) {
  agent.setModel({ providerId: 'mock', modelId: 'mock-model' }, 4096, 0.5, 32000)
}

function chapterContext(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    language: '中文', writingFormat: 'plaintext', style: '', chapterTitle: '第一章', chapterNumber: 1,
    chapterMinWords: 0, chapterSource: SOURCE, chapterBeatCount: 2, wordsPerBeat: 100, chapterSummary: '拿信',
    ...overrides,
  }
}

describe('section writer tool loop', () => {
  beforeEach(() => {
    mocks.streamWithTools.mockReset()
    mocks.stream.mockReset()
    setActivePinia(createPinia())
  })

  it('keeps the compiler running across sections until every beat is compiled', async () => {
    scriptStream([
      { tool: 'write_chapter', args: { content: FIRST, beatEnd: 1, isComplete: false } },
      { tool: 'write_chapter', args: { content: SECOND, beatEnd: 2, isComplete: true } },
    ])
    const compiler = new CompilerExpert() as any
    modelOf(compiler)
    const context = chapterContext()

    await compiler.execute(context)

    expect(mocks.streamWithTools).toHaveBeenCalledTimes(2)
    expect(context._chapterComplete).toBe(true)
    expect(context._chapterContent).toBe(`${FIRST}\n\n${SECOND}`)
  })

  it('keeps the direct writer running across sections too', async () => {
    scriptStream([
      { tool: 'write_chapter', args: { content: FIRST, isComplete: false } },
      { tool: 'write_chapter', args: { content: SECOND, isComplete: true } },
    ])
    const writer = new WriterExpert() as any
    modelOf(writer)
    const context: Record<string, any> = {
      language: '中文', writingFormat: 'plaintext', style: '', chapterTitle: '第一章', chapterNumber: 1, chapterMinWords: 0,
    }

    await writer.execute(context)

    expect(mocks.streamWithTools).toHaveBeenCalledTimes(2)
    expect(context._chapterComplete).toBe(true)
    expect(context._chapterContent).toBe(`${FIRST}\n\n${SECOND}`)
  })

  it('refuses a chapter the model stops writing before it is complete', async () => {
    scriptStream([
      { tool: 'write_chapter', args: { content: FIRST, beatEnd: 1, isComplete: false } },
      { text: '已经写完了。' },
    ])
    const compiler = new CompilerExpert() as any
    modelOf(compiler)
    const context = chapterContext()

    await expect(compiler.execute(context)).rejects.toThrow(/not complete/)
  })

  it('keeps running after a tool call fails argument validation', async () => {
    scriptStream([
      { tool: 'update_todolist', args: { items: [{ id: '1' }] } },
      { tool: 'write_chapter', args: { content: FIRST, beatEnd: 1, isComplete: false } },
      { tool: 'write_chapter', args: { content: SECOND, beatEnd: 2, isComplete: true } },
    ])
    const compiler = new CompilerExpert() as any
    modelOf(compiler)
    const context = chapterContext()
    const tokens: string[] = []

    await compiler.execute(context, (token: string) => tokens.push(token))

    expect(context._chapterComplete).toBe(true)
    expect(context._chapterContent).toBe(`${FIRST}\n\n${SECOND}`)
    expect(tokens.join('')).toContain('[Tool update_todolist failed:')
  })

  it('still ends a single-shot final tool agent after its final tool runs', async () => {
    scriptStream([
      { tool: 'submit_chapter_source', args: { source: SOURCE, summary: '拿信' } },
    ])
    const author = new AuthorExpert() as any
    modelOf(author)
    const context: Record<string, any> = { language: '中文', sourceMinBeats: 2 }

    await author.execute(context)

    expect(mocks.streamWithTools).toHaveBeenCalledTimes(1)
    expect(context._chapterSource).toContain('## 节拍 2')
  })
})
