import type { ToolDefinition } from '@/services/provider/tools'
import type { CharacterRole } from '@/types/character'
import type { ElementKind, ElementStatus } from '@/types/element'
import type { WritingFormat } from '@/types/project'
import type { WritingStyle, WritingStyleSkill } from '@/types/writingStyle'
import { isElementKind, isElementStatus } from '@/services/elements'
import { formatStyleSkill } from '@/services/writingStyle/skill'
import { ASK_USER_TOOL_NAME, getAskUserTool } from './askUserTool'
import { getTodoListTool } from './todolist'
import {
  STUDIO_READ_TOOL_NAMES,
  STUDIO_READ_TOOLS,
  readStudioResource,
  type StudioResourceResult,
} from './studioAgentReadTools'

export { STUDIO_READ_TOOL_NAMES, readStudioResource, type StudioResourceResult }

export interface ChapterTextEdit {
  oldText: string
  newText: string
}

export interface CharacterRelationInput {
  targetName: string
  relation: string
  description: string
}

/**
 * Write tools never mutate the project. They emit a proposal that the UI shows
 * as a reviewable card; only an explicit accept reaches the project store.
 */
export type StudioProposal =
  | { kind: 'replace_outline'; outline: string; summary: string }
  | {
      kind: 'set_bible'
      name?: string
      theme?: string
      genre?: string
      targetReader?: string
      summary?: string
      style?: string
      writingFormat?: WritingFormat
      requiredConstraints?: string[]
      forbiddenConstraints?: string[]
      customRequirements?: string
    }
  | { kind: 'create_chapter'; title: string; objective: string }
  | { kind: 'update_chapter_plan'; chapterIndex: number; title?: string; objective?: string; conflict?: string; keyEvents?: string[]; endingHook?: string }
  | { kind: 'set_chapter_content'; chapterIndex: number; content: string }
  | { kind: 'edit_chapter_content'; chapterIndex: number; content: string; edits: ChapterTextEdit[] }
  | { kind: 'create_element'; name: string; elementKind: ElementKind; summary: string; aliases: string[]; status?: ElementStatus }
  | {
      kind: 'update_element'
      elementId?: string
      name: string
      newName?: string
      elementKind?: ElementKind
      aliases?: string[]
      state?: {
        chapterIndex: number
        summary: string
        status?: ElementStatus
        time?: string
        location?: string
      }
    }
  | { kind: 'delete_element'; elementId?: string; name: string }
  | { kind: 'create_character'; name: string; role: CharacterRole; personality: string[]; appearance: string; backstory: string; motivation: string; goals: string; conflicts: string }
  | {
      kind: 'update_character'
      characterId?: string
      name: string
      newName?: string
      role?: CharacterRole
      personality?: string[]
      appearance?: string
      backstory?: string
      motivation?: string
      goals?: string
      conflicts?: string
      currentState?: string
      relations?: CharacterRelationInput[]
    }
  | { kind: 'delete_character'; characterId?: string; name: string }
  | {
      kind: 'save_writing_style'
      styleId?: string
      name: string
      description?: string
      tags?: string[]
      content: string
      skill?: WritingStyleSkill
      applyToProject: boolean
    }

export interface StudioToolSet {
  tools: ToolDefinition[]
  isWriteTool: (name: string) => boolean
}

const CHARACTER_ROLES: CharacterRole[] = ['protagonist', 'antagonist', 'supporting', 'minor']

