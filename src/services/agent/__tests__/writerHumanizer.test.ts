import { describe, expect, it } from 'vitest'
import { WriterExpert } from '../writer'

function makeContext(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    language: 'Chinese',
    writingFormat: 'plaintext',
    style: '',
    chapterTitle: '第一章',
    chapterNumber: 1,
    chapterMinWords: 0,
    ...overrides,
  }
}

async function writeSection(context: Record<string, any>, content: string, isComplete = false) {
  const writer = new WriterExpert() as any
  const result = await writer.handleToolCall({
    id: 'call-1',
    name: 'write_chapter',
    arguments: { content, isComplete },
  }, context)
  return JSON.parse(result.content)
}

describe('writer generation-time humanizer gate', () => {
  it('rejects a Chinese section with a high-confidence AI tell before it enters the chapter', async () => {
    const context = makeContext()
    const result = await writeSection(context, '她眼中闪过一丝慌乱，随后低下头。')

    expect(result).toMatchObject({ accepted: false, error: 'ai_writing_tells' })
    expect(result.findings).toContain('zh-eye-cliche')
    expect(context._chapterContent).toBeUndefined()
    expect(context._chapterDraftChunks).toBeUndefined()
    expect(context._humanizerRejections).toBe(1)
  })

  it('accepts a clean section and resets the rejection counter', async () => {
    const context = makeContext()
    const result = await writeSection(context, '苏晨把钥匙放回口袋，推开门。门轴响了一声。')

    expect(result).toMatchObject({ success: true, isComplete: false })
    expect(context._chapterContent).toContain('苏晨把钥匙放回口袋')
    expect(context._humanizerRejections).toBe(0)
  })

  it('accepts the section after two rejected rewrites to avoid stalling the chapter', async () => {
    const context = makeContext()
    expect((await writeSection(context, '她眼中闪过一丝慌乱。')).error).toBe('ai_writing_tells')
    expect((await writeSection(context, '她眼中闪过一丝慌乱。')).error).toBe('ai_writing_tells')
    const third = await writeSection(context, '她眼中闪过一丝慌乱。')

    expect(third).toMatchObject({ success: true })
    expect(context._humanizerRejections).toBe(0)
  })
})

describe('writer prompt carries the rules before generation', () => {
  it('ends the user prompt with the Chinese pre-send checklist', () => {
    const writer = new WriterExpert() as any
    const prompt = writer.buildPrompt(makeContext({
      chapterOutline: { objective: '测试', conflict: '', keyEvents: [], characterActions: [], infoReveals: [], endingHook: '' },
      characters: '',
      previousSummary: '',
      elements: '',
    }))

    expect(prompt).toContain('逐句检查')
    expect(prompt).toContain('不是……而是……')
    expect(prompt.indexOf('逐句检查')).toBeLessThan(prompt.indexOf('Use the write_chapter tool'))
  })

  it('puts the anti-AI rules in the writer system prompt', () => {
    const writer = new WriterExpert() as any
    const system = writer.getSystemPrompt()
    expect(system).toContain('stock phrases')
    expect(system).toContain('summary closer')
    expect(system).toContain('Shows emotion through action')
  })
})
