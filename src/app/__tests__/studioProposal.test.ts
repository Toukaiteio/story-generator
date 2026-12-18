import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoryProject } from '@/types/project'

const state = vi.hoisted(() => ({
  updateProject: vi.fn(async (_id: string, _updates: Record<string, unknown>) => null as StoryProject | null),
  styles: [] as any[],
  createStyle: vi.fn((data: any) => {
    const created = { id: 'style-new', isBuiltIn: false, createdAt: '', updatedAt: '', ...data }
    state.styles.push(created)
    return created
  }),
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
    state.styles = []
    state.createStyle.mockClear()
    state.updateStyle.mockClear()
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

  it('applies targeted chapter edits, character updates/deletes, and element updates/deletes', async () => {
    const project: StoryProject = {
      ...makeProject(),
      characters: [
        {
          id: 'char-1', name: 'Lin', role: 'protagonist', personality: [], appearance: '',
          backstory: '', motivation: '', goals: '', conflicts: '', currentState: '',
          relations: [{ targetId: 'char-2', relation: 'Friend', description: '' }],
          createdAt: '', updatedAt: '',
        },
        {
          id: 'char-2', name: 'Shen', role: 'supporting', personality: [], appearance: '',
          backstory: '', motivation: '', goals: '', conflicts: '', currentState: '',
          relations: [{ targetId: 'char-1', relation: 'Friend', description: '' }],
          createdAt: '', updatedAt: '',
        },
      ],
      elements: [{
        id: 'el-1', kind: 'object', name: 'Key', aliases: [],
        states: [{ id: 's1', chapterIndex: -1, summary: 'Brass key', createdAt: '' }],
        createdAt: '', updatedAt: '',
      }],
    }
    state.updateProject.mockImplementation(async (_id, updates) => ({ ...project, ...updates }))

    await applyStudioProposal(project, {
      kind: 'edit_chapter_content',
      chapterIndex: 1,
      content: 'New prose',
      edits: [{ oldText: 'Old', newText: 'New' }],
    })
    expect(state.updateProject).toHaveBeenLastCalledWith('p1', expect.objectContaining({
      chapters: [expect.objectContaining({ content: 'New prose' })],
    }))

    await applyStudioProposal(project, {
      kind: 'update_character',
      characterId: 'char-1',
      name: 'Lin',
      newName: 'Izumi',
      currentState: 'Working late',
    })
    expect(state.updateProject).toHaveBeenLastCalledWith('p1', expect.objectContaining({
      characters: expect.arrayContaining([
        expect.objectContaining({ id: 'char-1', name: 'Izumi', currentState: 'Working late' }),
      ]),
    }))

    await applyStudioProposal(project, {
      kind: 'delete_character',
      characterId: 'char-2',
      name: 'Shen',
    })
    expect(state.updateProject).toHaveBeenLastCalledWith('p1', expect.objectContaining({
      characters: [expect.objectContaining({ id: 'char-1', relations: [] })],
    }))

    await applyStudioProposal(project, {
      kind: 'update_element',
      elementId: 'el-1',
      name: 'Key',
      newName: 'Silver Key',
      state: { chapterIndex: 0, summary: 'Lost at station', status: 'changed' },
    })
    expect(state.updateProject).toHaveBeenLastCalledWith('p1', expect.objectContaining({
      elements: [expect.objectContaining({
        id: 'el-1',
        name: 'Silver Key',
        states: expect.arrayContaining([expect.objectContaining({ chapterIndex: 0, summary: 'Lost at station' })]),
      })],
    }))

    await applyStudioProposal(project, {
      kind: 'delete_element',
      elementId: 'el-1',
      name: 'Key',
    })
    expect(state.updateProject).toHaveBeenLastCalledWith('p1', { elements: [] })

    await applyStudioProposal(project, {
      kind: 'save_writing_style',
      name: 'Extracted Voice',
      description: 'Terse daily tone',
      tags: ['terse'],
      content: '## Voice\nShort sentences.',
      skill: {
        whenToUse: 'Dialogue-heavy chapters',
        signature: 'Short sentences',
        rules: ['Show via props'],
        antiPatterns: [],
        exemplars: [],
      },
      applyToProject: true,
    })
    expect(state.createStyle).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Extracted Voice',
      source: 'ai-generated',
    }))
    expect(state.updateProject).toHaveBeenLastCalledWith('p1', expect.objectContaining({
      styleId: 'style-new',
      style: '## Voice\nShort sentences.',
      writingStyleSnapshot: expect.objectContaining({ id: 'style-new', name: 'Extracted Voice' }),
    }))
  })
})
