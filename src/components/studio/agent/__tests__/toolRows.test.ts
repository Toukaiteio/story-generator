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

import { proposalSummary, resolveWorkTimeline } from '../toolRows'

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
})
