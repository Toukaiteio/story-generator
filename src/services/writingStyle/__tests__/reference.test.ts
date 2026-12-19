import { describe, expect, it } from 'vitest'
import type { StyleReferenceSample } from '@/types/writingStyle'
import {
  DEFAULT_WORDS_PER_BEAT,
  findReferenceOverlap,
  formatReferenceSamples,
  referenceWordsPerBeat,
  sourceExampleFrom,
  splitReferencePassages,
} from '../reference'
import { buildWritingStyleSnapshot } from '../skill'
import type { WritingStyle } from '@/types/writingStyle'
import { countWords } from '@/services/agent/validation'

const REFERENCE = '灶台上的粥糊了底，有一股焦味从锅盖缝里钻出来。'

function paragraphs(count: number, wordsEach: number): string {
  const sentence = '他把柴火一根一根放进灶膛，火苗舔着锅底，院子里有人喊他的名字。'
  return Array.from({ length: count }, (_, index) =>
    `第${index + 1}段。${sentence.repeat(Math.max(1, Math.ceil(wordsEach / countWords(sentence))) )}`,
  ).join('\n')
}

function beatsSource(beats: number): string {
  return Array.from({ length: beats }, (_, index) => `## 节拍 ${index + 1}: 标题\n- 动作: 第${index + 1}拍。`).join('\n')
}

describe('splitReferencePassages', () => {
  it('returns nothing for blank input and the text itself for a short reference', () => {
    expect(splitReferencePassages('   ')).toEqual([])
    expect(splitReferencePassages('  短文本一句。  ')).toEqual(['短文本一句。'])
  })

  it('keeps at most three passages that span the reference from first paragraph to last', () => {
    const reference = paragraphs(30, 120)
    const passages = splitReferencePassages(reference)

    expect(passages).toHaveLength(3)
    expect(passages[0].startsWith('第1段。')).toBe(true)
    expect(passages[2].endsWith('。')).toBe(true)
    expect(passages[2]).toContain('第30段。')
    for (const passage of passages) {
      expect(countWords(passage)).toBeLessThanOrEqual(1400)
    }
  })

  it('splits a single long paragraph at sentence boundaries without altering the text', () => {
    const sentence = '他把柴火一根一根放进灶膛，火苗舔着锅底，院子里有人喊他的名字。'
    const reference = sentence.repeat(150)
    const passages = splitReferencePassages(reference)

    expect(passages).toHaveLength(3)
    expect(passages.every(passage => reference.includes(passage))).toBe(true)
    expect(passages[0]).toBe(sentence.repeat(35))
  })

  it('adds a space when English sentences are regrouped', () => {
    const reference = 'The kettle was still warm. '.repeat(600).trim()
    const passages = splitReferencePassages(reference)

    expect(passages).toHaveLength(3)
    expect(passages[0]).toContain('warm. The kettle')
    expect(passages.join(' ')).toBe(reference)
  })
})

describe('referenceWordsPerBeat', () => {
  it('measures how much prose one beat of the reference expands to', () => {
    const text = '字'.repeat(600)
    const samples: StyleReferenceSample[] = [
      { text, source: beatsSource(4) },
      { text, source: beatsSource(2) },
    ]

    expect(referenceWordsPerBeat(samples)).toBe(200)
  })

  it('falls back to the default and clamps extreme ratios', () => {
    expect(referenceWordsPerBeat(undefined)).toBe(DEFAULT_WORDS_PER_BEAT)
    expect(referenceWordsPerBeat([{ text: '字'.repeat(10), source: beatsSource(5) }])).toBe(35)
    expect(referenceWordsPerBeat([{ text: '字'.repeat(5000), source: beatsSource(2) }])).toBe(400)
  })
})

describe('formatReferenceSamples', () => {
  const samples: StyleReferenceSample[] = [{ text: REFERENCE, source: beatsSource(1) }]

  it('pairs each source with its prose in the project language', () => {
    const zh = formatReferenceSamples(samples, '中文')
    const en = formatReferenceSamples(samples, 'English')

    expect(zh.indexOf('源码 1:')).toBeLessThan(zh.indexOf('正文 1:'))
    expect(zh).toContain('文风参考')
    expect(zh).toContain(`"""\n${REFERENCE}\n"""`)
    expect(en).toContain('Structure 1:')
    expect(en).toContain('Prose 1:')
    expect(en).toContain('Style reference')
  })

  it('returns an empty block without samples', () => {
    expect(formatReferenceSamples([], '中文')).toBe('')
    expect(formatReferenceSamples(undefined, 'English')).toBe('')
  })
})

describe('findReferenceOverlap', () => {
  it('flags a long run copied from the reference and ignores short matches', () => {
    const copied = '灶台上的粥糊了底，有一股焦味从锅盖缝里钻出来。'
    const reference = `她推开门。${copied}没人回答。`
    const run = findReferenceOverlap(`林霜停住脚。${copied}她退了出去。`, [reference])

    expect(run).toContain(copied)
    expect(findReferenceOverlap('灶台上的粥糊了底，她站了一会儿。', [reference])).toBeNull()
  })

  it('uses a longer run for Latin text and skips whitespace differences', () => {
    const copied = 'She set the kettle back on the stove, wiped her hands on her apron, and listened to the rain on the roof.'
    const reference = `He said nothing. ${copied} Then he left.`
    const run = findReferenceOverlap(`"${copied}"`, [reference])

    expect(run?.replace(/\s+/g, '')).toBe(copied.replace(/\s+/g, ''))
    expect(findReferenceOverlap('She set the kettle back on the stove', [reference])).toBeNull()
  })

  it('returns null without reference passages', () => {
    expect(findReferenceOverlap(REFERENCE, [])).toBeNull()
  })
})

describe('sourceExampleFrom', () => {
  it('shows only the first beats of the first sample', () => {
    const example = sourceExampleFrom([{ text: REFERENCE, source: beatsSource(12) }], 8)

    expect(example.match(/## 节拍/g)).toHaveLength(8)
    expect(example).toContain('## 节拍 8: 标题')
    expect(example).not.toContain('## 节拍 9')
    expect(sourceExampleFrom(undefined)).toBe('')
  })
})

describe('style snapshot carries the reference', () => {
  it('copies the reference prose and its decompiled pairs', () => {
    const style: WritingStyle = {
      id: 'style-1',
      name: 'Quiet Kitchen',
      description: '',
      content: '',
      source: 'manual',
      tags: [],
      isBuiltIn: false,
      reference: REFERENCE,
      samples: [{ text: REFERENCE, source: beatsSource(2) }],
      createdAt: '',
      updatedAt: '',
    }
    const snapshot = buildWritingStyleSnapshot(style, style.content)

    expect(snapshot?.reference).toBe(REFERENCE)
    expect(snapshot?.samples).toHaveLength(1)
    expect(snapshot?.samples?.[0].source).toContain('## 节拍 2:')
  })
})