const WRITE_TOOLS: ToolDefinition[] = [
  {
    name: 'propose_story_outline',
    description: 'Propose a complete replacement master outline. This is planning only; never write chapter prose here.',
    parameters: {
      type: 'object',
      properties: {
        outline: { type: 'string', description: 'The full master outline.' },
        summary: { type: 'string', description: 'One paragraph summarizing the story.' },
      },
      required: ['outline'],
    },
  },
  {
    name: 'propose_story_bible',
    description: 'Propose changes to story-level fields: title (name), theme, genre, target reader, summary, style, writing format, constraints, and custom requirements.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Project / novel title.' },
        theme: { type: 'string' },
        genre: { type: 'string' },
        targetReader: { type: 'string' },
        summary: { type: 'string' },
        style: { type: 'string', description: 'Prose style instructions.' },
        writingFormat: { type: 'string', enum: ['plaintext', 'markdown'] },
        requiredConstraints: { type: 'array', items: { type: 'string' } },
        forbiddenConstraints: { type: 'array', items: { type: 'string' } },
        customRequirements: { type: 'string' },
      },
      required: [],
    },
  },
  {
    name: 'propose_chapter',
    description: 'Propose adding a new chapter with a title and objective. Does not write prose.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Chapter title.' },
        objective: { type: 'string', description: 'What this chapter must accomplish.' },
      },
      required: ['title'],
    },
  },
  {
    name: 'propose_chapter_plan',
    description: 'Propose the structured plan for one chapter. Does not write prose.',
    parameters: {
      type: 'object',
      properties: {
        chapterIndex: { type: 'number', description: '1-based chapter number.' },
        title: { type: 'string' },
        objective: { type: 'string' },
        conflict: { type: 'string' },
        keyEvents: { type: 'array', items: { type: 'string' } },
        endingHook: { type: 'string' },
      },
      required: ['chapterIndex'],
    },
  },
  {
    name: 'propose_element',
    description: 'Propose tracking a new story element (character, event, thread, location, or object).',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        kind: { type: 'string', enum: ['character', 'event', 'thread', 'location', 'object'] },
        summary: { type: 'string', description: 'What is true about this element now.' },
        aliases: { type: 'array', items: { type: 'string' } },
        status: { type: 'string', enum: ['introduced', 'active', 'changed', 'resolved', 'planted', 'advanced', 'paid', 'unknown'] },
      },
      required: ['name', 'kind', 'summary'],
    },
  },
  {
    name: 'update_element',
    description: 'Update an existing story element (rename, change kind or aliases) or append a state entry at a chapter.',
    parameters: {
      type: 'object',
      properties: {
        elementId: { type: 'string', description: 'Optional element id from read_elements.' },
        name: { type: 'string', description: 'Current element name.' },
        newName: { type: 'string', description: 'New element name when renaming.' },
        kind: { type: 'string', enum: ['character', 'event', 'thread', 'location', 'object'] },
        aliases: { type: 'array', items: { type: 'string' } },
        chapterNumber: { type: 'number', description: '1-based chapter number for the state update, or 0 for baseline before chapter 1.' },
        stateSummary: { type: 'string', description: 'New state summary to record for this element.' },
        status: { type: 'string', enum: ['introduced', 'active', 'changed', 'resolved', 'planted', 'advanced', 'paid', 'unknown'] },
        time: { type: 'string' },
        location: { type: 'string' },
      },
      required: ['name'],
    },
  },
  {
    name: 'delete_element',
    description: 'Delete an existing story element by id or name.',
    parameters: {
      type: 'object',
      properties: {
        elementId: { type: 'string', description: 'Optional element id from read_elements.' },
        name: { type: 'string', description: 'Element name to delete.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'propose_character',
    description: 'Propose a new character profile.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        role: { type: 'string', enum: ['protagonist', 'antagonist', 'supporting', 'minor'] },
        personality: { type: 'array', items: { type: 'string' } },
        appearance: { type: 'string' },
        backstory: { type: 'string' },
        motivation: { type: 'string' },
        goals: { type: 'string' },
        conflicts: { type: 'string' },
      },
      required: ['name'],
    },
  },
  {
    name: 'update_character',
    description: 'Update an existing character profile, rename a character, or update their relations.',
    parameters: {
      type: 'object',
      properties: {
        characterId: { type: 'string', description: 'Optional character id from read_characters.' },
        name: { type: 'string', description: 'Current character name.' },
        newName: { type: 'string', description: 'New character name when renaming.' },
        role: { type: 'string', enum: ['protagonist', 'antagonist', 'supporting', 'minor'] },
        personality: { type: 'array', items: { type: 'string' } },
        appearance: { type: 'string' },
        backstory: { type: 'string' },
        motivation: { type: 'string' },
        goals: { type: 'string' },
        conflicts: { type: 'string' },
        currentState: { type: 'string' },
        relations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              targetName: { type: 'string' },
              relation: { type: 'string' },
              description: { type: 'string' },
            },
            required: ['targetName', 'relation'],
          },
        },
      },
      required: ['name'],
    },
  },
  {
    name: 'delete_character',
    description: 'Delete an existing character profile by id or name.',
    parameters: {
      type: 'object',
      properties: {
        characterId: { type: 'string', description: 'Optional character id from read_characters.' },
        name: { type: 'string', description: 'Character name to delete.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'write_chapter_draft',
    description:
      'Generate the full prose for an empty or rewritten chapter using the story context, then propose it for review. '
      + 'Write at most one chapter per call. Never output chapter prose as assistant text.',
    parameters: {
      type: 'object',
      properties: {
        chapterIndex: { type: 'number', description: '1-based chapter number.' },
        instruction: { type: 'string', description: 'Optional guidance for this chapter.' },
        targetWords: { type: 'number', description: 'Optional minimum chapter length in words/characters. Defaults to the workspace setting.' },
      },
      required: ['chapterIndex'],
    },
  },
  {
    name: 'edit_chapter_content',
    description:
      'Make targeted text replacements inside an existing chapter without rewriting the whole chapter. '
      + 'Call read_chapter_content first and provide exact unique oldText snippets.',
    parameters: {
      type: 'object',
      properties: {
        chapterIndex: { type: 'number', description: '1-based chapter number.' },
        edits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              oldText: { type: 'string', description: 'Exact existing snippet in the chapter to replace.' },
              newText: { type: 'string', description: 'Replacement text (may be empty to delete).' },
            },
            required: ['oldText', 'newText'],
          },
        },
      },
      required: ['chapterIndex', 'edits'],
    },
  },
  {
    name: 'propose_writing_style',
    description:
      'Create or update a writing style guide (for example extracted from user-pasted reference text) in the style library, '
      + 'or apply an existing styleId ("default" to clear) to the current story.',
    parameters: {
      type: 'object',
      properties: {
        styleId: { type: 'string', description: 'Optional existing style id to update or apply ("default" resets to default).' },
        name: { type: 'string', description: 'Style name (required when creating a new style).' },
        description: { type: 'string', description: 'Concise 1-sentence summary of the style.' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Short style tags.' },
        whenToUse: { type: 'string', description: 'When to pick this voice.' },
        signature: { type: 'string', description: '1-2 sentence synthesis of voice rhythm, POV, and diction.' },
        rules: { type: 'array', items: { type: 'string' }, description: 'Actionable positive writing rules.' },
        antiPatterns: { type: 'array', items: { type: 'string' }, description: 'Habits or clichés to avoid.' },
        exemplars: { type: 'array', items: { type: 'string' }, description: '1-3 short exemplar passages (50-150 chars each) capturing the voice.' },
        content: { type: 'string', description: 'Detailed markdown style guide covering tone, voice, syntax, diction, pacing, dialogue, and POV.' },
        applyToProject: { type: 'boolean', description: 'Whether to apply this style to the current story (defaults to true).' },
      },
      required: [],
    },
  },
]

