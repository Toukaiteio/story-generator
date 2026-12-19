import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chapter } from '@/types/chapter'
import type { StoryProject } from '@/types/project'
import type { StyleReferenceSample, WritingStyle } from '@/types/writingStyle'
import { referenceWordsPerBeat } from '@/services/writingStyle/reference'

const state = vi.hoisted(() => ({
  prepareRuntime: vi.fn(),
  decompile: vi.fn(),
  updateStyle: vi.fn(),
  getStyleById: vi.fn(),
  settings: { chapterPipeline: 'source', chapterMinWords: 2000 },
}))

vi.mock('@/services/pipeline/runtime', () => ({
  prepareRuntime: state.prepareRuntime,
  getContextTokens: () => 128000,
  getCanvasContextForChapter: () => '',
  getLinkedKnowledgeBases: () => [],
}))
vi.mock('@/services/pipeline/context', () => ({
  buildCharacterContextForTask: () => '林霜: 主角',
  buildPreviousSummary: () => '',
  buildProjectRelationshipContext: () => '',
}))
vi.mock('@/services/elements', () => ({ buildElementContextForChapter: () => '' }))
vi.mock('@/services/agent/styleDecompiler', () => ({ decompileReference: state.decompile }))
vi.mock('@/stores/provider', () => ({ useProviderStore: () => ({ toolWorkflowSettings: state.settings }) }))
vi.mock('@/stores/writingStyle', () => ({
  useWritingStyleStore: () => ({ getStyleById: state.getStyleById, updateStyle: state.updateStyle }),
}))

import { ChapterCompileError, generateChapterDraft } from '../chapterDraft'

const SOURCE = `# 场景 1: 厨房 | 清晨 | 林霜
目标: 拿走信
## 节拍 1: 经过房门
- 动作: 林霜踮脚经过房门。
## 节拍 2: 拿信
- 留白: 不写明信在哪里。`
const PROSE = '林霜踮脚经过房门，地板第三块响了一下。\n\n她把信塞进袖口，没回头看灶台。'
const REFERENCE = '她推开门。灶台上的粥糊了底，有一股焦味从锅盖缝里钻出来。没人回答。'
const MODEL = { providerId: 'test', modelId: 'decompiler' }

function chapter(index: number, id: string, extra: Partial<Chapter> = {}): Chapter {
  return {
    id,
    index,
    title: `第${index + 1}章`,
    outline: { objective: '', conflict: '', keyEvents: [], characterActions: [], infoReveals: [], endingHook: '' },
    content: '',
    proofreadingIssues: [],
    contentVersions: [],
    polishedContent: '',
    status: 'draft',
    summary: '',
    characterStateUpdates: {},
    createdAt: '',
    updatedAt: '',
    ...extra,
  }
}

function project(extra: Partial<StoryProject> = {}): StoryProject {
  return {
    id: 'p1', name: 'Test', directoryPath: '', theme: '', genre: '', targetReader: '',
    language: '中文', style: '', styleId: '', writingFormat: 'plaintext', chapterCount: 2,
    chapterConfig: { maxChapters: 2 }, constraints: { required: [], forbidden: [] },
    customRequirements: '', elements: [], characters: [], relationshipEvents: [],
    knowledgeBaseIds: [], status: 'draft', generationStage: 'idle', outline: '', summary: '',
    createdAt: '', updatedAt: '',
    chapters: [chapter(0, 'c1'), chapter(1, 'c2')],
    ...extra,
  }
}

type Write = (context: Record<string, any>) => void | Promise<void>

function fakeAgents(overrides: { author?: Write; compiler?: Write } = {}) {
  const order: string[] = []
  const agent = (name: string, write: Write) =>
    vi.fn(async (context: Record<string, any>) => {
      order.push(name)
      await write(context)
      return { content: typeof context._chapterContent === 'string' ? context._chapterContent : '' }
    })
  const author = agent('author', overrides.author ?? ((context) => {
    context._chapterSource = SOURCE
    context._chapterSummary = '拿信'
  }))
  const compiler = agent('compiler', overrides.compiler ?? (async (context) => {
    context._chapterContent = PROSE
    await context._onChapterDraftUpdate?.()
  }))
  const writer = agent('writer', context => { context._chapterContent = PROSE })
  state.prepareRuntime.mockReturnValue({
    authorAgent: { execute: author },
    compilerAgent: { execute: compiler },
    writerAgent: { execute: writer },
    decompilerModel: MODEL,
  })
  return { order, author, compiler, writer }
}

