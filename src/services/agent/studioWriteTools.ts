import type { ToolDefinition } from '@/services/provider/tools'
import { getAskUserTool } from './askUserTool'
import { getTodoListTool } from './todolist'
import { STUDIO_READ_TOOLS } from './studioAgentReadTools'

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
    name: 'delete_chapter',
    description: 'Propose deleting an existing chapter by its 1-based chapterIndex and reindexing remaining chapters.',
    parameters: {
      type: 'object',
      properties: {
        chapterIndex: { type: 'number', description: '1-based chapter number to delete.' },
      },
      required: ['chapterIndex'],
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
      'Generate story structure and then compile it into full prose for an empty or rewritten chapter, proposing both for review. '
      + 'Write at most one chapter per call. Never output chapter prose as assistant text.',
    parameters: {
      type: 'object',
      properties: {
        chapterIndex: { type: 'number', description: '1-based chapter number.' },
        instruction: { type: 'string', description: 'Optional guidance for this chapter.' },
        targetWords: { type: 'number', description: 'Optional minimum chapter length in words/characters. Defaults to the workspace setting.' },
        reuseSource: { type: 'boolean', description: 'Compile the chapter\'s saved story structure again instead of authoring a new one.' },
      },
      required: ['chapterIndex'],
    },
  },
  {
    name: 'compile_chapter',
    description:
      'Run the dedicated prose compiler on a chapter\'s saved story structure to render finished prose matching the active style reference. '
      + 'Use after propose_chapter_source updates the structure or when only the writing style should change. Never output chapter prose as assistant text.',
    parameters: {
      type: 'object',
      properties: {
        chapterIndex: { type: 'number', description: '1-based chapter number.' },
        instruction: { type: 'string', description: 'Optional voice or pacing guidance for the compiler.' },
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
    name: 'propose_chapter_source',
    description:
      'Replace the chapter source (scenes and beats) a chapter is compiled from, then propose it for review. '
      + 'Call read_chapter_source first. After the proposal is accepted, call write_chapter_draft with reuseSource true to recompile the prose.',
    parameters: {
      type: 'object',
      properties: {
        chapterIndex: { type: 'number', description: '1-based chapter number.' },
        source: { type: 'string', description: 'The complete chapter source in the chapter source format.' },
      },
      required: ['chapterIndex', 'source'],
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
        reference: { type: 'string', description: 'When the user pastes reference prose to imitate, pass it here verbatim. It is stored with the style and decompiled, so chapters are compiled in that voice. Pass "" to remove it.' },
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
