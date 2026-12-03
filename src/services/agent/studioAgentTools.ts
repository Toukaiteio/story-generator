import type { ToolDefinition } from '@/services/provider/tools'
import type { CharacterRole } from '@/types/character'
import type { ElementKind, ElementStatus } from '@/types/element'
import type { StoryProject } from '@/types/project'
import { isElementKind, isElementStatus } from '@/services/elements'
import { ASK_USER_TOOL_NAME, getAskUserTool } from './askUserTool'

/**
 * Write tools never mutate the project. They emit a proposal that the UI shows
 * as a reviewable card; only an explicit accept reaches the project store.
 */
export type StudioProposal =
  | { kind: 'replace_outline'; outline: string; summary: string }
  | { kind: 'set_bible'; theme?: string; genre?: string; targetReader?: string; summary?: string }
  | { kind: 'create_chapter'; title: string; objective: string }
  | { kind: 'update_chapter_plan'; chapterIndex: number; title?: string; objective?: string; conflict?: string; keyEvents?: string[]; endingHook?: string }
  | { kind: 'set_chapter_content'; chapterIndex: number; content: string }
  | { kind: 'create_element'; name: string; elementKind: ElementKind; summary: string; aliases: string[]; status?: ElementStatus }
  | { kind: 'create_character'; name: string; role: CharacterRole; personality: string[]; appearance: string; backstory: string; motivation: string; goals: string; conflicts: string }

export interface StudioToolSet {
  tools: ToolDefinition[]
  isWriteTool: (name: string) => boolean
}

const READ_TOOLS: ToolDefinition[] = [
  {
    name: 'read_story_bible',
    description: 'Read the story bible: title, theme, genre, target reader, master outline, and summary.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'read_chapters',
    description: 'List every chapter with its number, title, status, and whether it has prose.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'read_chapter_content',
    description: 'Read the full prose of one chapter by its 1-based number.',
    parameters: {
      type: 'object',
      properties: { chapterIndex: { type: 'number', description: '1-based chapter number.' } },
      required: ['chapterIndex'],
    },
  },
  {
    name: 'read_characters',
    description: 'Read all character profiles.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'read_elements',
    description: 'Read all tracked story elements and their latest states.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
]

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
    description: 'Propose changes to story-level fields such as theme, genre, target reader, and summary.',
    parameters: {
      type: 'object',
      properties: {
        theme: { type: 'string' },
        genre: { type: 'string' },
        targetReader: { type: 'string' },
        summary: { type: 'string' },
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
    name: 'write_chapter_draft',
    description:
      'Generate the prose for one chapter using the story context, then propose it for review. '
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
]

const WRITE_TOOL_NAMES = new Set(WRITE_TOOLS.map(tool => tool.name))

export function getStudioTools(): ToolDefinition[] {
  return [
    getAskUserTool(),
    ...READ_TOOLS,
    ...WRITE_TOOLS,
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
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : []
}

function readChapterIndex(args: Record<string, any>): number | null {
  const value = Number(args.chapterIndex)
  return Number.isInteger(value) && value >= 1 ? value : null
}

export type ProposalDraft = StudioProposal | { error: string }

/** Turns a write tool call into a proposal, or an error when arguments are invalid. */
export function readProposalDraft(name: string, args: Record<string, any>): ProposalDraft {
  switch (name) {
    case 'propose_story_outline': {
      const outline = str(args.outline)
      if (!outline) return { error: 'outline is required' }
      return { kind: 'replace_outline', outline, summary: str(args.summary) }
    }
    case 'propose_story_bible': {
      const fields = ['theme', 'genre', 'targetReader', 'summary'] as const
      const proposal: StudioProposal = { kind: 'set_bible' }
      let changed = false
      for (const field of fields) {
        const value = str(args[field])
        if (value) { (proposal as Record<string, any>)[field] = value; changed = true }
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
      if (keyEvents.length) (proposal as Record<string, any>).keyEvents = keyEvents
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
    case 'propose_character': {
      const nameValue = str(args.name)
      if (!nameValue) return { error: 'name is required' }
      const roles: CharacterRole[] = ['protagonist', 'antagonist', 'supporting', 'minor']
      const role: CharacterRole = roles.includes(args.role) ? args.role : 'supporting'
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
    default:
      return { error: `Unsupported write tool: ${name}` }
  }
}

export type StudioResourceResult =
  | { ok: true; content: string }
  | { ok: false; code: string; message: string; hint: string }

function resourceText(content: string): StudioResourceResult {
  return { ok: true, content }
}

function resourceError(code: string, message: string, hint: string): StudioResourceResult {
  return { ok: false, code, message, hint }
}

/** Builds the result returned by a read tool. */
export function readStudioResource(name: string, args: Record<string, any>, project: StoryProject): StudioResourceResult {
  switch (name) {
    case 'read_story_bible':
      return resourceText([
        `Title: ${project.name}`,
        `Theme: ${project.theme || '(unset)'}`,
        `Genre: ${project.genre || '(unset)'}`,
        `Target reader: ${project.targetReader || '(unset)'}`,
        `Language: ${project.language}`,
        `Master outline:\n${project.outline || '(empty)'}`,
        `Summary:\n${project.summary || '(empty)'}`,
      ].join('\n\n'))
    case 'read_chapters': {
      if (!project.chapters.length) return resourceText('No chapters yet.')
      return resourceText(project.chapters.slice().sort((a, b) => a.index - b.index).map(chapter =>
        `${chapter.index + 1}. ${chapter.title} [${chapter.status}] ${chapter.content.trim() ? '(has prose)' : '(no prose)'}`,
      ).join('\n'))
    }
    case 'read_chapter_content': {
      const index = readChapterIndex(args)
      if (index === null) {
        return resourceError(
          'invalid_arguments',
          `read_chapter_content received chapterIndex=${JSON.stringify(args.chapterIndex)}, which is not a positive integer.`,
          'Pass a 1-based chapter number such as 1.',
        )
      }
      const chapter = project.chapters.find(item => item.index === index - 1)
      if (!chapter) {
        return resourceError(
          'chapter_not_found',
          `Chapter ${index} does not exist. The story has ${project.chapters.length} chapters, so valid chapter numbers are 1-${project.chapters.length}.`,
          'Call read_chapters first and use an existing 1-based chapter number.',
        )
      }
      return resourceText(chapter.content.trim() || '(this chapter has no prose yet)')
    }
    case 'read_characters': {
      if (!project.characters.length) return resourceText('No characters yet.')
      return resourceText(project.characters.map(character => [
        `${character.name} (${character.role})`,
        character.personality.length ? `Personality: ${character.personality.join(', ')}` : '',
        character.motivation ? `Motivation: ${character.motivation}` : '',
        character.goals ? `Goals: ${character.goals}` : '',
      ].filter(Boolean).join('\n')).join('\n\n'))
    }
    case 'read_elements': {
      const elements = project.elements ?? []
      if (!elements.length) return resourceText('No elements yet.')
      return resourceText(elements.map(element => {
        const latest = element.states.length ? element.states[element.states.length - 1] : null
        return `${element.name} [${element.kind}]${latest ? ` — ${latest.summary}` : ''}`
      }).join('\n'))
    }
    default:
      return resourceError(
        'unsupported_tool',
        `Read tool "${name}" is not available in this workspace.`,
        'Use only the read tools listed in the tool definitions.',
      )
  }
}
