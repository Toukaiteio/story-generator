import { describe, expect, it, vi } from 'vitest'
import type { ProposalLogEntry } from '@/composables/useStudioAgent'

vi.mock('@/app', () => ({
  buildTextDiff: (original: string, revised: string) => ({
    original,
    revised,
    hunks: [],
    segments: original === revised
      ? [{ type: 'equal', text: revised, start: 0, end: revised.length }]
      : [
          ...(original ? [{ type: 'remove' as const, text: original, hunkId: 'h1' }] : []),
          ...(revised ? [{ type: 'add' as const, text: revised, hunkId: 'h1' }] : []),
        ],
    addedChars: original === revised ? 0 : revised.length,
    removedChars: original === revised ? 0 : original.length,
    hasChanges: original !== revised,
  }),
}))

vi.mock('@/i18n', () => ({
  translatePhrase: (key: string) => key,
  formatChapterLabel: (index: number) => `Ch ${index + 1}`,
}))

import { groupChangesByEntity } from '../changeGroups'

function makeEntry(overrides: Partial<ProposalLogEntry> & { id: string }): ProposalLogEntry {
  return {
    label: 'Update story bible',
    before: '',
    after: '',
    status: 'accepted',
    at: '2026-01-01T00:00:00.000Z',
    proposal: { kind: 'set_bible', theme: 'Cozy' },
    ...overrides,
  }
}

describe('groupChangesByEntity', () => {
  it('groups changes by domain and merges repeated edits to the same entity', () => {
    const entries: ProposalLogEntry[] = [
      makeEntry({
        id: '1',
        before: 'theme: old',
        after: 'theme: cozy',
        proposal: { kind: 'set_bible', theme: 'cozy' },
      }),
      makeEntry({
        id: '2',
        before: 'old outline',
        after: 'v1 outline',
        proposal: { kind: 'replace_outline', outline: 'v1 outline', summary: '' },
      }),
      makeEntry({
        id: '3',
        label: 'Add character',
        before: '',
        after: 'Miyashita Suzuri',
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
      }),
      makeEntry({
        id: '4',
        before: 'theme: cozy',
        after: 'theme: light novel',
        status: 'pending',
        proposal: { kind: 'set_bible', theme: 'light novel' },
      }),
      makeEntry({
        id: '5',
        before: 'v1 outline',
        after: 'v2 outline text',
        proposal: { kind: 'replace_outline', outline: 'v2 outline text', summary: '' },
      }),
    ]

    const result = groupChangesByEntity(entries)

    expect(result.groups.map(group => group.key)).toEqual(['bible', 'characters'])
    expect(result.totalItems).toBe(3)
    expect(result.pendingIds).toEqual(['4'])

    const bibleItems = result.groups[0].items
    expect(bibleItems.map(item => item.title)).toEqual(['Story bible', 'Outline'])
    expect(bibleItems[0].revisions).toHaveLength(2)
    expect(bibleItems[0].status).toBe('pending')
    expect(bibleItems[0].pendingId).toBe('4')
    // Full-replacement outline merges base before ("old outline") to latest after ("v2 outline text")
    expect(bibleItems[1].revisions).toHaveLength(2)
    expect(bibleItems[1].removedChars).toBe('old outline'.length)
    expect(bibleItems[1].addedChars).toBe('v2 outline text'.length)

    const charItems = result.groups[1].items
    expect(charItems).toHaveLength(1)
    expect(charItems[0].title).toBe('Miyashita Suzuri')
    expect(charItems[0].subtitle).toBe('protagonist')
  })

  it('orders chapter changes numerically with plan before content', () => {
    const entries: ProposalLogEntry[] = [
      makeEntry({
        id: 'c2-content',
        after: 'prose',
        proposal: { kind: 'set_chapter_content', chapterIndex: 2, content: 'prose' },
      }),
      makeEntry({
        id: 'c1-content',
        after: 'prose 1',
        proposal: { kind: 'set_chapter_content', chapterIndex: 1, content: 'prose 1' },
      }),
      makeEntry({
        id: 'c1-plan',
        after: 'plan 1',
        proposal: { kind: 'update_chapter_plan', chapterIndex: 1, title: 'Rainy Night' },
      }),
    ]

    const result = groupChangesByEntity(entries)
    expect(result.groups).toHaveLength(1)
    expect(result.groups[0].items.map(item => item.key)).toEqual([
      'chapter:1:plan',
      'chapter:1:content',
      'chapter:2:content',
    ])
    expect(result.groups[0].items[0].title).toBe('Ch 1 · Rainy Night')
  })
})
