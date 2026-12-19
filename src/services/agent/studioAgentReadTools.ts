import type { ToolDefinition } from '@/services/provider/tools'
import type { StoryProject } from '@/types/project'
import type { WritingStyle } from '@/types/writingStyle'
import { isOpenEndedLength, plannedChapterCount } from '@/services/storyLength'
import { formatStyleSkill } from '@/services/writingStyle/skill'
import { countWords } from '@/services/agent/validation'

export const STUDIO_READ_TOOLS: ToolDefinition[] = [
  {
    name: 'read_story_bible',
    description: 'Read the story bible: title, theme, genre, target reader, style, format, constraints, master outline, and summary.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'read_chapters',
    description: 'List every chapter with its number, title, status, prose presence, and objective.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'read_chapter_plan',
    description: 'Read the full structured plan (objective, conflict, key events, character actions, info reveals, ending hook) and summary for one chapter.',
    parameters: {
      type: 'object',
      properties: { chapterIndex: { type: 'number', description: '1-based chapter number.' } },
      required: ['chapterIndex'],
    },
  },
  {
    name: 'read_chapter_source',
    description: 'Read the chapter source (scenes and beats) a chapter is compiled from, by its 1-based number. Change it through propose_chapter_source.',
    parameters: {
      type: 'object',
      properties: { chapterIndex: { type: 'number', description: '1-based chapter number.' } },
      required: ['chapterIndex'],
    },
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
    description: 'Read all character profiles including appearance, backstory, motivation, goals, conflicts, current state, and relations.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'read_elements',
    description: 'Read all tracked story elements, aliases, and their state history across chapters.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'read_writing_styles',
    description: 'Read saved writing styles in the library and the project’s active style binding. Pass styleId to inspect the full guide and exemplars of one style.',
    parameters: {
      type: 'object',
      properties: {
        styleId: { type: 'string', description: 'Optional style id to inspect in full.' },
      },
      required: [],
    },
  },
]

export const STUDIO_READ_TOOL_NAMES = new Set(STUDIO_READ_TOOLS.map(tool => tool.name))

export type StudioResourceResult =
  | { ok: true; content: string }
  | { ok: false; code: string; message: string; hint: string }

function resourceText(content: string): { ok: true; content: string } {
  return { ok: true, content }
}

function resourceError(code: string, message: string, hint: string): { ok: false; code: string; message: string; hint: string } {
  return { ok: false, code, message, hint }
}

function readChapterIndex(args: Record<string, any>): number | null {
  const value = Number(args.chapterIndex)
  return Number.isInteger(value) && value >= 1 ? value : null
}

