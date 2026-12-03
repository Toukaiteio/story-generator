import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoryProject } from '@/types/project'

const state = vi.hoisted(() => ({
  updateProject: vi.fn(async (_id: string, _updates: Record<string, unknown>) => null as StoryProject | null),
}))

vi.mock('@/app/data', () => ({
  useStoryProject: () => ({ updateProject: state.updateProject }),
}))

import { applyStudioProposal } from '../agent'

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

describe('applyStudioProposal', () => {
  beforeEach(() => {
    state.updateProject.mockReset()
  })

  it('throws when the store rolls the change back instead of reporting success', async () => {
    state.updateProject.mockResolvedValueOnce(null)
    await expect(applyStudioProposal(makeProject(), {
      kind: 'set_chapter_content',
      chapterIndex: 1,
      content: 'New prose',
    })).rejects.toThrow('could not be written')
  })

  it('throws when the target chapter does not exist', async () => {
    await expect(applyStudioProposal(makeProject(), {
      kind: 'set_chapter_content',
      chapterIndex: 4,
      content: 'New prose',
    })).rejects.toThrow('Chapter 4 does not exist')
    expect(state.updateProject).not.toHaveBeenCalled()
  })

  it('verifies the stored chapter content matches the draft', async () => {
    const project = makeProject()
    state.updateProject.mockResolvedValueOnce({
      ...project,
      chapters: project.chapters,
    })
    await expect(applyStudioProposal(project, {
      kind: 'set_chapter_content',
      chapterIndex: 1,
      content: 'New prose',
    })).rejects.toThrow('does not match the generated draft')
  })
})
