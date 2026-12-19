import { countWords, isPlaceholderText } from '@/services/agent/validation'

export type SourceLabel =
  | 'action'
  | 'detail'
  | 'thought'
  | 'dialogue'
  | 'reveal'
  | 'withhold'
  | 'pace'
  | 'summary'

export type SourceLanguage = 'zh' | 'en'

export interface SourceLine {
  label: SourceLabel
  speaker?: string
  text: string
  note?: string
}

export interface SourceBeat {
  title: string
  lines: SourceLine[]
}

export interface SourceScene {
  heading: string
  goal: string
  beats: SourceBeat[]
}

export interface ChapterSource {
  lang: SourceLanguage
  scenes: SourceScene[]
  beats: SourceBeat[]
  labeled: number
  unlabeled: number
}

export interface SourceAudit {
  beats: number
  issues: string[]
}

const WORD = {
  scene: { zh: '场景', en: 'Scene' },
  beat: { zh: '节拍', en: 'Beat' },
  goal: { zh: '目标', en: 'Goal' },
}

const QUOTE: Record<SourceLanguage, [string, string]> = {
  zh: ['「', '」'],
  en: ['"', '"'],
}

export const SOURCE_LABEL_TEXT: Record<SourceLabel, Record<SourceLanguage, string>> = {
  action: { zh: '动作', en: 'Action' },
  detail: { zh: '细节', en: 'Detail' },
  thought: { zh: '心声', en: 'Thought' },
  dialogue: { zh: '对白', en: 'Dialogue' },
  reveal: { zh: '揭示', en: 'Reveal' },
  withhold: { zh: '留白', en: 'Withhold' },
  pace: { zh: '节奏', en: 'Pace' },
  summary: { zh: '略写', en: 'Summary' },
}

const LABEL_ALIASES: Record<SourceLabel, string> = {
  action: '动作|行动|action',
  detail: '细节|detail',
  thought: '心声|内心|心理|thought|interiority',
  dialogue: '对白|对话|台词|dialogue|speech',
  reveal: '揭示|信息|reveal',
  withhold: '留白|withhold',
  pace: '节奏|pace',
  summary: '略写|概述|summary|montage',
}

const LABEL_BY_ALIAS = new Map<string, SourceLabel>(
  (Object.keys(LABEL_ALIASES) as SourceLabel[])
    .flatMap(label => LABEL_ALIASES[label].split('|').map(alias => [alias, label] as const)),
)

