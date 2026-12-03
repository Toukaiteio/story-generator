export function stripCodeFence(content: string) {
  const trimmed = content.trim()
  if (!trimmed.startsWith('```')) return trimmed
  return trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
}

export function extractJsonObject(content: string) {
  const stripped = stripCodeFence(content)
  const start = stripped.indexOf('{')
  const end = stripped.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Response does not contain a valid JSON object')
  }
  return stripped.slice(start, end + 1)
}

export function extractJsonPayload(content: string) {
  const stripped = stripCodeFence(content)
  const objectStart = stripped.indexOf('{')
  const objectEnd = stripped.lastIndexOf('}')
  const arrayStart = stripped.indexOf('[')
  const arrayEnd = stripped.lastIndexOf(']')

  if (arrayStart !== -1 && arrayEnd !== -1 && arrayEnd > arrayStart && (objectStart === -1 || arrayStart < objectStart)) {
    return stripped.slice(arrayStart, arrayEnd + 1)
  }

  if (objectStart !== -1 && objectEnd !== -1 && objectEnd > objectStart) {
    return stripped.slice(objectStart, objectEnd + 1)
  }

  throw new Error('Response does not contain a valid JSON payload')
}

export function countWords(content: string) {
  const text = content.trim()
  if (!text) return 0

  const cjkChars = text.match(/[\u3400-\u9fff\uf900-\ufaff]/g)?.length ?? 0
  const nonCjkText = text.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, ' ')
  const wordTokens = nonCjkText.match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g)?.length ?? 0
  return cjkChars + wordTokens
}

export function countParagraphs(content: string) {
  return content
    .split(/\n\s*\n/)
    .map(part => part.trim())
    .filter(Boolean)
    .length
}

export function containsMetaCommentary(content: string) {
  return /(\bAs an AI\b|\bI can(?:not|'t)\b|\bHere(?:'s| is) the (?:result|response)\b|```)/i.test(content)
}

export function containsChapterBreakdown(content: string) {
  return /(?:chapter\s*(?:one|two|three|four|five|six|seven|eight|nine|ten|[ivxlcdm]+|\d+)|第\s*[0-9一二三四五六七八九十百千]+\s*(?:章|节))/i.test(content)
}

/** Catches lazy model filler ("...", "…", "N/A") that would poison structured plans. */
export function isPlaceholderText(value: unknown): boolean {
  const text = String(value ?? '').trim()
  if (!text) return true
  if (/^(unknown|untitled|n\/a|null|none|\?)$/i.test(text)) return true
  if (/^[.。·…\s]+$/.test(text)) return true
  return /chapter\s*#?\s*\?|name\s*:\s*unknown/i.test(text)
}

export function validateCharacterRoleComposition(items: any[]): string[] {
  const issues: string[] = []
  let protagonistCount = 0
  let antagonistCount = 0

  for (const item of items) {
    const role = typeof item?.role === 'string' ? item.role.trim().toLowerCase() : ''
    if (role === 'protagonist') protagonistCount += 1
    if (role === 'antagonist') antagonistCount += 1
  }

  if (protagonistCount !== 1) {
    issues.push(`Character set must contain exactly one protagonist; found ${protagonistCount}.`)
  }

  if (antagonistCount < 1) {
    issues.push('Character set must contain at least one antagonist or opposing force.')
  }

  return issues
}