describe('generateChapterDraft', () => {
  beforeEach(() => {
    state.prepareRuntime.mockReset()
    state.decompile.mockReset()
    state.updateStyle.mockReset()
    state.getStyleById.mockReset()
    state.getStyleById.mockReturnValue(undefined)
    state.settings.chapterPipeline = 'source'
    state.settings.chapterMinWords = 2000
  })

  it('authors the source first, then hands it to the compiler', async () => {
    const agents = fakeAgents()
    const tokens: string[] = []
    const drafts: Chapter[] = []

    const result = await generateChapterDraft(
      project(),
      0,
      token => tokens.push(token),
      draft => { drafts.push(draft) },
    )

    expect(agents.order).toEqual(['author', 'compiler'])
    expect(agents.author.mock.calls[0][0]).toMatchObject({ targetBeats: 20, minBeats: 16, wordsPerBeat: 100 })
    expect(agents.compiler.mock.calls[0][0]).toMatchObject({
      chapterSource: SOURCE,
      chapterBeatCount: 2,
      chapterMinWords: 2000,
      chapterSummary: '拿信',
      styleReference: '',
    })
    expect(tokens.join('')).toContain('[Authoring chapter source]')
    expect(tokens.join('')).toContain('[Compiling chapter source: 2 beats]')
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({ content: PROSE, summary: '拿信', status: 'writing' })
    expect(result).toMatchObject({ content: PROSE, summary: '拿信', source: SOURCE, status: 'draft' })
    expect(state.decompile).not.toHaveBeenCalled()
  })

  it('compiles the saved source again without calling the author', async () => {
    const agents = fakeAgents()
    const existing = project({ chapters: [chapter(0, 'c1', { source: `  ${SOURCE}\n`, summary: '旧摘要' })] })

    const result = await generateChapterDraft(existing, 0, undefined, undefined, undefined, { reuseSource: true })

    expect(agents.order).toEqual(['compiler'])
    expect(agents.compiler.mock.calls[0][0]).toMatchObject({ chapterSource: SOURCE, chapterSummary: '旧摘要' })
    expect(result.source).toBe(SOURCE)
  })

  it('decompiles a reference that has no pairs yet and reuses them for the next chapter', async () => {
    const agents = fakeAgents()
    const samples: StyleReferenceSample[] = [{
      text: `${'她'.repeat(50)}。`,
      source: '## 节拍 1: 推门\n- 动作: 她推开门。',
    }]
    const libraryStyle = { id: 's1', reference: REFERENCE, samples: undefined } as WritingStyle
    state.getStyleById.mockReturnValue(libraryStyle)
    state.updateStyle.mockImplementation((id, patch) => Object.assign(libraryStyle, patch))
    state.decompile.mockResolvedValue(samples)
    const styled = project({
      styleId: 's1',
      writingStyleSnapshot: { id: 's1', name: '厨房', content: '', reference: REFERENCE, capturedAt: '' },
    })

    await generateChapterDraft(styled, 0)
    await generateChapterDraft(styled, 1)

    expect(state.decompile).toHaveBeenCalledTimes(1)
    expect(state.decompile.mock.calls[0][0]).toBe(REFERENCE)
    expect(state.updateStyle).toHaveBeenCalledWith('s1', { samples })
    expect(referenceWordsPerBeat(samples)).not.toBe(100)
    expect(agents.compiler.mock.calls[0][0]).toMatchObject({
      referenceSamples: [samples[0].text],
      wordsPerBeat: referenceWordsPerBeat(samples),
    })
    expect(agents.author.mock.calls[0][0].sourceExample).toContain('节拍 1: 推门')
  })

  it('stops before compiling when the author returns no source', async () => {
    const agents = fakeAgents({ author: () => {} })

    await expect(generateChapterDraft(project(), 0)).rejects.toThrow('returned no chapter source')
    expect(agents.order).toEqual(['author'])
  })

  it('reports a failed compile together with the source that would be lost', async () => {
    const agents = fakeAgents({ compiler: async () => { throw new Error('provider timeout') } })

    const fresh = await generateChapterDraft(project(), 0).catch((error: any) => error)
    expect(fresh).toBeInstanceOf(ChapterCompileError)
    expect(fresh).toMatchObject({ name: 'ChapterCompileError', message: 'provider timeout', source: SOURCE })

    const saved = project({ chapters: [chapter(0, 'c1', { source: SOURCE })] })
    const rerun = await generateChapterDraft(saved, 0, undefined, undefined, undefined, { reuseSource: true }).catch((error: any) => error)
    expect(rerun).toMatchObject({ name: 'Error', message: 'provider timeout' })
    expect(agents.order).toEqual(['author', 'compiler', 'compiler'])
  })

  it('keeps the single-pass writer for the direct pipeline', async () => {
    const agents = fakeAgents()
    state.settings.chapterPipeline = 'direct'

    const result = await generateChapterDraft(project(), 0)

    expect(agents.order).toEqual(['writer'])
    expect(result.content).toBe(PROSE)
    expect(result.source).toBeUndefined()

    await generateChapterDraft(project(), 0, undefined, undefined, undefined, { pipeline: 'source' })
    expect(agents.order).toEqual(['writer', 'author', 'compiler'])
  })
})
