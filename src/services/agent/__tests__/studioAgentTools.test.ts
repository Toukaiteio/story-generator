import { describe, expect, it } from 'vitest'
import type { StoryProject } from '@/types/project'
import {
  getStudioTools,
  isStudioWriteTool,
  readProposalDraft,
  readStudioResource,
} from '../studioAgentTools'

const project: StoryProject = {
  id: 'p1', name: 'Test', directoryPath: '', theme: 'A theme', genre: 'Fantasy',
  targetReader: 'adults', language: 'zh', style: '', styleId: '', writingFormat: 'plaintext',
  chapterCount: 2, chapterConfig: { maxChapters: 2 }, constraints: { required: [], forbidden: [] },
  customRequirements: '', chapters: [], characters: [], elements: [], relationshipEvents: [],
  knowledgeBaseIds: [], status: 'draft', generationStage: 'idle', outline: 'An outline',
  summary: 'A summary', createdAt: '', updatedAt: '',
}

describe('studio agent tools', () => {
  it('registers ask, read, and write tools', () => {
    const names = getStudioTools().map(tool => tool.name)
    expect(names).toContain('ask_user')
    expect(names).toContain('read_story_bible')
    expect(names).toContain('write_chapter_draft')
    expect(names).toContain('propose_story_outline')
    expect(isStudioWriteTool('write_chapter_draft')).toBe(true)
    expect(isStudioWriteTool('read_story_bible')).toBe(false)
  })

  it('parses a chapter plan proposal', () => {
    expect(readProposalDraft('propose_chapter_plan', {
      chapterIndex: 2, title: 'Midpoint', keyEvents: ['A', '', 'B'],
    })).toEqual({ kind: 'update_chapter_plan', chapterIndex: 2, title: 'Midpoint', keyEvents: ['A', 'B'] })
  })

  it('rejects an invalid element proposal', () => {
    expect(readProposalDraft('propose_element', { name: 'X', kind: 'dragon', summary: 'S' }))
      .toEqual({ error: 'kind must be a valid element kind' })
  })

  it('reads the story bible', () => {
    const result = readStudioResource('read_story_bible', {}, project)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).toContain('A theme')
    expect(result.content).toContain('An outline')
  })

  it('addresses chapters with 1-based numbers', () => {
    const withChapter: StoryProject = {
      ...project,
      chapters: [{
        id: 'c1', index: 0, title: 'Opening', content: 'Once upon a time.',
        outline: { objective: '', conflict: '', keyEvents: [], characterActions: [], infoReveals: [], endingHook: '' },
        proofreadingIssues: [], contentVersions: [], polishedContent: '', status: 'draft',
        summary: '', characterStateUpdates: {}, createdAt: '', updatedAt: '',
      }],
    }
    expect(readStudioResource('read_chapter_content', { chapterIndex: 1 }, withChapter))
      .toEqual({ ok: true, content: 'Once upon a time.' })
    const missing = readStudioResource('read_chapter_content', { chapterIndex: 2 }, withChapter)
    expect(missing.ok).toBe(false)
    if (missing.ok) return
    expect(missing.code).toBe('chapter_not_found')
    expect(missing.message).toContain('Chapter 2 does not exist')
    expect(missing.hint).toContain('read_chapters')
    const chapters = readStudioResource('read_chapters', {}, withChapter)
    expect(chapters.ok && chapters.content).toContain('1. Opening')
  })
})
