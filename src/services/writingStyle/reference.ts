import type { StyleReferenceSample } from '@/types/writingStyle'
import { countWords } from '@/services/agent/validation'
import { joinProse, parseChapterSource, renderChapterSource } from '@/services/chapterSource'
import { sourceLanguage } from '@/services/chapterSource/spec'

export const DEFAULT_WORDS_PER_BEAT = 100
export const MAX_REFERENCE_SAMPLES = 3
const PASSAGE_WORDS = { min: 400, max: 1000 }
const CJK_CLASS = '[\\u3400-\\u9fff\\uf900-\\ufaff]'

export interface ReferencePassageOptions {
  maxPassages?: number
  minWords?: number
  maxWords?: number
}

interface PassageUnit {
  paragraph: number
  text: string
}

const SENTENCE_END = /[。！？!?…]+[”」』’"]*|[.!?]+[”’"']*(?=\s|$)/g

function splitSentences(text: string, paragraph: number): PassageUnit[] {
  const units: PassageUnit[] = []
  let start = 0
  for (const match of text.matchAll(SENTENCE_END)) {
    const end = match.index + match[0].length
    const sentence = text.slice(start, end).trim()
    if (sentence) units.push({ paragraph, text: sentence })
    start = end
  }
  const rest = text.slice(start).trim()
  if (rest) units.push({ paragraph, text: rest })
  return units.length ? units : [{ paragraph, text }]
}

function referenceUnits(reference: string): PassageUnit[] {
  const paragraphs = reference.split(/\n+/).map(part => part.trim()).filter(Boolean)
  if (!paragraphs.length) return []
  if (paragraphs.length === 1) return splitSentences(paragraphs[0], 0)
  return paragraphs.flatMap((paragraph, index) =>
    countWords(paragraph) > PASSAGE_WORDS.max ? splitSentences(paragraph, index) : [{ paragraph: index, text: paragraph }])
}

function joinUnits(units: PassageUnit[]): string {
  return units.reduce((text, unit, index) => {
    if (!index) return unit.text
    return unit.paragraph === units[index - 1].paragraph ? joinProse(text, unit.text) : `${text}\n${unit.text}`
  }, '')
}

/** Picks passages spread across the reference so the samples cover the voice's whole range. */
function pickSpread<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items
  if (limit <= 1) return items.slice(0, 1)
  const indexes = new Set(
    Array.from({ length: limit }, (_, index) => Math.round(index * (items.length - 1) / (limit - 1))),
  )
  return [...indexes].map(index => items[index])
}

/** Cuts a reference text into a few passage-sized samples at paragraph or sentence boundaries. */
export function splitReferencePassages(reference: string, options: ReferencePassageOptions = {}): string[] {
  const { maxPassages = MAX_REFERENCE_SAMPLES, minWords = PASSAGE_WORDS.min, maxWords = PASSAGE_WORDS.max } = options
  const chunks: PassageUnit[][] = []
  let current: PassageUnit[] = []
  let currentWords = 0

  const flush = () => {
    if (current.length) chunks.push(current)
    current = []
    currentWords = 0
  }
  for (const unit of referenceUnits(reference)) {
    const words = countWords(unit.text)
    if (current.length && currentWords + words > maxWords) flush()
    current.push(unit)
    currentWords += words
  }
  flush()

  const tail = chunks[chunks.length - 1]
  if (chunks.length > 1 && tail.reduce((sum, unit) => sum + countWords(unit.text), 0) < minWords / 2) {
    chunks.pop()
    chunks[chunks.length - 1].push(...tail)
  }
  return pickSpread(chunks.map(joinUnits), maxPassages).filter(Boolean)
}

/** How many words of prose one beat of source expands to, measured on the decompiled samples. */
export function referenceWordsPerBeat(samples: StyleReferenceSample[] | undefined): number {
  let words = 0
  let beats = 0
  for (const sample of samples ?? []) {
    words += countWords(sample.text)
    beats += parseChapterSource(sample.source).beats.length
  }
  if (!words || !beats) return DEFAULT_WORDS_PER_BEAT
  return Math.max(35, Math.min(400, Math.round(words / beats)))
}

/** A short slice of a decompiled sample, so the author writes source at the reference's resolution. */
export function sourceExampleFrom(samples: StyleReferenceSample[] | undefined, maxBeats = 8): string {
  const parsed = samples?.length ? parseChapterSource(samples[0].source) : null
  if (!parsed?.beats.length) return ''
  const kept = new Set(parsed.beats.slice(0, maxBeats))
  const scenes = parsed.scenes
    .map(scene => ({ ...scene, beats: scene.beats.filter(beat => kept.has(beat)) }))
    .filter(scene => scene.beats.length)
  return renderChapterSource({ ...parsed, scenes, beats: [...kept] })
}

/** The source → prose pairs, placed next to the chapter source so the compiler sees the mapping it must match. */
export function formatReferenceSamples(samples: StyleReferenceSample[] | undefined, language?: string): string {
  if (!samples?.length) return ''
  const zh = sourceLanguage(language) === 'zh'
  const intro = zh
    ? '文风参考。每一组是同一段内容：上面是故事结构，下面是这个声音把它写成的正文。紧密贴合它的句长、段落节奏、内心独白频率、标点语气、对白提示语和视角距离；不要复用它的词句、意象和人名。'
    : 'Style reference. Each pair shows the same content as story structure and as finished prose in this book\'s voice. Closely mirror its sentence length, paragraphing rhythm, inner-monologue cadence, punctuation energy, dialogue tagging, and closeness to the viewpoint; never reuse its phrases, images, or names.'
  const label = (zhLabel: string, enLabel: string, index: number) => (zh ? zhLabel : enLabel) + ` ${index + 1}`
  const pairs = samples.map((sample, index) => [
    `${label('故事结构', 'Structure', index)}:`,
    sample.source.trim(),
    `${label('正文', 'Prose', index)}:`,
    `"""\n${sample.text.trim()}\n"""`,
  ].join('\n'))
  return [intro, ...pairs].join('\n\n')
}

/** Longest stretch of `content` copied verbatim from a reference passage, or null. */
export function findReferenceOverlap(content: string, samples: string[]): string | null {
  const cjk = new RegExp(CJK_CLASS).test(content)
  const length = cjk ? 16 : 70
  const haystack = content.replace(/\s+/g, '')
  if (haystack.length < length) return null

  for (const sample of samples) {
    const reference = sample.replace(/\s+/g, '')
    for (let index = 0; index + length <= haystack.length; index += 1) {
      const at = reference.indexOf(haystack.slice(index, index + length))
      if (at === -1) continue
      let start = index
      let end = index + length
      while (start > 0 && at > index - start && haystack[start - 1] === reference[at - (index - start) - 1]) start -= 1
      while (end < haystack.length && at + (end - index) < reference.length && haystack[end] === reference[at + (end - index)]) end += 1
      return haystack.slice(start, end)
    }
  }
  return null
}
