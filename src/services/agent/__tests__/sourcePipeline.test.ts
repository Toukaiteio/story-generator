import { describe, expect, it } from 'vitest'
import { AuthorExpert } from '../author'
import { CompilerExpert } from '../compiler'
import { WriterExpert } from '../writer'

const SOURCE = `# 场景 1: 厨房 | 清晨 | 林霜
目标: 拿走信
## 节拍 1: 经过房门
- 动作: 林霜踮脚经过房门。
- 对白: 母亲: 「粥在锅里。」（试探）
## 节拍 2: 拿信
- 留白: 不写明信在哪里。`

const section = (n: number) => `苏晨第${n}次把钥匙放回口袋，推开门。门轴响了一声。`
const parse = (result: any) => JSON.parse(result.content)

function compilerContext(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    language: '中文',
    writingFormat: 'plaintext',
    style: '',
    chapterTitle: '第一章',
    chapterNumber: 1,
    chapterMinWords: 0,
    chapterBeatCount: 3,
    ...overrides,
  }
}

async function compile(context: Record<string, any>, arguments_: Record<string, unknown>) {
  const compiler = new CompilerExpert() as any
  return parse(await compiler.handleToolCall({ id: 'call', name: 'write_chapter', arguments: arguments_ }, context))
}

describe('Chapter Author', () => {
  const author = new AuthorExpert() as any

  it('exposes the source tool next to the story tools and keeps the chapter source out of the prose stream', () => {
    const names = author.getTools().map((tool: any) => tool.name)

    expect(names).toContain('submit_chapter_source')
    expect(names).toContain('create_story_element')
    expect(author.getFinalToolNames({})).toEqual(['submit_chapter_source'])
    expect(author.shouldStreamToolProgress({})).toBe(false)
  })

  it('rejects prose submitted as source and keeps nothing', async () => {
    const context: Record<string, any> = { language: '中文', sourceMinBeats: 2 }
    const result = parse(await author.handleToolCall({
      id: 'call', name: 'submit_chapter_source', arguments: { source: '夜色很美，她想起了很多年前的事。' },
    }, context))

    expect(result).toMatchObject({ accepted: false, error: 'invalid_chapter_source' })
    expect(result.issues.join(' ')).toContain('No beats found')
    expect(context._chapterSource).toBeUndefined()
    expect(context._sourceRejections).toBe(1)
  })

  it('accepts a source with enough beats and stores it in canonical form', async () => {
    const context: Record<string, any> = { language: '中文', sourceMinBeats: 2 }
    const result = parse(await author.handleToolCall({
      id: 'call', name: 'submit_chapter_source', arguments: { source: `\`\`\`\n${SOURCE}\n\`\`\``, summary: '拿信' },
    }, context))

    expect(result).toMatchObject({ accepted: true, beats: 2 })
    expect(context._chapterSource).toContain('## 节拍 2: 拿信')
    expect(context._chapterSource).not.toContain('```')
    expect(context._chapterSummary).toBe('拿信')
    expect(author.shouldStopAfterToolCallRound(context)).toBe(true)
  })

  it('reports a beat shortfall and stops rejecting after two attempts so the chapter can still be written', async () => {
    const context: Record<string, any> = { language: '中文', sourceMinBeats: 6 }
    const call = () => author.handleToolCall({ id: 'call', name: 'submit_chapter_source', arguments: { source: SOURCE } }, context)

    expect(parse(await call()).issues.join(' ')).toContain('at least 6')
    expect(parse(await call()).accepted).toBe(false)
    expect(parse(await call())).toMatchObject({ accepted: true, beats: 2 })
  })

  it('asks for the spec, the beat budget, and no prose', () => {
    const prompt = author.buildPrompt({
      language: '中文',
      chapterTitle: '拿信',
      chapterNumber: 1,
      chapterIndex: 0,
      chapterOutline: { objective: '拿到信' },
      characters: '林霜',
      previousSummary: '',
      elements: '',
      targetBeats: 20,
      minBeats: 16,
      wordsPerBeat: 100,
      sourceExample: '## 节拍 1: 例',
    })

    expect(prompt).toContain('章节源码格式')
    expect(prompt).toContain('不少于 16 个')
    expect(prompt).toContain('## 节拍 1: 例')
    expect(prompt).toContain('submit_chapter_source')
    expect(author.getSystemPrompt()).toContain('You do not write prose')
  })
})

