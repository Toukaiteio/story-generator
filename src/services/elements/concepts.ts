import type { ElementKind, ElementStateProposal, StoryElement } from '@/types/element'
import type { ProviderModelRef } from '@/types/provider'
import { isElementKind } from './index'
import { runStructuredLoop } from '@/services/agent/loop'

const MAX_ANALYSIS_CHARS = 4000
const MAX_CONCEPTS = 6
const MAX_KNOWN_PROMPT_NAMES = 80
export const CONCEPT_SCAN_MIN_CHARS = 300
export const CONCEPT_SCAN_INTERVAL_MS = 60_000
export const CONCEPT_SCAN_OVERLAP = 400

/** Pure helper for incremental scan window calculation and chapter-shrink recovery. */
export function resolveConceptScanWindow(input: {
  contentLength: number
  scannedChars: number
  scannedAt: number
  now: number
  force?: boolean
}): { action: 'skip' | 'rebaseline' | 'scan'; from: number } {
  const { contentLength, scannedChars, scannedAt, now, force } = input
  if (contentLength === 0) {
    return scannedChars > 0 ? { action: 'rebaseline', from: 0 } : { action: 'skip', from: 0 }
  }
  if (contentLength < scannedChars && !force) {
    return { action: 'rebaseline', from: 0 }
  }
  if (!force) {
    if (contentLength - scannedChars < CONCEPT_SCAN_MIN_CHARS) return { action: 'skip', from: 0 }
    if (now - scannedAt < CONCEPT_SCAN_INTERVAL_MS) return { action: 'skip', from: 0 }
  }
  const anchor = Math.min(scannedChars, contentLength)
  const from = Math.max(0, anchor - CONCEPT_SCAN_OVERLAP)
  return { action: 'scan', from }
}

const SYSTEM = `You detect NEW story concepts in a passage from a novel: named characters, places, objects, organizations, notable events, or ongoing threads worth tracking as living story state.
Rules:
- Only propose concepts whose exact name appears in the passage.
- Skip everything already in the known list. Skip generic nouns, unnamed figures, and one-off mentions.
- summary: one sentence stating what the concept is right now, grounded in the passage.
- Respond with JSON only, shape:
{"concepts":[{"name":"...","kind":"character|event|thread|location|object","summary":"..."}]}`

export function knownConceptNames(elements: StoryElement[]): Set<string> {
  const names = new Set<string>()
  for (const element of elements) {
    names.add(element.name.toLowerCase())
    for (const alias of element.aliases ?? []) names.add(alias.toLowerCase())
  }
  return names
}

/**
 * Only injects known names/aliases that actually appear in the passage, so
 * large element bibles never bloat the prompt while dedupe still checks all.
 */
export function filterKnownNamesInPassage(elements: StoryElement[], passage: string): string[] {
  const haystack = passage.toLowerCase()
  const matched: string[] = []
  for (const name of knownConceptNames(elements)) {
    if (!name || !haystack.includes(name)) continue
    matched.push(name)
    if (matched.length >= MAX_KNOWN_PROMPT_NAMES) break
  }
  return matched
}

/** Keeps only genuinely new, well-formed concepts; drops known names and duplicates. */
export function dedupeConcepts(
  raw: any,
  existing: StoryElement[],
  chapterIndex: number,
  dismissedNames: string[] = [],
): ElementStateProposal[] {
  const known = knownConceptNames(existing)
  for (const name of dismissedNames) {
    const normalized = name.trim().toLowerCase()
    if (normalized) known.add(normalized)
  }
  const proposals: ElementStateProposal[] = []
  const seen = new Set<string>()
  const items = Array.isArray(raw?.concepts) ? raw.concepts : []
  for (const item of items) {
    const name = typeof item?.name === 'string' ? item.name.trim() : ''
    const summary = typeof item?.summary === 'string' ? item.summary.trim() : ''
    if (!name || !summary) continue
    const key = name.toLowerCase()
    if (known.has(key) || seen.has(key)) continue
    seen.add(key)
    proposals.push({
      name,
      kind: isElementKind(item?.kind) ? item.kind as ElementKind : 'object',
      state: {
        chapterIndex,
        status: 'introduced',
        summary,
      },
    })
    if (proposals.length >= MAX_CONCEPTS) break
  }
  return proposals
}

/**
 * One cheap structured call over the newest passage text; the caller decides
 * when to spend it (size and interval gates live in the app layer).
 */
export async function extractNewConcepts(input: {
  text: string
  chapterIndex: number
  existing: StoryElement[]
  dismissedNames?: string[]
  modelRef: ProviderModelRef
  signal?: AbortSignal
}): Promise<ElementStateProposal[]> {
  const passage = input.text.length > MAX_ANALYSIS_CHARS
    ? input.text.slice(-MAX_ANALYSIS_CHARS)
    : input.text
  if (!passage.trim()) return []

  const knownInPassage = filterKnownNamesInPassage(input.existing, passage)
  const payload = await runStructuredLoop({
    modelRef: input.modelRef,
    system: SYSTEM,
    contextBlocks: [
      `Known concepts in passage (never propose these):\n${knownInPassage.length ? knownInPassage.map(name => `- ${name}`).join('\n') : '(none in passage)'}`,
    ],
    prompt: [
      `Chapter index: ${input.chapterIndex} (chapter ${input.chapterIndex + 1}).`,
      'Passage:',
      passage,
    ].join('\n\n'),
    temperature: 0.2,
    maxTokens: 1024,
    signal: input.signal,
  })
  return dedupeConcepts(payload, input.existing, input.chapterIndex, input.dismissedNames)
}
