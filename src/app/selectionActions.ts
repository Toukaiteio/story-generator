
export type SelectionAction = 'deepen' | 'trim' | 'show' | 'dialogue' | 'fix' | 'custom'

export const SELECTION_DIRECTIVES: Record<Exclude<SelectionAction, 'custom'>, string> = {
  deepen: 'Deepen the selected prose: add sensory grounding, subtext, and interiority. Keep the events and meaning identical.',
  trim: 'Tighten the selected prose. Cut filler, redundancy, and over-explaining. Preserve voice and all story facts.',
  show: 'Convert telling into showing: play the moment out in action, gesture, and dialogue. Keep length proportional.',
  dialogue: 'Re-express the selected prose as or with natural dialogue where it earns its place. Keep narration minimal.',
  fix: 'Fix grammar, punctuation, and clarity in the selected prose. Change nothing else.',
}

export const EDITOR_SYSTEM = 'You are a line editor for a novel. You return only replacement prose, no commentary, no quotes around the result, no explanation.'

export interface SelectionContext {
  chapterTitle: string
  chapterNumber: number
  before: string
  after: string
}