export const WRITING_STYLE_PARAMETERS = WRITE_TOOLS[WRITE_TOOLS.length - 1].parameters

const AGENT_ACTION_TOOLS: ToolDefinition[] = [
  {
    name: 'proofread_chapter',
    description:
      'Audit an existing chapter for grammar, typo, pacing, logic, character, and continuity issues. '
      + 'Filters results by the workspace minimum severity setting and returns structured issues.',
    parameters: {
      type: 'object',
      properties: {
        chapterIndex: { type: 'number', description: '1-based chapter number.' },
      },
      required: ['chapterIndex'],
    },
  },
  {
    name: 'polish_chapter',
    description:
      'Polish an existing chapter (prose flow, clarity, and saved proofreading issues), then propose the revised text for review. '
      + 'Never output polished chapter prose as assistant text.',
    parameters: {
      type: 'object',
      properties: {
        chapterIndex: { type: 'number', description: '1-based chapter number.' },
        instruction: { type: 'string', description: 'Optional polishing or de-AI guidance for this chapter.' },
      },
      required: ['chapterIndex'],
    },
  },
  {
    name: 'annotate_chapter',
    description:
      'Attach side-notes or commentary to specific excerpts in a chapter. '
      + 'Use this instead of putting notes, explanations, or meta-commentary inside chapter prose.',
    parameters: {
      type: 'object',
      properties: {
        chapterIndex: { type: 'number', description: '1-based chapter number.' },
        annotations: {
          type: 'array',
          description: 'List of excerpt-anchored notes to attach to the chapter.',
          items: {
            type: 'object',
            properties: {
              excerpt: { type: 'string', description: 'Exact short snippet from the chapter prose.' },
              note: { type: 'string', description: 'Concise note, rationale, or suggestion about this snippet.' },
            },
            required: ['excerpt', 'note'],
          },
        },
      },
      required: ['chapterIndex', 'annotations'],
    },
  },
]

