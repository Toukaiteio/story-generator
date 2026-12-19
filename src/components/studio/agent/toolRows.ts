import type { ToolCallStatusItem } from '@/components/ui/ToolCallStatus.vue'
import type { AgentProposalEntry, AgentWorkBlock } from '@/composables/useStudioAgent'
import type { AgentTodoItem } from '@/app'
import { parseToolFeedback } from '@/app'
import { formatChapterLabel } from '@/i18n'

type StudioProposalKind = AgentProposalEntry['proposal']['kind']

export type ToolRowKind = 'read' | 'propose' | 'write' | 'ask' | 'run' | 'plan'

export interface ToolRow {
  id: string
  kind: ToolRowKind
  object: string
  status: ToolCallStatusItem['status']
  detail?: string
  /** Human-readable failure reason extracted from the tool result JSON. */
  message?: string
  startedAt?: number
  endedAt?: number
}

export type TimelineRow =
  | { id: string; type: 'thinking'; block: AgentWorkBlock }
  | { id: string; type: 'content'; block: AgentWorkBlock }
  | { id: string; type: 'tool'; tool: ToolRow }
  | { id: string; type: 'proposal'; tool: ToolRow; proposal?: AgentProposalEntry }

export type TimelineSegment =
  | { id: string; type: 'work'; rows: TimelineRow[]; startedAt?: number; endedAt?: number }
  | { id: string; type: 'content'; text: string }

const TOOL_ROWS: Record<string, { kind: ToolRowKind; object: string }> = {
  read_story_bible: { kind: 'read', object: 'Story bible' },
  read_chapters: { kind: 'read', object: 'Chapters' },
  read_chapter_plan: { kind: 'read', object: 'Chapter plan' },
  read_chapter_content: { kind: 'read', object: 'Chapter text' },
  read_chapter_source: { kind: 'read', object: 'Chapter source' },
  read_characters: { kind: 'read', object: 'Characters' },
  read_elements: { kind: 'read', object: 'Elements' },
  read_writing_styles: { kind: 'read', object: 'Writing styles' },
  propose_story_outline: { kind: 'propose', object: 'Story outline' },
  propose_story_bible: { kind: 'propose', object: 'Story bible' },
  propose_chapter: { kind: 'propose', object: 'New chapter' },
  delete_chapter: { kind: 'propose', object: 'Delete chapter' },
  propose_chapter_plan: { kind: 'propose', object: 'Chapter plan' },
  propose_chapter_source: { kind: 'propose', object: 'Chapter source' },
  propose_element: { kind: 'propose', object: 'Story element' },
  update_element: { kind: 'propose', object: 'Update story element' },
  delete_element: { kind: 'propose', object: 'Delete story element' },
  propose_character: { kind: 'propose', object: 'Character' },
  update_character: { kind: 'propose', object: 'Update character' },
  delete_character: { kind: 'propose', object: 'Delete character' },
  write_chapter_draft: { kind: 'write', object: 'Chapter draft' },
  compile_chapter: { kind: 'write', object: 'Compile chapter' },
  edit_chapter_content: { kind: 'write', object: 'Edit chapter prose' },
  polish_chapter: { kind: 'write', object: 'Polish chapter' },
  annotate_chapter: { kind: 'run', object: 'Annotate chapter' },
  propose_writing_style: { kind: 'propose', object: 'Writing style' },
  create_writing_style: { kind: 'run', object: 'Writing style' },
  create_story: { kind: 'run', object: 'New story' },
  ask_user: { kind: 'ask', object: 'Question' },
  update_todolist: { kind: 'plan', object: 'Todo list' },
}

const PROPOSAL_TOOL_NAMES: Record<StudioProposalKind, string> = {
  replace_outline: 'propose_story_outline',
  set_bible: 'propose_story_bible',
  create_chapter: 'propose_chapter',
  delete_chapter: 'delete_chapter',
  update_chapter_plan: 'propose_chapter_plan',
  set_chapter_content: 'write_chapter_draft',
  set_chapter_source: 'propose_chapter_source',
  edit_chapter_content: 'edit_chapter_content',
  create_element: 'propose_element',
  update_element: 'update_element',
  delete_element: 'delete_element',
  create_character: 'propose_character',
  update_character: 'update_character',
  delete_character: 'delete_character',
  save_writing_style: 'propose_writing_style',
}