function requireChapter(args: Record<string, any>, project: StoryProject, toolName: string) {
  const index = readChapterIndex(args)
  if (index === null) {
    return resourceError(
      'invalid_arguments',
      `${toolName} received chapterIndex=${JSON.stringify(args.chapterIndex)}, which is not a positive integer.`,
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
  return { ok: true as const, chapter }
}

/** Builds the result returned by a read tool. */
export function readStudioResource(
  name: string,
  args: Record<string, any>,
  project: StoryProject,
  styles: WritingStyle[] = [],
): StudioResourceResult {
  switch (name) {
    case 'read_story_bible':
      return resourceText([
        `Title: ${project.name}`,
        `Theme: ${project.theme || '(unset)'}`,
        `Genre: ${project.genre || '(unset)'}`,
        `Target reader: ${project.targetReader || '(unset)'}`,
        `Language: ${project.language}`,
        `Style: ${project.style || '(unset)'}`,
        `Format: ${project.writingFormat}`,
        project.constraints.required.length ? `Required constraints: ${project.constraints.required.join('; ')}` : '',
        project.constraints.forbidden.length ? `Forbidden constraints: ${project.constraints.forbidden.join('; ')}` : '',
        project.customRequirements ? `Custom requirements: ${project.customRequirements}` : '',
        isOpenEndedLength(project)
          ? `Length: open-ended (${project.chapters.length} chapters so far). Add chapters with propose_chapter as the story grows and stop when the arc resolves.`
          : `Length: ${project.chapters.length} of ${plannedChapterCount(project)} chapters planned.`,
        `Master outline:\n${project.outline || '(empty)'}`,
        `Summary:\n${project.summary || '(empty)'}`,
      ].filter(Boolean).join('\n\n'))

    case 'read_chapters': {
      if (!project.chapters.length) return resourceText('No chapters yet.')
      return resourceText(project.chapters.slice().sort((a, b) => a.index - b.index).map(chapter => {
        const objective = chapter.outline.objective.trim()
        return `${chapter.index + 1}. ${chapter.title} [${chapter.status}] ${chapter.content.trim() ? '(has prose)' : '(no prose)'}${objective ? ` — ${objective}` : ''}`
      }).join('\n'))
    }

    case 'read_chapter_plan': {
      const found = requireChapter(args, project, name)
      if (!found.ok) return found
      const { chapter } = found
      const { outline } = chapter
      return resourceText([
        `Chapter ${chapter.index + 1}: ${chapter.title} [${chapter.status}]`,
        `Objective: ${outline.objective || '(unset)'}`,
        `Conflict: ${outline.conflict || '(unset)'}`,
        outline.keyEvents.length ? `Key events:\n- ${outline.keyEvents.join('\n- ')}` : 'Key events: (none)',
        outline.characterActions.length ? `Character actions:\n- ${outline.characterActions.join('\n- ')}` : '',
        outline.infoReveals.length ? `Info reveals:\n- ${outline.infoReveals.join('\n- ')}` : '',
        `Ending hook: ${outline.endingHook || '(unset)'}`,
        chapter.summary ? `Summary: ${chapter.summary}` : '',
      ].filter(Boolean).join('\n\n'))
    }

    case 'read_chapter_content': {
      const found = requireChapter(args, project, name)
      if (!found.ok) return found
      return resourceText(found.chapter.content.trim() || '(this chapter has no prose yet)')
    }

    case 'read_chapter_source': {
      const found = requireChapter(args, project, name)
      if (!found.ok) return found
      return resourceText(found.chapter.source?.trim() || '(this chapter has no source yet)')
    }

    case 'read_characters': {
      if (!project.characters.length) return resourceText('No characters yet.')
      const byId = new Map(project.characters.map(item => [item.id, item.name]))
      return resourceText(project.characters.map(character => {
        const relations = (character.relations ?? [])
          .map(rel => `${rel.relation} -> ${byId.get(rel.targetId) ?? rel.targetId}${rel.description ? `: ${rel.description}` : ''}`)
        return [
          `${character.name} (${character.role}) [id:${character.id}]`,
          character.personality.length ? `Personality: ${character.personality.join(', ')}` : '',
          character.appearance ? `Appearance: ${character.appearance}` : '',
          character.backstory ? `Backstory: ${character.backstory}` : '',
          character.motivation ? `Motivation: ${character.motivation}` : '',
          character.goals ? `Goals: ${character.goals}` : '',
          character.conflicts ? `Conflicts: ${character.conflicts}` : '',
          character.currentState ? `Current state: ${character.currentState}` : '',
          relations.length ? `Relations: ${relations.join('; ')}` : '',
        ].filter(Boolean).join('\n')
      }).join('\n\n'))
    }

    case 'read_elements': {
      const elements = project.elements ?? []
      if (!elements.length) return resourceText('No elements yet.')
      return resourceText(elements.map(element => {
        const aliases = element.aliases?.length ? ` (aliases: ${element.aliases.join(', ')})` : ''
        const states = element.states
          .slice()
          .sort((a, b) => a.chapterIndex - b.chapterIndex)
          .map(state => {
            const anchor = state.chapterIndex < 0 ? 'baseline' : `Ch ${state.chapterIndex + 1}`
            const tag = state.status ? `[${state.status}] ` : ''
            const meta = [state.time, state.location].filter(Boolean).join(' @ ')
            return `  - ${anchor}: ${tag}${state.summary}${meta ? ` (${meta})` : ''}`
          })
        return [
          `${element.name} [${element.kind}]${aliases} [id:${element.id}]`,
          ...(states.length ? states : ['  - (no states)']),
        ].join('\n')
      }).join('\n\n'))
    }

    case 'read_writing_styles': {
      const requestedId = typeof args.styleId === 'string' ? args.styleId.trim() : ''
      if (requestedId) {
        if (requestedId === 'default') {
          return resourceText('Default (No Reference) [built-in]\nUses standard project voice without a style guide override.')
        }
        const match = styles.find(style => style.id === requestedId || style.name === requestedId)
        if (!match) {
          return resourceError(
            'style_not_found',
            `Writing style "${requestedId}" does not exist.`,
            'Call read_writing_styles with no arguments to list available style ids.',
          )
        }
        const skillText = formatStyleSkill(match.skill, match.name)
        return resourceText([
          `${match.name} [id:${match.id}] (${match.source})`,
          match.description ? `Description: ${match.description}` : '',
          match.tags.length ? `Tags: ${match.tags.join(', ')}` : '',
          skillText,
          match.content.trim() ? `Style guide:\n${match.content.trim()}` : '',
          match.reference?.trim()
            ? `Reference prose: ${countWords(match.reference)} words, ${match.samples?.length ?? 0} decompiled source→prose sample(s).`
            : '',
        ].filter(Boolean).join('\n\n'))
      }

      const activeHeader = `Active project style: ${project.writingStyleSnapshot?.name || (project.styleId === 'default' || !project.styleId ? 'Default (No Reference)' : project.styleId)}${project.style?.trim() ? ` (${project.style.trim().length} chars)` : ''}`
      if (!styles.length) return resourceText(`${activeHeader}\n\nNo custom styles saved yet.`)
      const list = styles.map(style => [
        `- ${style.name} [id:${style.id}] (${style.source}, ${style.content.length} chars)`,
        style.description ? `  Description: ${style.description}` : '',
        style.skill?.signature ? `  Signature: ${style.skill.signature}` : '',
        style.tags.length ? `  Tags: ${style.tags.join(', ')}` : '',
      ].filter(Boolean).join('\n')).join('\n')
      return resourceText(`${activeHeader}\n\nSaved styles:\n${list}`)
    }

    default:
      return resourceError(
        'unsupported_tool',
        `Read tool "${name}" is not available in this workspace.`,
        'Use only the read tools listed in the tool definitions.',
      )
  }
}