// Headers may number with Arabic or Chinese numerals; the heading is whatever follows.
const NUMBER = '(?:(?:\\d+|[一二三四五六七八九十百零两]+)?)'
const header = (word: string) => new RegExp(
  `^\\s*(?:#{1,6}\\s*)?(${word})(?![a-z-])\\s*[:：]?\\s*${NUMBER}\\s*[:：.\\-—]?\\s*(.*)$`,
  'i',
)
const SCENE_RE = header('场景|scene')
const BEAT_RE = header('节拍|beat')
const GOAL_RE = /^\s*(?:[-*]\s*)?(目标|goal)(?![a-z-])\s*[:：]\s*(.*)$/i
const FIELD_RE = /^\s*(?:[-*]\s*)?([^\s:：()（）]{1,12})\s*[:：]\s*(.*)$/
const SPEAKER_RE = /^\s*(?:[-*]\s*)?([^\s:：「“『‘"']{1,12})\s*[:：]\s*([「“『‘"'].*)$/
const QUOTED_LINE_RE = /^\s*(?:[-*]\s*)?([「“『‘"'].*)$/
const NOTE_RE = /[（(]([^（）()]{1,80})[)）]\s*$/
const FENCE_RE = /^(?:```|-{3,}|\*{3,})/
const OUTER_QUOTES_RE = /^([「“『‘"'])([\s\S]*)([」”』’"'])$/
const SPEAKER_SPLIT_RE = /^([^:：「”』’]+?)\s*[:：]\s*(.+)$/

export function isChineseLanguage(language?: string): boolean {
  return /^(zh|cn|chinese|中文|汉语)/i.test((language ?? '').trim())
}

function readNote(text: string): { text: string; note?: string } {
  const match = NOTE_RE.exec(text)
  if (!match) return { text: text.trim() }
  const body = text.slice(0, match.index).trim()
  return body ? { text: body, note: match[1].trim() } : { text: text.trim() }
}

function stripQuotes(text: string): string {
  const match = OUTER_QUOTES_RE.exec(text.trim())
  return match ? match[2].trim() : text.trim()
}

function parseFieldLine(line: string): { line: SourceLine; chinese: boolean } | null {
  const field = FIELD_RE.exec(line)
  const label = field ? LABEL_BY_ALIAS.get(field[1].toLowerCase()) : undefined
  if (field && label) {
    const chinese = /[\u3400-\u9fff]/.test(field[1])
    const { text, note } = readNote(field[2])
    const split = label === 'dialogue' ? SPEAKER_SPLIT_RE.exec(text) : null
    const spoken = split ? { speaker: split[1].trim(), text: stripQuotes(split[2]) } : { text }
    return { line: { label, ...spoken, ...(note ? { note } : {}) }, chinese }
  }

  const speaker = SPEAKER_RE.exec(line)
  const raw = speaker ? speaker[2] : QUOTED_LINE_RE.exec(line)?.[1]
  if (!raw) return null
  const { text, note } = readNote(raw)
  return {
    line: {
      label: 'dialogue',
      ...(speaker ? { speaker: speaker[1].trim() } : {}),
      text: stripQuotes(text),
      ...(note ? { note } : {}),
    },
    chinese: false,
  }
}

/** Joins two prose fragments, adding a space only where Latin text needs one. */
export function joinProse(previous: string, next: string): string {
  const space = /[A-Za-z0-9,.;:!?)”’"']$/.test(previous) && /^[A-Za-z0-9("‘“]/.test(next) ? ' ' : ''
  return `${previous}${space}${next}`
}

/** Parses chapter source leniently: recognised lines are kept, anything else continues the previous line. */
export function parseChapterSource(text: string): ChapterSource {
  const source: ChapterSource = { lang: 'en', scenes: [], beats: [], labeled: 0, unlabeled: 0 }
  let scene: SourceScene | null = null
  let beat: SourceBeat | null = null

  const openBeat = (title: string): SourceBeat => {
    if (!scene) {
      scene = { heading: '', goal: '', beats: [] }
      source.scenes.push(scene)
    }
    beat = { title, lines: [] }
    scene.beats.push(beat)
    source.beats.push(beat)
    return beat
  }
  const currentBeat = (): SourceBeat => beat ?? openBeat('')

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || FENCE_RE.test(line)) continue

    const sceneMatch = SCENE_RE.exec(line)
    if (sceneMatch) {
      if (sceneMatch[1] === '场景') source.lang = 'zh'
      scene = { heading: sceneMatch[2].trim(), goal: '', beats: [] }
      source.scenes.push(scene)
      beat = null
      continue
    }

    const goalMatch = GOAL_RE.exec(line)
    if (goalMatch && scene && !beat) {
      if (goalMatch[1] === '目标') source.lang = 'zh'
      scene.goal = goalMatch[2].trim()
      continue
    }

    const beatMatch = BEAT_RE.exec(line)
    if (beatMatch) {
      if (beatMatch[1] === '节拍') source.lang = 'zh'
      openBeat(beatMatch[2].trim())
      continue
    }

    const field = parseFieldLine(line)
    if (field) {
      if (field.chinese) source.lang = 'zh'
      source.labeled += 1
      currentBeat().lines.push(field.line)
      continue
    }

    source.unlabeled += 1
    const lines = (beat as SourceBeat | null)?.lines
    const last = lines?.[lines.length - 1]
    if (last) last.text = joinProse(last.text, line)
  }

  return source
}

function renderLine(item: SourceLine, lang: SourceLanguage): string {
  const [open, close] = QUOTE[lang]
  const note = item.note ? (lang === 'zh' ? `（${item.note}）` : ` (${item.note})`) : ''
  if (item.label === 'dialogue') {
    const speaker = item.speaker ? `${item.speaker}: ` : ''
    return `- ${SOURCE_LABEL_TEXT.dialogue[lang]}: ${speaker}${open}${item.text}${close}${note}`
  }
  return `- ${SOURCE_LABEL_TEXT[item.label][lang]}: ${item.text}${note}`
}

/** Canonical form: sequential scene and beat numbers, one spelling per label. */
export function renderChapterSource(source: ChapterSource): string {
  let beatNumber = 0
  return source.scenes.map((scene, index) => {
    const heading = scene.heading.trim()
    const lines = [`# ${WORD.scene[source.lang]} ${index + 1}${heading ? `: ${heading}` : ''}`]
    if (scene.goal.trim()) lines.push(`${WORD.goal[source.lang]}: ${scene.goal.trim()}`)
    for (const beat of scene.beats) {
      beatNumber += 1
      const title = beat.title.trim()
      lines.push(`## ${WORD.beat[source.lang]} ${beatNumber}${title ? `: ${title}` : ''}`)
      lines.push(...beat.lines.map(item => renderLine(item, source.lang)))
    }
    return lines.join('\n')
  }).join('\n\n')
}

/** Structural checks only; whether the story is good stays the author's job. */
export function auditChapterSource(text: string, options: { minBeats?: number } = {}): SourceAudit {
  const source = text.trim()
  const parsed = parseChapterSource(source)
  const beats = parsed.beats.length
  const issues: string[] = []

  if (!source || isPlaceholderText(source)) issues.push('The chapter source is empty.')
  if (!beats) {
    issues.push('No beats found. Start every beat with a header line such as "## 节拍 1: 标题" or "## Beat 1: title".')
  }
  const lines = parsed.labeled + parsed.unlabeled
  if (lines && parsed.labeled / lines < 0.6) {
    issues.push('Most lines are unlabeled. Write one labeled line per item (动作/细节/心声/对白/揭示/留白/节奏/略写: ...) instead of prose paragraphs.')
  }
  const emptyBeats = parsed.beats.filter(beat => !beat.lines.length).length
  if (emptyBeats) issues.push(`${emptyBeats} beat(s) have no content lines.`)
  if (beats && options.minBeats && beats < options.minBeats) {
    issues.push(`Only ${beats} beats; the chapter needs at least ${options.minBeats}. Split beats that bundle several changes and add the missing ones.`)
  }

  return { beats, issues }
}

/** How many beats a chapter of `targetWords` needs at the reference's words-per-beat. */
export function beatTargets(targetWords: number, wordsPerBeat: number): { targetBeats: number; minBeats: number } {
  const targetBeats = Math.max(6, Math.min(120, Math.ceil(targetWords / Math.max(1, wordsPerBeat))))
  return { targetBeats, minBeats: Math.max(4, Math.ceil(targetBeats * 0.8)) }
}

export function sourceWords(text: string): number {
  return countWords(text)
}
