import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoryProject } from '@/types/project'

const mocks = vi.hoisted(() => ({
  loop: vi.fn(),
  generateChapterDraft: vi.fn(),
}))

vi.mock('@/services/agent/loop', () => ({ runAgentLoop: mocks.loop }))
vi.mock('@/app/data', () => ({
  useStoryProject: () => ({ updateProject: vi.fn() }),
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
})
