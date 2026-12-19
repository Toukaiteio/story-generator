import type { CharacterRole } from '@/types/character'
import type { ElementKind, ElementStatus } from '@/types/element'
import type { WritingFormat } from '@/types/project'
import type { WritingStyle, WritingStyleSkill } from '@/types/writingStyle'
import { isElementKind, isElementStatus } from '@/services/elements'
import { formatStyleSkill } from '@/services/writingStyle/skill'
import { auditChapterSource, parseChapterSource, renderChapterSource } from '@/services/chapterSource'
import { STYLE_REFERENCE_MAX_CHARS } from '@/services/writingStyle/storage'
import type { ChapterTextEdit } from './chapterEdits'

export { STUDIO_READ_TOOL_NAMES, readStudioResource, type StudioResourceResult } from './studioAgentReadTools'
export { applyChapterEdits, readChapterEdits, type ChapterEditResult, type ChapterTextEdit } from './chapterEdits'
export { getStudioTools, isStudioWriteTool, WRITING_STYLE_PARAMETERS } from './studioWriteTools'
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
  | { kind: 'delete_chapter'; chapterIndex: number }
  | { kind: 'update_chapter_plan'; chapterIndex: number; title?: string; objective?: string; conflict?: string; keyEvents?: string[]; endingHook?: string }
  | { kind: 'set_chapter_content'; chapterIndex: number; content: string; source?: string }
  | { kind: 'set_chapter_source'; chapterIndex: number; source: string }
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
      /** Reference prose for the style; '' clears it, undefined leaves it unchanged. */
      reference?: string
      applyToProject: boolean
    }
const CHARACTER_ROLES: CharacterRole[] = ['protagonist', 'antagonist', 'supporting', 'minor']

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
  const reference = typeof args.reference === 'string'
    ? args.reference.trim().slice(0, STYLE_REFERENCE_MAX_CHARS)
    : existing?.reference
  if (!content && !reference) return { error: 'content, structured skill rules, or reference prose is required for a new writing style' }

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
    ...(reference !== undefined ? { reference } : {}),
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
    case 'delete_chapter': {
      const chapterIndex = readChapterIndex(args)
      if (chapterIndex === null) return { error: 'chapterIndex must be a positive integer' }
      return { kind: 'delete_chapter', chapterIndex }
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
    case 'propose_chapter_source': {
      const chapterIndex = readChapterIndex(args)
      if (chapterIndex === null) return { error: 'chapterIndex must be a positive integer' }
      const audit = auditChapterSource(str(args.source))
      if (!audit.beats) {
        return { error: `source is not chapter source: ${audit.issues.join(' ') || 'it contains no beats'}` }
      }
      return { kind: 'set_chapter_source', chapterIndex, source: renderChapterSource(parseChapterSource(str(args.source))) }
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
