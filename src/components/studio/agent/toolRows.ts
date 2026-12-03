import type { ToolCallStatusItem } from '@/components/ui/ToolCallStatus.vue'
import { parseToolFeedback } from '@/app'

export type ToolRowKind = 'read' | 'propose' | 'write' | 'ask' | 'run'

export interface ToolRow {
  id: string
  kind: ToolRowKind
  object: string
  status: ToolCallStatusItem['status']
  detail?: string
  /** Human-readable failure reason extracted from the tool result JSON. */
  message?: string
}

const TOOL_ROWS: Record<string, { kind: ToolRowKind; object: string }> = {
  read_story_bible: { kind: 'read', object: 'Story bible' },
  read_chapters: { kind: 'read', object: 'Chapters' },
  read_chapter_content: { kind: 'read', object: 'Chapter text' },
  read_characters: { kind: 'read', object: 'Characters' },
  read_elements: { kind: 'read', object: 'Elements' },
  propose_story_outline: { kind: 'propose', object: 'Story outline' },
  propose_story_bible: { kind: 'propose', object: 'Story bible' },
  propose_chapter: { kind: 'propose', object: 'New chapter' },
  propose_chapter_plan: { kind: 'propose', object: 'Chapter plan' },
  propose_element: { kind: 'propose', object: 'Story element' },
  propose_character: { kind: 'propose', object: 'Character' },
  write_chapter_draft: { kind: 'write', object: 'Chapter draft' },
  ask_user: { kind: 'ask', object: 'Question' },
}

export const TOOL_VERBS: Record<ToolRowKind, string> = {
  read: 'Read',
  propose: 'Proposed',
  write: 'Wrote',
  ask: 'Asked',
  run: 'Ran',
}

export function toToolRow(item: ToolCallStatusItem): ToolRow {
  const known = TOOL_ROWS[item.name]
  const kind: ToolRowKind = known?.kind ?? (item.name.startsWith('read_') ? 'read' : 'run')
  const failure = item.status === 'error' || item.status === 'cancelled'
    ? parseToolFeedback(item.detail)
    : null
  return {
    id: item.id,
    kind,
    object: known?.object ?? item.name.replace(/_/g, ' '),
    status: item.status,
    detail: item.detail,
    message: failure?.message || undefined,
  }
}
