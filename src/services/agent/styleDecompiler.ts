import type { StyleReferenceSample } from '@/types/writingStyle'
import type { ProviderModelRef } from '@/types/provider'
import type { ChatMessage } from '@/types/provider'
import { runAgentLoop } from './loop'
import { countWords } from './validation'
import { auditChapterSource, parseChapterSource, renderChapterSource } from '@/services/chapterSource'
import { chapterSourceSpec } from '@/services/chapterSource/spec'
import { splitReferencePassages } from '@/services/writingStyle/reference'

export interface StyleDecompilerOptions {
  modelRef: ProviderModelRef
  contextTokens?: number | null
  maxTokens?: number | null
  language?: string
  signal?: AbortSignal
  /** Reports passage progress while the pairs are being produced. */
  onProgress?: (progress: { done: number; total: number }) => void
}

const SYSTEM = [
  'You reverse-engineer fiction into chapter source. You output chapter source only: no commentary, no code fences, no rewritten prose.',
  'Record what the writer put on the page, in the order it appears, at the resolution the format defines: one beat per small change. Do not improve the passage, resolve what it leaves unsaid, or add anything it does not contain.',
  'Infer the real intent behind each line of dialogue from context and record it in the trailing parentheses. Use Withhold for what the passage pointedly refuses to state.',
  'Decompile dialogue as it is spoken; render narration only through Action, Detail, Thought, Reveal, Withhold, Pace, and Summary lines.',
]

function toSample(passage: string, output: string): StyleReferenceSample | null {
  const audit = auditChapterSource(output)
  if (audit.issues.length) return null
  return { text: passage, source: renderChapterSource(parseChapterSource(output)) }
}

async function decompilePassage(passage: string, options: StyleDecompilerOptions): Promise<StyleReferenceSample> {
  const request = {
    modelRef: options.modelRef,
    contextTokens: options.contextTokens,
    maxTokens: options.maxTokens ?? undefined,
    signal: options.signal,
    language: options.language,
    temperature: 0.3,
    system: [...SYSTEM, chapterSourceSpec(options.language)].join('\n\n'),
  }
  const prompt = `Decompile this passage:\n"""\n${passage}\n"""`
  const first = await runAgentLoop({ ...request, prompt })
  const sample = toSample(passage, first.content)
  if (sample) return sample

  const history: ChatMessage[] = [
    { role: 'user', content: prompt },
    { role: 'assistant', content: first.content },
  ]
  const second = await runAgentLoop({
    ...request,
    history,
    prompt: `That output is not valid chapter source:\n- ${auditChapterSource(first.content).issues.join('\n- ')}\nReturn the corrected chapter source only.`,
  })
  const recovered = toSample(passage, second.content)
  if (!recovered) {
    throw new Error(`The decompiler returned no usable beats for a ${countWords(passage)}-word passage.`)
  }
  return recovered
}

type PassageResult = { sample: StyleReferenceSample } | { error: string }

/**
 * Turns a style's reference prose into source → prose pairs. A passage that
 * fails is dropped; only a run with no usable passage at all rejects.
 */
export async function decompileReference(reference: string, options: StyleDecompilerOptions): Promise<StyleReferenceSample[]> {
  const passages = splitReferencePassages(reference)
  if (!passages.length) throw new Error('The style has no reference text to decompile.')

  let settled = 0
  options.onProgress?.({ done: 0, total: passages.length })
  const results = await Promise.all(passages.map(async (passage): Promise<PassageResult> => {
    try {
      return { sample: await decompilePassage(passage, options) }
    } catch (error: any) {
      return { error: error?.message || String(error) }
    } finally {
      settled += 1
      options.onProgress?.({ done: settled, total: passages.length })
    }
  }))
  const samples = results.flatMap(result => ('sample' in result ? [result.sample] : []))
  if (!samples.length) {
    const failure = results.find((result): result is { error: string } => 'error' in result)
    throw new Error(`Style decompile failed: ${failure?.error ?? 'unknown error'}`)
  }
  return samples
}
