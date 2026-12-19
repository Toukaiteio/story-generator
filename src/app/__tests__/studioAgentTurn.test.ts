import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoryProject } from '@/types/project'

const mocks = vi.hoisted(() => ({
  loop: vi.fn(),
  generateChapterDraft: vi.fn(),
}))

vi.mock('@/services/agent/loop', () => ({ runAgentLoop: mocks.loop }))
vi.mock('@/app/data', () => ({
  useStoryProject: () => ({ updateProject: vi.fn() }),
  useWritingStyleLibrary: () => ({ styles: [] }),
}))
vi.mock('@/services/pipeline/chapterGeneration', () => ({
  generateChapterDraft: mocks.generateChapterDraft,
}))
vi.mock('@/app/modelResolver', () => ({
  resolveModel: () => ({
    modelRef: { providerId: 'test', modelId: 'test' },
    contextTokens: null,
    maxTokens: 1024,
  }),
}))

import { runStudioAgentTurn } from '../agent'

function makeProject(): StoryProject {
  return {
    id: 'p1', name: 'Test', directoryPath: '', theme: '', genre: '', targetReader: '',
    language: 'zh', style: '', styleId: '', writingFormat: 'plaintext', chapterCount: 1,
    chapterConfig: { maxChapters: 1 }, constraints: { required: [], forbidden: [] },
    customRequirements: '', elements: [], characters: [], relationshipEvents: [],
    knowledgeBaseIds: [], status: 'draft', generationStage: 'idle', outline: '', summary: '',
    createdAt: '', updatedAt: '',
    chapters: [{
      id: 'c1', index: 0, title: 'Opening', content: 'Old prose',
      outline: { objective: '', conflict: '', keyEvents: [], characterActions: [], infoReveals: [], endingHook: '' },
      proofreadingIssues: [], contentVersions: [], polishedContent: '', status: 'draft',
      summary: '', characterStateUpdates: {}, createdAt: '', updatedAt: '',
    }],
  }
}

async function startTurn(options: {
  project?: StoryProject
  getProject?: () => StoryProject
  signal?: AbortSignal
  onTodoList?: (items: any[]) => void
  onProposal?: (proposal: any) => Promise<any>
} = {}) {
  const project = options.project ?? makeProject()
  let captured: any = null
  mocks.loop.mockImplementationOnce(async (request: any) => {
    captured = request
    return { content: 'done', messages: [{ role: 'assistant', content: 'done' }] }
  })
  await runStudioAgentTurn({
    prompt: 'go',
    history: [],
    project,
    getProject: options.getProject ?? (() => project),
    signal: options.signal,
    onTodoList: options.onTodoList,
    onProposal: options.onProposal,
  })
  return captured
}

