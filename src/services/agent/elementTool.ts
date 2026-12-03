import type { ElementKind } from '@/types/element'
import type { ToolCall, ToolDefinition, ToolResult } from '@/services/provider/tools'
import { createElement, createElementState, isElementKind } from '@/services/elements'
import { useProjectStore } from '@/stores/project'

export const CREATE_ELEMENT_TOOL_NAME = 'create_story_element'

export function getCreateElementTool(): ToolDefinition {
  return {
    name: CREATE_ELEMENT_TOOL_NAME,
    description: 'Register an important NEW story concept (named character, place, object, faction, event, or ongoing thread) that the current text introduces and the tracked element list does not have yet.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The concept name exactly as the text uses it' },
        kind: { type: 'string', enum: ['character', 'event', 'thread', 'location', 'object'] },
        summary: { type: 'string', description: 'One sentence stating what the concept is right now' },
        aliases: { type: 'array', items: { type: 'string' }, description: 'Other names the text uses for the same concept' },
      },
      required: ['name', 'kind', 'summary'],
    },
  }
}

export interface ElementToolDraft {
  name: string
  kind: ElementKind
  summary: string
  aliases: string[]
}

export function readElementToolDraft(args: Record<string, any>): ElementToolDraft | { error: string } {
  const name = typeof args.name === 'string' ? args.name.trim() : ''
  const summary = typeof args.summary === 'string' ? args.summary.trim() : ''
  if (!name) return { error: 'name is required' }
  if (!summary) return { error: 'summary is required' }
  return {
    name,
    kind: isElementKind(args.kind) ? args.kind : 'object',
    summary,
    aliases: Array.isArray(args.aliases) ? args.aliases.filter(item => typeof item === 'string' && item.trim()) : [],
  }
}

/** Persists immediately so later tool rounds and later runs see the concept in context. */
export async function handleCreateElementToolCall(
  toolCall: ToolCall,
  projectId: string,
  chapterIndex: number,
): Promise<ToolResult> {
  const draft = readElementToolDraft(toolCall.arguments)
  if ('error' in draft) {
    return { tool_call_id: toolCall.id, content: JSON.stringify({ error: draft.error }) }
  }
  const projectStore = useProjectStore()
  const project = projectStore.getProjectById(projectId)
  if (!project) {
    return { tool_call_id: toolCall.id, content: JSON.stringify({ error: 'Project not found' }) }
  }
  const elements = project.elements ?? []
  const lowerName = draft.name.toLowerCase()
  const existing = elements.find(item =>
    item.name.toLowerCase() === lowerName
    || (item.aliases ?? []).some(alias => alias.toLowerCase() === lowerName))
  if (existing) {
    return {
      tool_call_id: toolCall.id,
      content: JSON.stringify({
        created: false,
        elementId: existing.id,
        name: existing.name,
        message: 'Already tracked; keep using this element instead of creating it again.',
      }),
    }
  }
  const element = createElement({
    kind: draft.kind,
    name: draft.name,
    aliases: draft.aliases,
    states: [createElementState({ chapterIndex, summary: draft.summary, status: 'introduced' })],
  })
  await projectStore.updateProject(projectId, { elements: [...elements, element] })
  return {
    tool_call_id: toolCall.id,
    content: JSON.stringify({ created: true, elementId: element.id, name: element.name, kind: element.kind }),
  }
}
