export interface ChapterTextEdit {
  oldText: string
  newText: string
}

export type ChapterEditResult =
  | { ok: true; content: string }
  | { ok: false; code: 'invalid_arguments' | 'text_not_found' | 'ambiguous_match'; message: string; hint: string }

/** Applies exact snippet replacements sequentially; fails if any snippet is missing or ambiguous. */
export function applyChapterEdits(source: string, edits: ChapterTextEdit[], chapterIndex: number): ChapterEditResult {
  if (!edits.length) {
    return {
      ok: false,
      code: 'invalid_arguments',
      message: 'edit_chapter_content requires at least one edit.',
      hint: 'Pass edits as a non-empty array of { oldText, newText }.',
    }
  }
  let working = source
  for (let i = 0; i < edits.length; i++) {
    const { oldText, newText } = edits[i]
    if (!oldText) {
      return {
        ok: false,
        code: 'invalid_arguments',
        message: `Edit #${i + 1} has an empty oldText.`,
        hint: 'Copy the exact existing text from read_chapter_content into oldText.',
      }
    }
    const first = working.indexOf(oldText)
    if (first === -1) {
      return {
        ok: false,
        code: 'text_not_found',
        message: `Edit #${i + 1} could not find "${oldText.slice(0, 80)}" in chapter ${chapterIndex}.`,
        hint: 'Call read_chapter_content first and copy the exact substring verbatim.',
      }
    }
    const second = working.indexOf(oldText, first + oldText.length)
    if (second !== -1) {
      return {
        ok: false,
        code: 'ambiguous_match',
        message: `Edit #${i + 1} matched multiple locations in chapter ${chapterIndex}.`,
        hint: 'Include more surrounding context in oldText so it matches uniquely.',
      }
    }
    working = `${working.slice(0, first)}${newText}${working.slice(first + oldText.length)}`
  }
  return { ok: true, content: working }
}

export function readChapterEdits(args: Record<string, any>): ChapterTextEdit[] | { error: string } {
  if (!Array.isArray(args.edits) || !args.edits.length) {
    return { error: 'edits must be a non-empty array of { oldText, newText }' }
  }
  const edits: ChapterTextEdit[] = []
  for (const item of args.edits) {
    if (!item || typeof item !== 'object' || typeof item.oldText !== 'string' || typeof item.newText !== 'string') {
      return { error: 'each edit must include string oldText and newText' }
    }
    if (!item.oldText) return { error: 'oldText must not be empty' }
    edits.push({ oldText: item.oldText, newText: item.newText })
  }
  return edits
}