describe('runStudioAgentTurn tool results', () => {
  beforeEach(() => {
    mocks.loop.mockReset()
    mocks.generateChapterDraft.mockReset()
  })

  it('reads the live project after a proposal is applied in the same turn', async () => {
    let project = makeProject()
    const onProposal = vi.fn(async (proposal: any) => {
      if (proposal.kind === 'set_bible') project = { ...project, theme: proposal.theme }
      return { accepted: true }
    })
    const request = await startTurn({ project, getProject: () => project, onProposal })

    const before = await request.executeTool({ id: '1', name: 'read_story_bible', arguments: {} })
    expect(before.content).toContain('Theme: (unset)')

    const write = await request.executeTool({ id: '2', name: 'propose_story_bible', arguments: { theme: 'Grief' } })
    expect(JSON.parse(write.content)).toMatchObject({ ok: true, accepted: true, applied: true })
    expect(onProposal).toHaveBeenCalledWith(expect.objectContaining({ kind: 'set_bible', theme: 'Grief' }), '2')

    const after = await request.executeTool({ id: '3', name: 'read_story_bible', arguments: {} })
    expect(after.content).toContain('Theme: Grief')
  })

  it('names the tool, target, and recovery hint on read failures', async () => {
    const request = await startTurn()
    const missing = await request.executeTool({ id: '1', name: 'read_chapter_content', arguments: { chapterIndex: 9 } })
    const parsed = JSON.parse(missing.content)
    expect(parsed.ok).toBe(false)
    expect(parsed.error).toMatchObject({ tool: 'read_chapter_content', code: 'chapter_not_found' })
    expect(parsed.error.message).toContain('Chapter 9 does not exist')
    expect(parsed.error.hint).toContain('read_chapters')

    const invalid = await request.executeTool({ id: '2', name: 'write_chapter_draft', arguments: { chapterIndex: 0 } })
    const invalidError = JSON.parse(invalid.content).error
    expect(invalidError).toMatchObject({ tool: 'write_chapter_draft', code: 'invalid_arguments' })
    expect(invalidError.message).toContain('chapterIndex=0')
  })

  it('reports a failed apply instead of accepted', async () => {
    const request = await startTurn({
      onProposal: async () => ({ accepted: false, error: 'disk full' }),
    })
    const result = await request.executeTool({ id: '1', name: 'propose_story_bible', arguments: { theme: 'Grief' } })
    const parsed = JSON.parse(result.content)
    expect(parsed.error).toMatchObject({ code: 'apply_failed', changed: false })
    expect(parsed.error.message).toContain('disk full')
  })

  it('reports a user abort as cancelled with no false failure message', async () => {
    mocks.generateChapterDraft.mockImplementationOnce(() => new Promise(() => {}))
    const controller = new AbortController()
    const request = await startTurn({ signal: controller.signal })

    const pending = request.executeTool({ id: '1', name: 'write_chapter_draft', arguments: { chapterIndex: 1 } })
    await Promise.resolve()
    controller.abort()
    const result = await pending
    const parsed = JSON.parse(result.content)
    expect(result.cancelled).toBe(true)
    expect(parsed.cancelled).toBe(true)
    expect(parsed.error).toMatchObject({ tool: 'write_chapter_draft', code: 'user_aborted' })
    expect(parsed.error.message).toContain('stopped the run')
  })

  it('keeps the authored chapter source when compiling it fails', async () => {
    const onProposal = vi.fn(async () => ({ accepted: true }))
    const request = await startTurn({ onProposal })
    mocks.generateChapterDraft.mockImplementationOnce(() => Promise.reject(
      Object.assign(new Error('provider timeout'), { name: 'ChapterCompileError', source: '## 节拍 1: 开门\n- 动作: 林霜推门。' }),
    ))

    const result = await request.executeTool({ id: '1', name: 'write_chapter_draft', arguments: { chapterIndex: 1 } })
    const parsed = JSON.parse(result.content)

    expect(parsed.error).toMatchObject({ code: 'generation_failed', changed: true })
    expect(parsed.error.hint).toContain('reuseSource true')
    expect(onProposal).toHaveBeenCalledWith(expect.objectContaining({ kind: 'set_chapter_source', chapterIndex: 1 }), '1')
  })

  it('reports a failed draft as an unchanged failure when no source was authored', async () => {
    const request = await startTurn()
    mocks.generateChapterDraft.mockImplementationOnce(() => Promise.reject(new Error('provider timeout')))

    const result = await request.executeTool({ id: '1', name: 'write_chapter_draft', arguments: { chapterIndex: 1 } })
    const parsed = JSON.parse(result.content)

    expect(parsed.error).toMatchObject({ code: 'generation_failed', changed: false })
    expect(parsed.error.hint).toContain('No chapter content was saved')
  })

  it('executes targeted edit_chapter_content and reports missing matches cleanly', async () => {
    const onProposal = vi.fn(async () => ({ accepted: true }))
    const request = await startTurn({ onProposal })

    const missing = await request.executeTool({
      id: 'e1',
      name: 'edit_chapter_content',
      arguments: { chapterIndex: 1, edits: [{ oldText: 'Not here', newText: 'Replaced' }] },
    })
    expect(JSON.parse(missing.content).error).toMatchObject({ code: 'text_not_found' })
    expect(onProposal).not.toHaveBeenCalled()

    const ok = await request.executeTool({
      id: 'e2',
      name: 'edit_chapter_content',
      arguments: { chapterIndex: 1, edits: [{ oldText: 'Old', newText: 'Fresh' }] },
    })
    expect(JSON.parse(ok.content)).toMatchObject({ ok: true, accepted: true, applied: true, edits: 1 })
    expect(onProposal).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'edit_chapter_content',
      chapterIndex: 1,
      content: 'Fresh prose',
    }), 'e2')
  })

  it('tracks update_todolist updates and surfaces validation errors', async () => {
    const onTodoList = vi.fn()
    const request = await startTurn({ onTodoList })

    const invalid = await request.executeTool({
      id: 't1',
      name: 'update_todolist',
      arguments: { items: [] },
    })
    expect(JSON.parse(invalid.content).error).toMatchObject({ code: 'invalid_arguments' })
    expect(onTodoList).not.toHaveBeenCalled()

    const valid = await request.executeTool({
      id: 't2',
      name: 'update_todolist',
      arguments: {
        items: [
          { id: '1', title: 'Update outline', status: 'done' },
          { id: '2', title: 'Rewrite chapter 1', status: 'in_progress' },
        ],
      },
    })
    expect(JSON.parse(valid.content)).toMatchObject({ ok: true, total: 2, done: 1, inProgress: '2' })
    expect(onTodoList).toHaveBeenCalledWith([
      { id: '1', title: 'Update outline', status: 'done', notes: undefined },
      { id: '2', title: 'Rewrite chapter 1', status: 'in_progress', notes: undefined },
    ])
  })
})
