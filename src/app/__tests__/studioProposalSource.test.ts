import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoryProject } from '@/types/project'

const state = vi.hoisted(() => ({
  updateProject: vi.fn(async (_id: string, _updates: Record<string, unknown>) => null as StoryProject | null),
  styles: [] as any[],
  createStyle: vi.fn((data: any) => ({ id: 'style-new', isBuiltIn: false, createdAt: '', updatedAt: '', ...data })),
  updateStyle: vi.fn(),
}))

vi.mock('@/app/data', () => ({
  useStoryProject: () => ({ updateProject: state.updateProject }),
  useWritingStyleLibrary: () => ({
    styles: state.styles,
    getStyleById: (id: string) => state.styles.find(item => item.id === id),
    createStyle: state.createStyle,
    updateStyle: state.updateStyle,
  }),
}))

import { applyStudioProposal } from '../agent'

const SOURCE = '# 场景 1: 厨房\n## 节拍 1: 开门\n- 动作: 林霜推开门。'

function makeProject(): StoryProject {
  return {
    id: 'p1', name: 'Test', directoryPath: '', theme: '', genre: '', targetReader: '',
    language: 'zh', style: '', styleId: '', writingFormat: 'plaintext', chapterCount: 1,
    chapterConfig: { maxChapters: 1 }, constraints: { required: [], forbidden: [] },
    customRequirements: '', characters: [], elements: [], relationshipEvents: [],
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

describe('chapter source proposals', () => {
  beforeEach(() => {
    state.updateProject.mockReset()
    state.styles = []
    state.createStyle.mockClear()
    state.updateStyle.mockClear()
  })

  it('stores an accepted source on the chapter without touching its prose', async () => {
    const project = makeProject()
    state.updateProject.mockImplementation(async (_id, updates) => ({ ...project, ...updates }))

    await applyStudioProposal(project, { kind: 'set_chapter_source', chapterIndex: 1, source: SOURCE })

    expect(state.updateProject).toHaveBeenLastCalledWith('p1', {
      chapters: [expect.objectContaining({ content: 'Old prose', source: SOURCE })],
    })
  })

  it('saves the source together with a compiled draft', async () => {
    const project = makeProject()
    state.updateProject.mockImplementation(async (_id, updates) => ({ ...project, ...updates }))

    await applyStudioProposal(project, { kind: 'set_chapter_content', chapterIndex: 1, content: 'New prose', source: SOURCE })

    expect(state.updateProject).toHaveBeenLastCalledWith('p1', {
      chapters: [expect.objectContaining({ content: 'New prose', source: SOURCE })],
    })
  })

  it('keeps the stored source when a later proposal carries none', async () => {
    const project = makeProject()
    project.chapters[0].source = SOURCE
    state.updateProject.mockImplementation(async (_id, updates) => ({ ...project, ...updates }))

    await applyStudioProposal(project, { kind: 'set_chapter_content', chapterIndex: 1, content: 'Polished prose' })

    expect(state.updateProject).toHaveBeenLastCalledWith('p1', {
      chapters: [expect.objectContaining({ content: 'Polished prose', source: SOURCE })],
    })
  })

  it('stores reference prose on a saved style and drops stale pairs when it changes', async () => {
    const project = makeProject()
    state.updateProject.mockImplementation(async (_id, updates) => ({ ...project, ...updates }))
    state.styles = [{
      id: 'style-1', name: 'Voice', description: '', content: '', source: 'ai-generated', tags: [],
      isBuiltIn: false, reference: '旧参考。', samples: [{ text: '旧参考。', source: SOURCE }],
    }]

    await applyStudioProposal(project, {
      kind: 'save_writing_style', styleId: 'style-1', name: 'Voice', content: '', reference: '新参考。', applyToProject: false,
    })
    expect(state.updateStyle).toHaveBeenLastCalledWith('style-1', expect.objectContaining({ reference: '新参考。', samples: undefined }))

    await applyStudioProposal(project, {
      kind: 'save_writing_style', name: 'New voice', content: '', reference: '参考。', applyToProject: false,
    })
    expect(state.createStyle).toHaveBeenCalledWith(expect.objectContaining({ reference: '参考。', source: 'ai-generated' }))
  })
})
