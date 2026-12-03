import { describe, expect, it } from 'vitest'
import { createElement } from '../index'
import {
  dedupeConcepts,
  filterKnownNamesInPassage,
  knownConceptNames,
  resolveConceptScanWindow,
} from '../concepts'

describe('dedupeConcepts', () => {
  const existing = [
    createElement({ kind: 'character', name: '林晚', aliases: ['晚姐'], states: [] }),
    createElement({ kind: 'location', name: '青云坊', states: [] }),
  ]

  it('keeps well-formed new concepts with introduced state at the chapter', () => {
    const proposals = dedupeConcepts({
      concepts: [{ name: '镇魂碑', kind: 'object', summary: '村口镇压地脉的古碑。' }],
    }, existing, 2)
    expect(proposals).toHaveLength(1)
    expect(proposals[0]).toMatchObject({
      name: '镇魂碑',
      kind: 'object',
      state: { chapterIndex: 2, status: 'introduced', summary: '村口镇压地脉的古碑。' },
    })
  })

  it('drops known names, aliases, dismissed names and in-batch duplicates', () => {
    const proposals = dedupeConcepts({
      concepts: [
        { name: '林晚', kind: 'character', summary: 'a' },
        { name: '晚姐', kind: 'character', summary: 'b' },
        { name: '青云坊', kind: 'location', summary: 'c' },
        { name: '黑水河', kind: 'location', summary: 'dismissed earlier' },
        { name: '镇魂碑', kind: 'object', summary: 'd' },
        { name: '镇魂碑', kind: 'object', summary: 'e' },
      ],
    }, existing, 0, ['黑水河'])
    expect(proposals.map(proposal => proposal.name)).toEqual(['镇魂碑'])
  })

  it('falls back to the object kind and skips incomplete entries', () => {
    const proposals = dedupeConcepts({
      concepts: [
        { name: '', kind: 'character', summary: 'missing name' },
        { name: '无描述', kind: 'thread' },
        { name: '神 Ents', kind: 'faction', summary: 'unknown kind' },
      ],
    }, [], 0)
    expect(proposals).toHaveLength(1)
    expect(proposals[0].kind).toBe('object')
  })

  it('caps the batch at six concepts and tolerates a non-array payload', () => {
    const concepts = Array.from({ length: 9 }, (_, index) => ({
      name: `概念${index}`,
      kind: 'event',
      summary: `第 ${index} 个`,
    }))
    expect(dedupeConcepts({ concepts }, [], 0)).toHaveLength(6)
    expect(dedupeConcepts(null, [], 0)).toEqual([])
    expect(dedupeConcepts({ updates: [] }, [], 0)).toEqual([])
  })
})

describe('knownConceptNames', () => {
  it('lowercases names and aliases', () => {
    const names = knownConceptNames([
      createElement({ kind: 'character', name: 'Ash', aliases: ['Ashen One'], states: [] }),
    ])
    expect(names.has('ash')).toBe(true)
    expect(names.has('ashen one')).toBe(true)
  })
})

describe('filterKnownNamesInPassage', () => {
  it('only includes known names or aliases that appear in the passage', () => {
    const elements = [
      createElement({ kind: 'character', name: '林晚', aliases: ['晚姐'], states: [] }),
      createElement({ kind: 'location', name: '青云坊', states: [] }),
      createElement({ kind: 'object', name: '玄铁令', states: [] }),
    ]
    const filtered = filterKnownNamesInPassage(elements, '晚姐走进青云坊，没有带别的东西。')
    expect(filtered).toEqual(['晚姐', '青云坊'])
  })
})

describe('resolveConceptScanWindow', () => {
  it('gates on minimum added chars and cooldown interval', () => {
    expect(resolveConceptScanWindow({
      contentLength: 299,
      scannedChars: 0,
      scannedAt: 0,
      now: 120_000,
    }).action).toBe('skip')

    expect(resolveConceptScanWindow({
      contentLength: 900,
      scannedChars: 500,
      scannedAt: 100_000,
      now: 120_000,
    }).action).toBe('skip')

    expect(resolveConceptScanWindow({
      contentLength: 900,
      scannedChars: 500,
      scannedAt: 50_000,
      now: 120_000,
    })).toEqual({ action: 'scan', from: 100 })
  })

  it('rebaselines without scanning when content shrinks below scannedChars', () => {
    expect(resolveConceptScanWindow({
      contentLength: 1400,
      scannedChars: 2000,
      scannedAt: 0,
      now: 120_000,
    })).toEqual({ action: 'rebaseline', from: 0 })
  })

  it('bypasses size and cooldown gates when forced', () => {
    expect(resolveConceptScanWindow({
      contentLength: 150,
      scannedChars: 100,
      scannedAt: 119_000,
      now: 120_000,
      force: true,
    })).toEqual({ action: 'scan', from: 0 })
  })
})