export const TOOL_VERBS: Record<ToolRowKind, string> = {
  read: 'Read',
  propose: 'Proposed',
  write: 'Wrote',
  ask: 'Asked',
  run: 'Ran',
  plan: 'Planned',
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

export function isProposalTool(tool: ToolRow): boolean {
  return tool.kind === 'propose' || tool.kind === 'write'
}

export function proposalTargetObject(entry: AgentProposalEntry): string {
  const toolName = entry.proposal?.kind ? PROPOSAL_TOOL_NAMES[entry.proposal.kind] : ''
  return TOOL_ROWS[toolName]?.object ?? entry.label
}

export function proposalSummary(entry: AgentProposalEntry): string {
  const p = entry.proposal
  if (!p) return entry.detail.replace(/\s+/g, ' ').trim()
  switch (p.kind) {
    case 'create_character':
      return `${p.name} (${p.role})`
    case 'update_character':
      return p.newName ? `${p.name} → ${p.newName}` : p.name
    case 'delete_character':
      return p.name
    case 'create_element':
      return `${p.name} (${p.elementKind})`
    case 'update_element':
      return p.newName ? `${p.name} → ${p.newName}` : (p.state ? `${p.name} · ${p.state.summary}` : p.name)
    case 'delete_element':
      return p.name
    case 'create_chapter':
      return p.title
    case 'delete_chapter':
      return formatChapterLabel(p.chapterIndex - 1)
    case 'update_chapter_plan': {
      const chapter = formatChapterLabel(p.chapterIndex - 1)
      return p.title ? `${chapter} · ${p.title}` : chapter
    }
    case 'set_chapter_content':
      return formatChapterLabel(p.chapterIndex - 1)
    case 'set_chapter_source':
      return formatChapterLabel(p.chapterIndex - 1)
    case 'edit_chapter_content':
      return `${formatChapterLabel(p.chapterIndex - 1)} (${p.edits.length})`
    case 'set_bible':
      return [p.name, p.theme, p.genre, p.targetReader, p.summary]
        .filter(Boolean)
        .join(' · ')
        .replace(/\s+/g, ' ')
        .trim()
    case 'replace_outline':
      return (p.summary || p.outline).replace(/\s+/g, ' ').trim()
    case 'save_writing_style':
      return p.name
    default:
      return entry.detail.replace(/\s+/g, ' ').trim()
  }
}

type RawEntry =
  | { id: string; type: 'thinking'; block: AgentWorkBlock }
  | { id: string; type: 'content'; block: AgentWorkBlock }
  | { id: string; type: 'tool'; rawName: string; tool: ToolRow }

export function resolveWorkTimeline(
  blocks?: AgentWorkBlock[],
  items?: ToolCallStatusItem[],
  proposals: AgentProposalEntry[] = [],
  options: { live?: boolean } = {},
): { rows: TimelineRow[]; unmatchedProposals: AgentProposalEntry[] } {
  const raw: RawEntry[] = blocks?.length
    ? blocks.flatMap<RawEntry>(block => {
      if (block.type === 'thinking') {
        if (options.live && !block.endedAt) return []
        return [{ id: block.id, type: 'thinking', block }]
      }
      if (block.type === 'content') {
        if (!block.text?.trim()) return []
        return [{ id: block.id, type: 'content', block }]
      }
      const tool = toToolRow({
        id: block.toolId ?? block.id,
        name: block.name ?? '',
        status: block.status ?? 'success',
        detail: block.detail,
      })
      if (typeof block.startedAt === 'number') tool.startedAt = block.startedAt
      if (typeof block.endedAt === 'number') tool.endedAt = block.endedAt
      return [{
        id: block.id,
        type: 'tool',
        rawName: block.name ?? '',
        tool,
      }]
    })
    : (items ?? []).map(item => ({
      id: item.id,
      type: 'tool' as const,
      rawName: item.name,
      tool: toToolRow(item),
    }))

  const matchedProposalIds = new Set<string>()
  const proposalByIndex = new Map<number, AgentProposalEntry>()

  for (const proposal of proposals) {
    if (!proposal.toolId) continue
    const index = raw.findIndex((entry, idx) =>
      entry.type === 'tool' && entry.tool.id === proposal.toolId && !proposalByIndex.has(idx),
    )
    if (index !== -1) {
      proposalByIndex.set(index, proposal)
      matchedProposalIds.add(proposal.id)
    }
  }

  for (const proposal of proposals) {
    if (matchedProposalIds.has(proposal.id)) continue
    const expectedName = proposal.proposal?.kind ? PROPOSAL_TOOL_NAMES[proposal.proposal.kind] : ''
    const matchesTool = (entry: RawEntry, allowError: boolean) => {
      if (entry.type !== 'tool') return false
      if (!allowError && (entry.tool.status === 'error' || entry.tool.status === 'cancelled')) return false
      return expectedName ? entry.rawName === expectedName : isProposalTool(entry.tool)
    }
    let index = raw.findIndex((entry, idx) => !proposalByIndex.has(idx) && matchesTool(entry, false))
    if (index === -1 && (proposal.status === 'failed' || proposal.status === 'pending')) {
      index = raw.findIndex((entry, idx) => !proposalByIndex.has(idx) && matchesTool(entry, true))
    }
    if (index !== -1) {
      proposalByIndex.set(index, proposal)
      matchedProposalIds.add(proposal.id)
    }
  }

  const rows: TimelineRow[] = raw.map((entry, idx) => {
    if (entry.type === 'thinking' || entry.type === 'content') return entry
    const proposal = proposalByIndex.get(idx)
    if (proposal || isProposalTool(entry.tool)) {
      return { id: entry.id, type: 'proposal', tool: entry.tool, ...(proposal ? { proposal } : {}) }
    }
    return { id: entry.id, type: 'tool', tool: entry.tool }
  })

  return {
    rows,
    unmatchedProposals: proposals.filter(proposal => !matchedProposalIds.has(proposal.id)),
  }
}

export function segmentTimeline(rows: TimelineRow[]): TimelineSegment[] {
  const segments: TimelineSegment[] = []
  let workRows: TimelineRow[] = []
  let workStarts: number[] = []
  let workEnds: number[] = []

  const flushWork = () => {
    if (!workRows.length) return
    const anchor = workRows.find(row => row.type !== 'thinking') ?? workRows[0]
    segments.push({
      id: `work-${anchor.id}`,
      type: 'work',
      rows: workRows,
      ...(workStarts.length ? { startedAt: Math.min(...workStarts) } : {}),
      ...(workEnds.length ? { endedAt: Math.max(...workEnds) } : {}),
    })
    workRows = []
    workStarts = []
    workEnds = []
  }

  for (const row of rows) {
    if (row.type === 'content') {
      const text = row.block.text ?? ''
      if (!text.trim()) continue
      flushWork()
      segments.push({ id: row.id, type: 'content', text })
      continue
    }
    workRows.push(row)
    const start = row.type === 'thinking' ? row.block.startedAt : row.tool.startedAt
    const end = row.type === 'thinking' ? row.block.endedAt : row.tool.endedAt
    if (typeof start === 'number') workStarts.push(start)
    if (typeof end === 'number') workEnds.push(end)
  }
  flushWork()
  return segments
}

export function isTodoListComplete(items?: AgentTodoItem[]): boolean {
  return Boolean(items?.length && items.every(item => item.status === 'done'))
}

/** Returns the latest assistant message whose todo list is still unfinished, to dock above the composer. */
export function findDockedTodoMessage<T extends { role: 'user' | 'assistant'; todoItems?: AgentTodoItem[] }>(
  messages: T[],
): T | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]
    if (message.role === 'assistant' && message.todoItems?.length) {
      return isTodoListComplete(message.todoItems) ? null : message
    }
  }
  return null
}
