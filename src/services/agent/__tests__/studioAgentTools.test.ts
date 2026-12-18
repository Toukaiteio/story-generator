import { describe, expect, it } from 'vitest'
import type { StoryProject } from '@/types/project'
import {
  applyChapterEdits,
  getStudioTools,
  isStudioWriteTool,
  readChapterEdits,
  readProposalDraft,
  readStudioResource,
} from '../studioAgentTools'

const project: StoryProject = {
  id: 'p1', name: 'Test', directoryPath: '', theme: 'A theme', genre: 'Fantasy',
  targetReader: 'adults', language: 'zh', style: 'terse', styleId: '', writingFormat: 'plaintext',
  chapterCount: 2, chapterConfig: { maxChapters: 2 }, constraints: { required: ['No magic'], forbidden: ['Time travel'] },
  customRequirements: 'Slow burn', chapters: [], characters: [], elements: [], relationshipEvents: [],
  knowledgeBaseIds: [], status: 'draft', generationStage: 'idle', outline: 'An outline',
  summary: 'A summary', createdAt: '', updatedAt: '',
}

describe('studio agent tools', () => {
  it('registers ask, read, and write tools', () => {
    const names = getStudioTools().map(tool => tool.name)
    expect(names).toContain('ask_user')
    expect(names).toContain('read_story_bible')
    expect(names).toContain('read_chapter_plan')
    expect(names).toContain('write_chapter_draft')
    expect(names).toContain('edit_chapter_content')
    expect(names).toContain('update_character')
    expect(names).toContain('delete_character')
    expect(names).toContain('update_element')
    expect(names).toContain('delete_element')
    expect(names).toContain('propose_story_outline')
    expect(isStudioWriteTool('write_chapter_draft')).toBe(true)
    expect(isStudioWriteTool('edit_chapter_content')).toBe(true)
    expect(isStudioWriteTool('read_chapter_plan')).toBe(false)
  })

  it('parses a chapter plan proposal', () => {
    expect(readProposalDraft('propose_chapter_plan', {
      chapterIndex: 2, title: 'Midpoint', keyEvents: ['A', '', 'B'],
    })).toEqual({ kind: 'update_chapter_plan', chapterIndex: 2, title: 'Midpoint', keyEvents: ['A', 'B'] })
  })

  it('parses character and element update/delete drafts', () => {
    expect(readProposalDraft('update_character', {
      name: 'Lin',
      newName: 'Izumi',
      currentState: 'Settled in Tokyo',
      relations: [{ targetName: 'Suzuri', relation: 'Friend', description: 'Close' }],
    })).toEqual({
      kind: 'update_character',
      name: 'Lin',
      newName: 'Izumi',
      currentState: 'Settled in Tokyo',
      relations: [{ targetName: 'Suzuri', relation: 'Friend', description: 'Close' }],
    })

    expect(readProposalDraft('delete_character', { name: 'OldName' })).toEqual({
      kind: 'delete_character',
      name: 'OldName',
    })

    expect(readProposalDraft('update_element', {
      name: 'Pillbox',
      chapterNumber: 2,
      stateSummary: 'Found under the bed',
      status: 'changed',
      aliases: ['Tin box'],
    })).toEqual({
      kind: 'update_element',
      name: 'Pillbox',
      aliases: ['Tin box'],
      state: { chapterIndex: 1, summary: 'Found under the bed', status: 'changed' },
    })

    expect(readProposalDraft('delete_element', { elementId: 'el-1', name: 'Pillbox' })).toEqual({
      kind: 'delete_element',
      elementId: 'el-1',
      name: 'Pillbox',
    })
  })

  it('rejects an invalid element proposal', () => {
    expect(readProposalDraft('propose_element', { name: 'X', kind: 'dragon', summary: 'S' }))
      .toEqual({ error: 'kind must be a valid element kind' })
  })

  it('reads enriched story bible, characters, and elements', () => {
    const rich: StoryProject = {
      ...project,
      characters: [
        {
          id: 'ch1', name: 'Izumi', role: 'protagonist', personality: ['quiet'], appearance: 'short hair',
          backstory: 'Moved last spring', motivation: 'Protect family', goals: 'Steady job',
          conflicts: 'Overwork', currentState: 'Tired',
          relations: [{ targetId: 'ch2', relation: 'Roommate', description: 'Careful' }],
          createdAt: '', updatedAt: '',
        },
        {
          id: 'ch2', name: 'Suzuri', role: 'protagonist', personality: [], appearance: '',
          backstory: '', motivation: '', goals: '', conflicts: '', currentState: '', relations: [],
          createdAt: '', updatedAt: '',
        },
      ],
      elements: [{
        id: 'el1', kind: 'object', name: 'Note', aliases: ['Memo'],
        states: [
          { id: 's1', chapterIndex: -1, status: 'planted', summary: 'Left on table', createdAt: '' },
          { id: 's2', chapterIndex: 1, status: 'paid', summary: 'Read in the rain', location: 'Station', createdAt: '' },
        ],
        createdAt: '', updatedAt: '',
      }],
    }

    const bible = readStudioResource('read_story_bible', {}, rich)
    expect(bible.ok && bible.content).toContain('Style: terse')
    expect(bible.ok && bible.content).toContain('Required constraints: No magic')
    expect(bible.ok && bible.content).toContain('Custom requirements: Slow burn')

    const chars = readStudioResource('read_characters', {}, rich)
    expect(chars.ok && chars.content).toContain('Appearance: short hair')
    expect(chars.ok && chars.content).toContain('Roommate -> Suzuri')

    const elements = readStudioResource('read_elements', {}, rich)
    expect(elements.ok && elements.content).toContain('(aliases: Memo)')
    expect(elements.ok && elements.content).toContain('Ch 2: [paid] Read in the rain (Station)')
  })

  it('addresses chapters with 1-based numbers and reads chapter plan', () => {
    const withChapter: StoryProject = {
      ...project,
      chapters: [{
        id: 'c1', index: 0, title: 'Opening', content: 'Once upon a time.',
        outline: { objective: 'Meet at station', conflict: 'Heavy rain', keyEvents: ['Share umbrella'], characterActions: [], infoReveals: [], endingHook: 'Missed last train' },
        proofreadingIssues: [], contentVersions: [], polishedContent: '', status: 'draft',
        summary: 'Summary 1', characterStateUpdates: {}, createdAt: '', updatedAt: '',
      }],
    }
    expect(readStudioResource('read_chapter_content', { chapterIndex: 1 }, withChapter))
      .toEqual({ ok: true, content: 'Once upon a time.' })
    const plan = readStudioResource('read_chapter_plan', { chapterIndex: 1 }, withChapter)
    expect(plan.ok && plan.content).toContain('Meet at station')
    expect(plan.ok && plan.content).toContain('Missed last train')

    const missing = readStudioResource('read_chapter_content', { chapterIndex: 2 }, withChapter)
    expect(missing.ok).toBe(false)
    if (missing.ok) return
    expect(missing.code).toBe('chapter_not_found')
    expect(missing.message).toContain('Chapter 2 does not exist')
    expect(missing.hint).toContain('read_chapters')
    const chapters = readStudioResource('read_chapters', {}, withChapter)
    expect(chapters.ok && chapters.content).toContain('1. Opening')
    expect(chapters.ok && chapters.content).toContain('Meet at station')
  })

  it('validates and applies targeted chapter text edits', () => {
    const parsed = readChapterEdits({ edits: [{ oldText: 'rain', newText: 'snow' }] })
    expect(parsed).toEqual([{ oldText: 'rain', newText: 'snow' }])

    expect(applyChapterEdits('The rain fell softly.', [{ oldText: 'rain', newText: 'snow' }], 1))
      .toEqual({ ok: true, content: 'The snow fell softly.' })

    expect(applyChapterEdits('rain and rain', [{ oldText: 'rain', newText: 'snow' }], 1))
      .toMatchObject({ ok: false, code: 'ambiguous_match' })

    expect(applyChapterEdits('clear sky', [{ oldText: 'rain', newText: 'snow' }], 1))
      .toMatchObject({ ok: false, code: 'text_not_found' })
  })

  it('reads and proposes writing styles from saved library or structured extraction', () => {
    const saved = [{
      id: 'st-1',
      name: 'Quiet Light Novel',
      description: 'Restrained daily-life prose',
      content: '## Voice\nUse quiet short scenes.',
      source: 'ai-generated' as const,
      isBuiltIn: false,
      tags: ['daily'],
      skill: {
        whenToUse: 'Intimate slice-of-life scenes',
        signature: 'Short understated sentences with tactile detail.',
        rules: ['Ground emotion in small objects'],
        antiPatterns: ['Explaining feelings'],
        exemplars: ['The kettle clicked off before she answered.'],
      },
      createdAt: '',
      updatedAt: '',
    }]

    const list = readStudioResource('read_writing_styles', {}, project, saved)
    expect(list.ok && list.content).toContain('Quiet Light Novel [id:st-1]')

    const detail = readStudioResource('read_writing_styles', { styleId: 'st-1' }, project, saved)
    expect(detail.ok && detail.content).toContain('Voice signature: Short understated sentences')

    expect(readProposalDraft('propose_writing_style', {
      name: 'New Voice',
      signature: 'Crisp sensory beats',
      rules: ['Keep sentences tight'],
    })).toMatchObject({
      kind: 'save_writing_style',
      name: 'New Voice',
      applyToProject: true,
      skill: expect.objectContaining({ signature: 'Crisp sensory beats', rules: ['Keep sentences tight'] }),
    })

    expect(readProposalDraft('propose_writing_style', { styleId: 'st-1' }, { savedStyles: saved })).toMatchObject({
      kind: 'save_writing_style',
      styleId: 'st-1',
      name: 'Quiet Light Novel',
      applyToProject: true,
    })
  })
})