describe('Prose Compiler', () => {
  it('only has the prose tool: it renders the source and cannot change the story', () => {
    const compiler = new CompilerExpert() as any

    expect(compiler.getTools().map((tool: any) => tool.name)).toEqual(['write_chapter'])
    expect(compiler.getSystemPrompt()).toContain('Honor every Withhold')
  })

  it('refuses to finish while source beats are still uncompiled', async () => {
    const context = compilerContext()

    expect(await compile(context, { content: section(1), beatEnd: 1, isComplete: false })).toMatchObject({ success: true, beatEnd: 1 })
    const early = await compile(context, { content: section(2), beatEnd: 2, isComplete: true })

    expect(early).toMatchObject({ accepted: false, error: 'beats_missing' })
    expect(early.message).toContain('第 3 个节拍')
    expect(context._chapterContent).toBe(`${section(1)}\n\n${section(2)}`)
    expect(context._chapterComplete).not.toBe(true)

    const done = await compile(context, { content: section(3), beatEnd: 3, isComplete: true })
    expect(done).toMatchObject({ success: true, isComplete: true, beatEnd: 3 })
    expect(context._chapterComplete).toBe(true)
  })

  it('rejects a section copied from the style reference', async () => {
    const copied = '灶台上的粥糊了底，有一股焦味从锅盖缝里钻出来。'
    const context = compilerContext({ referenceSamples: [`她推开门。${copied}没人回答。`] })
    const result = await compile(context, { content: `林霜停住脚。${copied}她退了出去。`, beatEnd: 1, isComplete: false })

    expect(result).toMatchObject({ accepted: false, error: 'copied_reference' })
    expect(context._chapterContent).toBeUndefined()
  })

  it('recompiles from a beat by replacing the sections compiled for it and after it', async () => {
    const context = compilerContext()
    await compile(context, { content: section(1), beatEnd: 1, isComplete: false })
    await compile(context, { content: section(2), beatEnd: 2, isComplete: false })
    await compile(context, { content: section(3), beatEnd: 3, isComplete: true })

    await compile(context, { content: section(4), fromBeat: 2, beatEnd: 2, isComplete: false })
    expect(context._chapterContent).toBe(`${section(1)}\n\n${section(4)}`)

    const done = await compile(context, { content: section(5), beatEnd: 3, isComplete: true })
    expect(done).toMatchObject({ success: true, isComplete: true })
    expect(context._chapterContent).toBe(`${section(1)}\n\n${section(4)}\n\n${section(5)}`)
  })

  it('tells the compiler how to lengthen a chapter once every beat is compiled', async () => {
    const context = compilerContext({ chapterMinWords: 500 })
    await compile(context, { content: section(1), beatEnd: 1, isComplete: false })
    await compile(context, { content: section(2), beatEnd: 2, isComplete: false })
    const result = await compile(context, { content: section(3), beatEnd: 3, isComplete: true })

    expect(result).toMatchObject({ accepted: false, error: 'chapter_too_short' })
    expect(result.message).toContain('fromBeat: 1')
  })

  it('puts the source and the reference pairs in the prompt', () => {
    const compiler = new CompilerExpert() as any
    const prompt = compiler.buildPrompt(compilerContext({
      chapterSource: SOURCE,
      chapterBeatCount: 2,
      wordsPerBeat: 50,
      chapterMinWords: 2000,
      styleReference: '文风参考\n源码 1:',
      characters: '苏晨',
      language: '中文',
    }))

    expect(prompt).toContain('Chapter source (2 beats)')
    expect(prompt.indexOf('文风参考')).toBeLessThan(prompt.indexOf(SOURCE))
    expect(prompt).toContain('about 9 beats per section')
    expect(prompt).toContain('set isComplete to true only once beat 2 is compiled')
  })
})

describe('direct writer keeps its single-pass behaviour', () => {
  it('rejects a short completion without beat bookkeeping', async () => {
    const writer = new WriterExpert() as any
    const context: Record<string, any> = {
      language: 'Chinese', writingFormat: 'plaintext', style: '', chapterTitle: '第一章', chapterNumber: 1, chapterMinWords: 500,
    }
    const result = parse(await writer.handleToolCall({
      id: 'call', name: 'write_chapter', arguments: { content: section(1), isComplete: true },
    }, context))

    expect(result).toMatchObject({ accepted: false, error: 'chapter_too_short' })
    expect(result.message).not.toContain('fromBeat')
    expect(context._chapterContent).toBe(section(1))
    expect('beatEnd' in result).toBe(false)
  })
})