const WRITE_TOOL_NAMES = new Set(WRITE_TOOLS.map(tool => tool.name))

export function getStudioTools(): ToolDefinition[] {
  return [
    getAskUserTool(),
    getTodoListTool(),
    ...STUDIO_READ_TOOLS,
    ...WRITE_TOOLS,
    ...AGENT_ACTION_TOOLS,
  ]
}

export function isStudioWriteTool(name: string): boolean {
  return WRITE_TOOL_NAMES.has(name)
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function strList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map(item => item.trim())
    : []
}

function readChapterIndex(args: Record<string, any>): number | null {
  const value = Number(args.chapterIndex)
  return Number.isInteger(value) && value >= 1 ? value : null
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

export type ProposalDraft = StudioProposal | { error: string }

export function readWritingStyleProposalDraft(
  args: Record<string, any>,
  savedStyles: WritingStyle[] = [],
): Extract<StudioProposal, { kind: 'save_writing_style' }> | { error: string } {
  const styleId = str(args.styleId)
  const applyToProject = args.applyToProject !== false

  if (styleId === 'default') {
    return {
      kind: 'save_writing_style',
      styleId: 'default',
      name: 'Default (No Reference)',
      content: '',
      applyToProject,
    }
  }

  const existing = styleId ? savedStyles.find(item => item.id === styleId || item.name === styleId) : undefined
  if (styleId && !existing && !str(args.name)) {
    return { error: `styleId "${styleId}" was not found; provide name and content to create a new style` }
  }

  const name = str(args.name) || existing?.name || ''
  if (!name) return { error: 'name is required when creating a writing style' }

  const whenToUse = str(args.whenToUse) || existing?.skill?.whenToUse || ''
  const signature = str(args.signature) || existing?.skill?.signature || ''
  const rules = Array.isArray(args.rules) ? strList(args.rules) : (existing?.skill?.rules ?? [])
  const antiPatterns = Array.isArray(args.antiPatterns) ? strList(args.antiPatterns) : (existing?.skill?.antiPatterns ?? [])
  const exemplars = Array.isArray(args.exemplars) ? strList(args.exemplars) : (existing?.skill?.exemplars ?? [])
  const skill: WritingStyleSkill | undefined =
    whenToUse || signature || rules.length || antiPatterns.length || exemplars.length
      ? { whenToUse, signature, rules, antiPatterns, exemplars }
      : undefined

  let content = str(args.content) || existing?.content || ''
  if (!content && skill) {
    content = formatStyleSkill(skill, name)
  }
  if (!content) return { error: 'content or structured skill rules are required for a new writing style' }

  const description = typeof args.description === 'string' ? str(args.description) : existing?.description
  const tags = Array.isArray(args.tags) ? strList(args.tags) : existing?.tags

  return {
    kind: 'save_writing_style',
    ...(existing ? { styleId: existing.id } : {}),
    name,
    ...(description !== undefined ? { description } : {}),
    ...(tags !== undefined ? { tags } : {}),
    content,
    ...(skill ? { skill } : {}),
    applyToProject,
  }
}

/** Turns a write tool call into a proposal, or an error when arguments are invalid. */
export function readProposalDraft(
  name: string,
  args: Record<string, any>,
  context: { savedStyles?: WritingStyle[] } = {},
): ProposalDraft {
  switch (name) {
    case 'propose_story_outline': {
      const outline = str(args.outline)
      if (!outline) return { error: 'outline is required' }
      return { kind: 'replace_outline', outline, summary: str(args.summary) }
    }
    case 'propose_story_bible': {
      const proposal: StudioProposal = { kind: 'set_bible' }
      let changed = false
      for (const field of ['name', 'theme', 'genre', 'targetReader', 'summary', 'style', 'customRequirements'] as const) {
        if (typeof args[field] === 'string') {
          const value = str(args[field])
          if (value || field === 'style' || field === 'customRequirements') {
            (proposal as Record<string, any>)[field] = value
            changed = true
          }
        }
      }
      if (args.writingFormat === 'plaintext' || args.writingFormat === 'markdown') {
        proposal.writingFormat = args.writingFormat
        changed = true
      } else if (args.writingFormat !== undefined) {
        return { error: 'writingFormat must be plaintext or markdown' }
      }
      if (Array.isArray(args.requiredConstraints)) {
        proposal.requiredConstraints = strList(args.requiredConstraints)
        changed = true
      }
      if (Array.isArray(args.forbiddenConstraints)) {
        proposal.forbiddenConstraints = strList(args.forbiddenConstraints)
        changed = true
      }
      return changed ? proposal : { error: 'provide at least one field to change' }
    }
    case 'propose_chapter': {
      const title = str(args.title)
      if (!title) return { error: 'title is required' }
      return { kind: 'create_chapter', title, objective: str(args.objective) }
    }
    case 'propose_chapter_plan': {
      const chapterIndex = readChapterIndex(args)
      if (chapterIndex === null) return { error: 'chapterIndex must be a positive integer' }
      const proposal: StudioProposal = { kind: 'update_chapter_plan', chapterIndex }
      for (const field of ['title', 'objective', 'conflict', 'endingHook'] as const) {
        const value = str(args[field])
        if (value) (proposal as Record<string, any>)[field] = value
      }
      const keyEvents = strList(args.keyEvents)
      if (keyEvents.length) proposal.keyEvents = keyEvents
      return proposal
    }
    case 'propose_element': {
      const nameValue = str(args.name)
      const summary = str(args.summary)
      if (!nameValue) return { error: 'name is required' }
      if (!summary) return { error: 'summary is required' }
      if (!isElementKind(args.kind)) return { error: 'kind must be a valid element kind' }
      const proposal: StudioProposal = {
        kind: 'create_element',
        name: nameValue,
        elementKind: args.kind,
        summary,
        aliases: strList(args.aliases),
      }
      if (isElementStatus(args.status)) proposal.status = args.status
      return proposal
    }
    case 'update_element': {
      const nameValue = str(args.name)
      const elementId = str(args.elementId)
      if (!nameValue && !elementId) return { error: 'name or elementId is required' }
      const proposal: StudioProposal = {
        kind: 'update_element',
        ...(elementId ? { elementId } : {}),
        name: nameValue || elementId,
      }
      let changed = false
      const newName = str(args.newName)
      if (newName) { proposal.newName = newName; changed = true }
      if (args.kind !== undefined) {
        if (!isElementKind(args.kind)) return { error: 'kind must be a valid element kind' }
        proposal.elementKind = args.kind
        changed = true
      }
      if (Array.isArray(args.aliases)) {
        proposal.aliases = strList(args.aliases)
        changed = true
      }
      const stateSummary = str(args.stateSummary)
      if (stateSummary) {
        const rawChapter = args.chapterNumber === undefined ? 0 : Number(args.chapterNumber)
        if (!Number.isInteger(rawChapter) || rawChapter < 0) {
          return { error: 'chapterNumber must be 0 (baseline) or a positive integer' }
        }
        proposal.state = {
          chapterIndex: rawChapter === 0 ? -1 : rawChapter - 1,
          summary: stateSummary,
          ...(isElementStatus(args.status) ? { status: args.status } : {}),
          ...(str(args.time) ? { time: str(args.time) } : {}),
          ...(str(args.location) ? { location: str(args.location) } : {}),
        }
        changed = true
      }
      return changed ? proposal : { error: 'provide at least one field or stateSummary to update' }
    }
    case 'delete_element': {
      const nameValue = str(args.name)
      const elementId = str(args.elementId)
      if (!nameValue && !elementId) return { error: 'name or elementId is required' }
      return {
        kind: 'delete_element',
        ...(elementId ? { elementId } : {}),
        name: nameValue || elementId,
      }
    }
    case 'propose_character': {
      const nameValue = str(args.name)
      if (!nameValue) return { error: 'name is required' }
      const role: CharacterRole = CHARACTER_ROLES.includes(args.role) ? args.role : 'supporting'
      return {
        kind: 'create_character',
        name: nameValue,
        role,
        personality: strList(args.personality),
        appearance: str(args.appearance),
        backstory: str(args.backstory),
        motivation: str(args.motivation),
        goals: str(args.goals),
        conflicts: str(args.conflicts),
      }
    }
    case 'update_character': {
      const nameValue = str(args.name)
      const characterId = str(args.characterId)
      if (!nameValue && !characterId) return { error: 'name or characterId is required' }
      const proposal: StudioProposal = {
        kind: 'update_character',
        ...(characterId ? { characterId } : {}),
        name: nameValue || characterId,
      }
      let changed = false
      const newName = str(args.newName)
      if (newName) { proposal.newName = newName; changed = true }
      if (args.role !== undefined) {
        if (!CHARACTER_ROLES.includes(args.role)) return { error: 'role must be protagonist, antagonist, supporting, or minor' }
        proposal.role = args.role
        changed = true
      }
      if (Array.isArray(args.personality)) {
        proposal.personality = strList(args.personality)
        changed = true
      }
      for (const field of ['appearance', 'backstory', 'motivation', 'goals', 'conflicts', 'currentState'] as const) {
        if (typeof args[field] === 'string') {
          (proposal as Record<string, any>)[field] = str(args[field])
          changed = true
        }
      }
      if (Array.isArray(args.relations)) {
        const relations: CharacterRelationInput[] = []
        for (const item of args.relations) {
          if (!item || typeof item !== 'object') continue
          const targetName = str(item.targetName)
          const relation = str(item.relation)
          if (!targetName || !relation) return { error: 'each relation requires targetName and relation' }
          relations.push({ targetName, relation, description: str(item.description) })
        }
        proposal.relations = relations
        changed = true
      }
      return changed ? proposal : { error: 'provide at least one character field to update' }
    }
    case 'delete_character': {
      const nameValue = str(args.name)
      const characterId = str(args.characterId)
      if (!nameValue && !characterId) return { error: 'name or characterId is required' }
      return {
        kind: 'delete_character',
        ...(characterId ? { characterId } : {}),
        name: nameValue || elementFallback(characterId),
      }
    }
    case 'propose_writing_style':
      return readWritingStyleProposalDraft(args, context.savedStyles)
    default:
      return { error: `Unsupported write tool: ${name}` }
  }
}

function elementFallback(id: string): string {
  return id
}
