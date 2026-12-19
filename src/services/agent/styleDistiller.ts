import { runAgentLoop, runStructuredLoop } from './loop'
import type { ProviderModelRef } from '@/types/provider'
import type { WritingStyleSkill } from '@/types/writingStyle'

export const MAX_DISTILL_ROUNDS = 3

export interface StyleDistillerOptions {
  modelRef: ProviderModelRef
  contextTokens?: number | null
  maxTokens?: number
  language?: string
  signal?: AbortSignal
  maxRounds?: number
  onProgress?: (progress: { done: number; total: number }) => void
}

export interface StyleDistillResult {
  guide: string
  skill: WritingStyleSkill
  passed: boolean
  rounds: number
  sampleOutput: string
  critique: string
}

interface AnalyzedStyle {
  guide: string
  skill: WritingStyleSkill
}

interface JudgeVerdict {
  passed: boolean
  score: number
  reason: string
  revisions: string[]
}

function asStringList(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.map(item => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
    : []
}

function trimReference(reference: string, maxChars = 6000): string {
  const clean = reference.trim()
  if (clean.length <= maxChars) return clean
  const head = Math.round(maxChars * 0.6)
  const tail = maxChars - head
  return `${clean.slice(0, head)}\n...\n${clean.slice(-tail)}`
}

async function analyzeStyle(
  reference: string,
  options: StyleDistillerOptions,
  previous?: { guide: string; reason: string; revisions: string[] },
): Promise<AnalyzedStyle> {
  const lang = options.language || '中文'
  const system = [
    'You are a literary style analyst. Study the reference passage and write an actionable guide explaining how to reproduce this exact voice on any new scene.',
    'Do not summarize plot or copy character names/phrases. Cover concretely:',
    '1. Sentence length, clause rhythm, and paragraphing cadence.',
    '2. Density of sensory description, metaphor/rhetoric (give an explicit per-300-word cap), and world detail.',
    '3. Dialogue pacing, tagging habits, and inner-monologue frequency (distinguish grounded situational self-deprecation from detached theatrical quips).',
    '4. POV distance, emotional restraint vs directness, and punctuation energy.',
    '5. Specific habits, clichés, forced metaphors, and stagey one-liners to AVOID.',
    `Write every field in ${lang}. Return JSON only: {"signature","whenToUse","rules":[],"antiPatterns":[],"guide"}.`,
  ].join('\n')

  const promptParts = [`Reference passage:\n"""\n${trimReference(reference)}\n"""`]
  if (previous) {
    promptParts.push(
      `Previous guide (did not pass blind recreation check):\n${previous.guide}`,
      `Judge feedback:\n${previous.reason}`,
      previous.revisions.length ? `Required revisions:\n${previous.revisions.map(item => `- ${item}`).join('\n')}` : '',
      'Revise the guide to close every gap identified by the judge.',
    )
  }

  const parsed = await runStructuredLoop({
    modelRef: options.modelRef,
    contextTokens: options.contextTokens,
    maxTokens: options.maxTokens ?? 64000,
    temperature: 0.4,
    system,
    prompt: promptParts.filter(Boolean).join('\n\n'),
    signal: options.signal,
    language: lang,
  })

  const rules = asStringList(parsed.rules)
  const antiPatterns = asStringList(parsed.antiPatterns)
  const signature = typeof parsed.signature === 'string' ? parsed.signature.trim() : ''
  const whenToUse = typeof parsed.whenToUse === 'string' ? parsed.whenToUse.trim() : ''
  const guide = typeof parsed.guide === 'string' && parsed.guide.trim()
    ? parsed.guide.trim()
    : [
        signature,
        rules.length ? rules.map(item => `- ${item}`).join('\n') : '',
        antiPatterns.length ? `Avoid:\n${antiPatterns.map(item => `- ${item}`).join('\n')}` : '',
      ].filter(Boolean).join('\n\n')

  return {
    guide,
    skill: {
      signature,
      whenToUse,
      rules,
      antiPatterns,
      exemplars: [],
    },
  }
}

async function recreateSample(
  analyzed: AnalyzedStyle,
  options: StyleDistillerOptions,
): Promise<string> {
  const lang = options.language || '中文'
  const isZh = /zh|中/i.test(lang)
  const scenePrompt = isZh
    ? '写一段约 300–500 字的独立短场景：两个刚熟络不久的人在雨后的便利店门口偶然碰面，聊了几句无关紧要的事，其中一人其实有话想说但最终没说出口。不要出现任何风格说明或标题，只输出正文。'
    : 'Write a standalone 250–400 word scene: two recent acquaintances run into each other outside a convenience store after rain, exchange small talk, and one almost mentions something important before holding back. Output prose only.'

  const rulesBlock = analyzed.skill.rules.length
    ? `Rules:\n${analyzed.skill.rules.map(item => `- ${item}`).join('\n')}`
    : ''
  const avoidBlock = analyzed.skill.antiPatterns.length
    ? `Avoid:\n${analyzed.skill.antiPatterns.map(item => `- ${item}`).join('\n')}`
    : ''

  const result = await runAgentLoop({
    modelRef: options.modelRef,
    contextTokens: options.contextTokens,
    maxTokens: options.maxTokens ?? 64000,
    temperature: 0.75,
    system: [
      'You are a fiction writer. Follow ONLY the provided style guide precisely to write the requested scene.',
      analyzed.skill.signature ? `Voice signature: ${analyzed.skill.signature}` : '',
      rulesBlock,
      avoidBlock,
      `Style guide:\n${analyzed.guide}`,
      'Output story prose only.',
    ].filter(Boolean).join('\n\n'),
    prompt: scenePrompt,
    signal: options.signal,
    language: lang,
  })
  return result.content.trim()
}

async function judgeStyleMatch(
  reference: string,
  sample: string,
  options: StyleDistillerOptions,
): Promise<JudgeVerdict> {
  const lang = options.language || '中文'
  const parsed = await runStructuredLoop({
    modelRef: options.modelRef,
    contextTokens: options.contextTokens,
    maxTokens: options.maxTokens ?? 64000,
    temperature: 0.2,
    system: [
      'You are an independent literary style judge.',
      'Compare the ORIGINAL reference passage against a BLIND RECREATION written purely from a distilled style guide.',
      'Ignore plot, characters, and setting. Judge ONLY voice similarity: sentence rhythm, paragraph cadence, description/rhetoric density, dialogue & inner-monologue habits, punctuation energy, POV distance, and clichés.',
      'Hard quality gates (fail immediately and set passed: false if violated, unless the ORIGINAL reference itself clearly does it):',
      '1. Metaphor density cap: allow at most 1–2 common-sense everyday metaphors per 300 words/characters. Reject any forced or illogical metaphor (mixing incompatible physical logic) or habitual "every paragraph has a simile like 像……/仿佛……". Demand downgrading excess metaphors to plain literal wording or concrete action.',
      '2. Grounded banter vs theatrical quips: self-deprecation rooted in the character\'s immediate concrete situation is good. Reject detached, stagey, overly polished punchlines or show-off aphorisms that sound like AI-crafted "clever lines" rather than an authentic in-the-moment reaction.',
      `Write reason and revisions in ${lang}. Return JSON only: {"passed": boolean, "score": 0-100, "reason": "concise verdict", "revisions": ["concrete actionable instruction to fix the style guide"]}.`,
      'Pass (passed: true) only if both hard gates pass and the recreation genuinely reads like the same authorial voice (score >= 80).',
    ].join('\n'),
    prompt: [
      `ORIGINAL reference:\n"""\n${trimReference(reference, 3500)}\n"""`,
      `BLIND RECREATION:\n"""\n${sample}\n"""`,
    ].join('\n\n'),
    signal: options.signal,
    language: lang,
  })

  const score = Number.isFinite(Number(parsed.score)) ? Math.max(0, Math.min(100, Number(parsed.score))) : 0
  return {
    passed: Boolean(parsed.passed) && score >= 80,
    score,
    reason: typeof parsed.reason === 'string' ? parsed.reason.trim() : '',
    revisions: asStringList(parsed.revisions),
  }
}

/**
 * Three-stage iterative style distillation:
 * Analyzer summarizes the voice -> independent Writer recreates a blind sample ->
 * independent Judge scores the match and feeds concrete revisions back (up to 3 rounds).
 */
export async function distillStyleFromReference(
  reference: string,
  options: StyleDistillerOptions,
): Promise<StyleDistillResult> {
  const cleanRef = reference.trim()
  if (!cleanRef) {
    throw new Error('Reference text is empty.')
  }
  const maxRounds = Math.max(1, Math.min(MAX_DISTILL_ROUNDS, options.maxRounds ?? MAX_DISTILL_ROUNDS))
  let previous: { guide: string; reason: string; revisions: string[] } | undefined
  let best: StyleDistillResult | null = null
  let bestScore = -1

  for (let round = 1; round <= maxRounds; round += 1) {
    options.onProgress?.({ done: round, total: maxRounds })
    const analyzed = await analyzeStyle(cleanRef, options, previous)
    const sampleOutput = await recreateSample(analyzed, options)
    const verdict = await judgeStyleMatch(cleanRef, sampleOutput, options)

    const current: StyleDistillResult = {
      guide: analyzed.guide,
      skill: analyzed.skill,
      passed: verdict.passed,
      rounds: round,
      sampleOutput,
      critique: verdict.reason,
    }
    if (verdict.score >= bestScore) {
      bestScore = verdict.score
      best = current
    }
    if (verdict.passed) return current
    previous = { guide: analyzed.guide, reason: verdict.reason, revisions: verdict.revisions }
  }

  return best!
}
