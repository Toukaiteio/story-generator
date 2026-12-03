import type { CanvasNodeConfig, CanvasStepKind } from '@/types/canvas'

export interface StepFocusPreset {
  key: string
  label: string
  directive: string
}

export const STEP_FOCUS_LIMIT = 6

export const STEP_FOCUS_PRESETS: Partial<Record<CanvasStepKind, StepFocusPreset[]>> = {
  plan: [
    { key: 'tension', label: 'Pacing and tension', directive: 'Shape the beats so tension rises and releases deliberately across the chapter.' },
    { key: 'conflict', label: 'Conflict escalation', directive: 'Make the central conflict escalate through concrete choices and consequences.' },
    { key: 'reveals', label: 'Information reveals', directive: 'Order the reveals so the reader learns each fact at the moment it lands hardest.' },
    { key: 'motives', label: 'Character motives', directive: 'Give every involved character a clear, active want that drives their actions.' },
    { key: 'foreshadow', label: 'Setup and payoff', directive: 'Plant or pay off earlier setups without explaining them to the reader.' },
    { key: 'hook', label: 'Ending hook', directive: 'End on a specific unresolved turn that pulls into the next chapter.' },
  ],
  write: [
    { key: 'dialogue', label: 'Dialogue first', directive: 'Carry the scene through dialogue and subtext; keep narration lean.' },
    { key: 'sensory', label: 'Sensory detail', directive: 'Ground the scene in concrete sensory detail and physical texture.' },
    { key: 'action', label: 'Action pace', directive: 'Keep the action brisk with short beats and clear physical causality.' },
    { key: 'interiority', label: 'Interiority', directive: 'Put weight on the viewpoint character\'s thoughts, doubts, and decisions.' },
    { key: 'scenes', label: 'Scene rendering', directive: 'Render events as dramatized scenes with presence rather than summary.' },
    { key: 'restraint', label: 'Restraint', directive: 'Hold back explanation and let the reader infer; avoid naming the emotion.' },
  ],
  proofread: [
    { key: 'grammar', label: 'Typos and grammar', directive: 'Focus on typos, grammar, punctuation, and malformed sentences.' },
    { key: 'continuity', label: 'Timeline continuity', directive: 'Focus on timeline, location, and factual continuity against earlier chapters.' },
    { key: 'character', label: 'Character consistency', directive: 'Focus on consistency of names, appearance, knowledge, voice, and established traits.' },
    { key: 'logic', label: 'Logic and causality', directive: 'Focus on causal gaps, contradictions, and events that happen without a cause.' },
    { key: 'pacing', label: 'Pacing and redundancy', directive: 'Focus on repetition, redundancy, and passages that drag the pace.' },
    { key: 'dialogue', label: 'Dialogue naturalness', directive: 'Focus on dialogue that sounds written, tags, and speech that breaks character voice.' },
  ],
  polish: [
    { key: 'voice', label: 'Narrative voice', directive: 'Strengthen the narrative voice and keep it consistent across the chapter.' },
    { key: 'concise', label: 'Tighten prose', directive: 'Cut filler, hedging, and over-explaining without losing meaning.' },
    { key: 'rhythm', label: 'Sentence rhythm', directive: 'Vary sentence length and rhythm so the prose breathes.' },
    { key: 'imagery', label: 'Word choice and imagery', directive: 'Sharpen word choice and imagery; replace abstract phrasing with concrete detail.' },
    { key: 'humanize', label: 'Remove AI tells', directive: 'Remove AI writing tells: staged run-ups, forced triads, and dramatic one-line closers.' },
    { key: 'dialogue', label: 'Dialogue polish', directive: 'Polish dialogue for natural cadence and distinct character voices.' },
  ],
}

/** Human-readable summary of a step node's configuration. */
export function stepFocusSummary(
  step: CanvasStepKind | undefined,
  config: CanvasNodeConfig | undefined,
  translate: (key: string) => string,
): string[] {
  if (!step || !config) return []
  const presets = STEP_FOCUS_PRESETS[step] ?? []
  const lines = (config.focus ?? [])
    .map(key => presets.find(item => item.key === key))
    .filter((item): item is StepFocusPreset => !!item)
    .map(item => translate(item.label))
  const note = config.note?.trim()
  if (note) lines.push(note)
  return lines
}

/** Compiles a node's selected directions and one-line note into model instructions. */
export function stepDirective(step: CanvasStepKind | undefined, config: CanvasNodeConfig | undefined): string {
  if (!step || !config) return ''
  const presets = STEP_FOCUS_PRESETS[step] ?? []
  const lines = (config.focus ?? [])
    .map(key => presets.find(item => item.key === key)?.directive)
    .filter((text): text is string => !!text)
  const note = config.note?.trim()
  if (note) lines.push(note)
  return lines.map(line => `- ${line}`).join('\n')
}
