import { describe, expect, it, vi } from 'vitest'
import type { AgentProposalEntry, AgentWorkBlock } from '@/composables/useStudioAgent'

vi.mock('@/app', () => ({
  parseToolFeedback: (detail?: string) => {
    if (!detail) return null
    try {
      const parsed = JSON.parse(detail)
      return parsed?.error?.message ? { message: String(parsed.error.message) } : null
    } catch {
      return null
    }
  },
}))

vi.mock('@/i18n', () => ({
  formatChapterLabel: (index: number) => `Ch ${index + 1}`,
}))

import { findDockedTodoMessage, isTodoListComplete, proposalSummary, resolveWorkTimeline, segmentTimeline } from '../toolRows'

function makeProposal(overrides: Partial<AgentProposalEntry> & { id: string }): AgentProposalEntry {
  return {
    label: 'Update story bible',
    detail: 'theme: light novel',
    before: '',
    status: 'accepted',
    at: '2026-01-01T00:00:00.000Z',
    proposal: { kind: 'set_bible', theme: 'light novel' },
    ...overrides,
  }
}

describe('resolveWorkTimeline', () => {
  it('matches proposals to their tool calls by toolId in place', () => {
    const blocks: AgentWorkBlock[] = [
      { id: 'b1', type: 'thinking', text: 'Inspect first', startedAt: 10, endedAt: 20 },
      { id: 'b2', type: 'tool', toolId: 'call-1', name: 'read_story_bible', status: 'success', startedAt: 20, endedAt: 30 },
      { id: 'b3', type: 'tool', toolId: 'call-2', name: 'propose_story_bible', status: 'running', startedAt: 30 },
    ]
    const proposal = makeProposal({ id: 'p-1', toolId: 'call-2', status: 'pending' })

    const result = resolveWorkTimeline(blocks, undefined, [proposal])

    expect(result.unmatchedProposals).toEqual([])
    expect(result.rows.map(row => row.type)).toEqual(['thinking', 'tool', 'proposal'])
    const proposalRow = result.rows[2]
    expect(proposalRow.type).toBe('proposal')
    if (proposalRow.type === 'proposal') {
      expect(proposalRow.tool.id).toBe('call-2')
      expect(proposalRow.proposal?.id).toBe('p-1')
    }
  })

  it('matches legacy proposals without toolId in chronological order and skips failed calls', () => {
    const blocks: AgentWorkBlock[] = [
      { id: 'b1', type: 'tool', toolId: 'c1', name: 'propose_character', status: 'error' },
      { id: 'b2', type: 'tool', toolId: 'c2', name: 'propose_character', status: 'success' },
      { id: 'b3', type: 'tool', toolId: 'c3', name: 'propose_character', status: 'success' },
      { id: 'b4', type: 'tool', toolId: 'c4', name: 'propose_story_bible', status: 'success' },
    ]
    const p1 = makeProposal({
      id: 'p1',
      label: 'Add character',
      proposal: {
        kind: 'create_character',
        name: 'Miyashita Suzuri',
        role: 'protagonist',
        personality: [],
        appearance: '',
        backstory: '',
        motivation: '',
        goals: '',
        conflicts: '',
      },
    })
    const p2 = makeProposal({
      id: 'p2',
      label: 'Add character',
      proposal: {
        kind: 'create_character',
        name: 'Tono Izumi',
        role: 'protagonist',
        personality: [],
        appearance: '',
        backstory: '',
        motivation: '',
        goals: '',
        conflicts: '',
      },
    })
    const p3 = makeProposal({ id: 'p3' })

    const result = resolveWorkTimeline(blocks, undefined, [p1, p2, p3])

    expect(result.unmatchedProposals).toEqual([])
    expect(result.rows.map(row => row.type === 'proposal' ? row.proposal?.id ?? null : null)).toEqual([
      null,
      'p1',
      'p2',
      'p3',
    ])
  })

  it('keeps proposals without matching tool rows in unmatchedProposals', () => {
    const proposal = makeProposal({ id: 'orphan' })
    const result = resolveWorkTimeline([], [], [proposal])
    expect(result.rows).toEqual([])
    expect(result.unmatchedProposals.map(item => item.id)).toEqual(['orphan'])
  })

  it('formats concise single-line summaries for proposals', () => {
    const charProposal = makeProposal({
      id: 'c',
      proposal: {
        kind: 'create_character',
        name: 'Tono Izumi',
        role: 'protagonist',
        personality: [],
        appearance: '',
        backstory: '',
        motivation: '',
        goals: '',
        conflicts: '',
      },
    })
    const bibleProposal = makeProposal({
      id: 'b',
      proposal: { kind: 'set_bible', theme: 'Cozy', genre: 'Slice of life' },
    })
    expect(proposalSummary(charProposal)).toBe('Tono Izumi (protagonist)')
    expect(proposalSummary(bibleProposal)).toBe('Cozy · Slice of life')
  })

  it('keeps interleaved content blocks in place and segments contiguous work runs', () => {
    const blocks: AgentWorkBlock[] = [
      { id: 't1', type: 'thinking', text: 'Plan first', startedAt: 100, endedAt: 150 },
      { id: 'c1', type: 'tool', toolId: 'call-1', name: 'read_story_bible', status: 'success', startedAt: 150, endedAt: 200 },
      { id: 'p1', type: 'content', text: 'I read the bible.' },
      { id: 'ws', type: 'content', text: '   \n  ' },
      { id: 'c2', type: 'tool', toolId: 'call-2', name: 'write_chapter_draft', status: 'success', startedAt: 300, endedAt: 420 },
      { id: 'c3', type: 'tool', toolId: 'call-3', name: 'read_chapter_content', status: 'success', startedAt: 420, endedAt: 460 },
      { id: 'p2', type: 'content', text: 'Draft written and checked.' },
    ]
    const proposal = makeProposal({
      id: 'prop-1',
      toolId: 'call-2',
      label: 'Chapter draft',
      proposal: { kind: 'set_chapter_content', chapterIndex: 1, content: 'Draft' },
    })

    const timeline = resolveWorkTimeline(blocks, undefined, [proposal])
    expect(timeline.unmatchedProposals).toEqual([])
    expect(timeline.rows.map(row => row.type)).toEqual(['thinking', 'tool', 'content', 'proposal', 'tool', 'content'])

    const segments = segmentTimeline(timeline.rows)
    expect(segments.map(seg => seg.type)).toEqual(['work', 'content', 'work', 'content'])
    expect(segments[0]).toMatchObject({ type: 'work', startedAt: 100, endedAt: 200 })
    expect(segments[1]).toMatchObject({ type: 'content', text: 'I read the bible.' })
    expect(segments[2]).toMatchObject({ type: 'work', startedAt: 300, endedAt: 460 })
    if (segments[2].type === 'work') {
      expect(segments[2].rows.map(row => row.type)).toEqual(['proposal', 'tool'])
    }
    expect(segments[3]).toMatchObject({ type: 'content', text: 'Draft written and checked.' })
  })

  it('hides open thinking blocks only during live runs and keeps them on restored messages', () => {
    const blocks: AgentWorkBlock[] = [
      { id: 't1', type: 'thinking', text: 'Interrupted reasoning', startedAt: 100 },
      { id: 'c1', type: 'tool', toolId: 'call-1', name: 'read_story_bible', status: 'success' },
    ]

    expect(resolveWorkTimeline(blocks, undefined, [], { live: true }).rows.map(row => row.type)).toEqual(['tool'])
    expect(resolveWorkTimeline(blocks, undefined, [], { live: false }).rows.map(row => row.type)).toEqual(['thinking', 'tool'])
    expect(resolveWorkTimeline(blocks).rows.map(row => row.type)).toEqual(['thinking', 'tool'])
  })

  it('docks only the latest unfinished todo list and releases completed ones into the thread', () => {
    expect(isTodoListComplete([])).toBe(false)
    expect(isTodoListComplete([{ id: '1', title: 'Draft', status: 'done' }])).toBe(true)
    expect(isTodoListComplete([
      { id: '1', title: 'Draft', status: 'done' },
      { id: '2', title: 'Revise', status: 'in_progress' },
    ])).toBe(false)

    const unfinished = {
      id: 'm1',
      role: 'assistant' as const,
      todoItems: [{ id: '1', title: 'Draft', status: 'in_progress' as const }],
    }
    const completed = {
      id: 'm2',
      role: 'assistant' as const,
      todoItems: [{ id: '1', title: 'Draft', status: 'done' as const }],
    }
    const followUp = {
      id: 'm3',
      role: 'assistant' as const,
    }

    expect(findDockedTodoMessage([unfinished, followUp])?.id).toBe('m1')
    expect(findDockedTodoMessage([unfinished, completed, followUp])).toBeNull()
  })
})
