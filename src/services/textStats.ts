export interface ChapterTextStats {
  /** Chinese characters excluding punctuation (one han character = one). */
  cjkChars: number
  /** Chinese characters plus every punctuation mark (one mark = one). */
  cjkWithPunctuation: number
  /** English word tokens. */
  englishWords: number
}

// Same han range as countWords in agent/validation so both counters agree.
const CJK_PATTERN = /[\u3400-\u9fff\uf900-\ufaff]/g
const PUNCTUATION_PATTERN = /\p{P}/gu
const ENGLISH_WORD_PATTERN = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g

export function chapterTextStats(content: string): ChapterTextStats {
  const cjkChars = content.match(CJK_PATTERN)?.length ?? 0
  const punctuation = content.match(PUNCTUATION_PATTERN)?.length ?? 0
  const englishWords = content.match(ENGLISH_WORD_PATTERN)?.length ?? 0
  return {
    cjkChars,
    cjkWithPunctuation: cjkChars + punctuation,
    englishWords,
  }
}

export type TextStatsTranslate = (phrase: string) => string

/**
 * Status-bar line: Chinese runs show both word counts, English runs add the
 * word token count, and both can appear together for bilingual text.
 */
export function formatChapterTextStats(stats: ChapterTextStats, tr: TextStatsTranslate): string {
  const parts: string[] = []
  if (stats.cjkChars > 0) {
    parts.push(`${tr('Without punctuation')} ${stats.cjkChars}`, `${tr('With punctuation')} ${stats.cjkWithPunctuation}`)
  }
  if (stats.englishWords > 0) {
    parts.push(`${tr('English words')} ${stats.englishWords}`)
  }
  return parts.join(' · ')
}
