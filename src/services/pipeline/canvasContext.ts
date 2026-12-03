import { elementStateAt } from '@/services/elements'
import { countWords } from '@/services/agent/validation'
import { batchScopeCovers, chainOrder, downstreamFor, upstreamFor } from '@/services/canvas/graph'
import type { CanvasNode, CanvasState } from '@/types/canvas'
import type { StoryElement } from '@/types/element'
import type { StoryProject } from '@/types/project'

const SUMMARY_LIMIT = 320
const DEFAULT_UPSTREAM_LIMIT = 6

export interface CanvasContextOptions {
  /** Resolves a knowledge node refId to its library name; omit to skip those lines. */
  knowledgeBaseName?: (id: string) => string | null | undefined
  maxUpstreamSummaries?: number
}

function truncate(text: string): string {
  const trimmed = text.trim()
  return trimmed.length > SUMMARY_LIMIT ? `${trimmed.slice(0, SUMMARY_LIMIT)}...` : trimmed
}

function chapterLabel(node: CanvasNode, project: StoryProject): string {
  const chapter = project.chapters.find(item => item.id === node.refId)
  return chapter ? `Ch ${chapter.index + 1} "${chapter.title}"` : 'Ch ? (removed chapter)'
}

function nodeLabel(node: CanvasNode, project: StoryProject, options: CanvasContextOptions): string {
  switch (node.kind) {
    case 'chapter':
      return chapterLabel(node, project)
    case 'step':
      return `[step:${node.step ?? 'unknown'}]`
    case 'element': {
      const element = project.elements?.find(item => item.id === node.refId)
      return element ? `element "${element.name}" (${element.kind})` : 'element (missing)'
    }
    case 'knowledge': {
      const name = node.refId ? options.knowledgeBaseName?.(node.refId) : null
      return name ? `library "${name}"` : 'library (missing)'
    }
    case 'bible':
      return 'story bible'
    case 'product':
      return node.config?.target === 'elements'
        ? 'output (element states → story bible)'
        : 'output (chapter text)'
    default:
      return 'node'
  }
}

function neighbors(canvas: CanvasState, nodeId: string, direction: 'in' | 'out'): CanvasNode[] {
  const ids = canvas.edges
    .filter(edge => (direction === 'in' ? edge.target === nodeId : edge.source === nodeId))
    .map(edge => (direction === 'in' ? edge.source : edge.target))
  const byId = new Map(canvas.nodes.map(node => [node.id, node]))
  return ids.map(id => byId.get(id)).filter((node): node is CanvasNode => !!node)
}

/**
 * The chapter's slice of the workflow canvas, as a prompt block. Mirrors how
 * `State of the World` reads element state: only what is directly wired into
 * this chapter, never the whole graph. Returns '' when the canvas does not
 * mention the chapter, so non-canvas generation output stays byte-identical.
 */
export function buildCanvasContext(
  project: StoryProject,
  chapterId: string,
  options: CanvasContextOptions = {},
): string {
  const canvas: CanvasState | undefined = project.canvas
  if (!canvas?.nodes.length) return ''
  const chapter = project.chapters.find(item => item.id === chapterId)
  if (!chapter) return ''

  // A chapter node is the explicit anchor. When the author wires an
  // "Each chapter" node instead, its upstream chain is this chapter's slice.
  const anchor = canvas.nodes.find(node => node.kind === 'chapter' && node.refId === chapterId)
    ?? canvas.nodes.find(node => node.kind === 'batch' && batchScopeCovers(node, chapter))
  if (!anchor) return ''

  const lines: string[] = ['Workflow position (from the story canvas; these links were placed by the author):']

  const order = chainOrder(canvas)
  const position = order.findIndex(node => node.id === anchor.id)
  if (position >= 0) {
    lines.push(`- Chain slot ${position + 1} of ${order.length} in the planned pipeline.`)
  }

  const words = countWords(chapter.content || chapter.polishedContent)
  lines.push(words
    ? `- This chapter already holds ${words} words of draft; revise in place.`
    : '- This chapter has no draft yet.')

  const upstream = neighbors(canvas, anchor.id, 'in')
  const downstream = neighbors(canvas, anchor.id, 'out')
  const driven = anchor.kind === 'batch' ? downstreamFor(canvas, anchor.id) : new Set<string>()
  if (driven.size) {
    const steps = chainOrder(canvas)
      .filter(node => driven.has(node.id) && node.kind === 'step' && node.step)
      .map(node => node.step)
    if (steps.length) lines.push(`- This scope node drives ${steps.join(' → ')} for each chapter.`)
  } else {
    if (upstream.length) {
      lines.push(`- Flows into this chapter: ${upstream.map(node => nodeLabel(node, project, options)).join(', ')}.`)
    }
    if (downstream.length) {
      lines.push(`- Followed by: ${downstream.map(node => nodeLabel(node, project, options)).join(', ')}.`)
    }
  }

  if (canvas.nodes.some(node => node.kind === 'bible')) {
    lines.push('- Input declared on the canvas: the story bible (outline, characters, element states) is available to the steps that need it.')
  }
  const productTargets = new Set(
    canvas.nodes
      .filter(node => node.kind === 'product')
      .map(node => node.config?.target ?? 'chapter'),
  )
  if (productTargets.has('chapter')) {
    lines.push('- Output declared on the canvas: the finished text is written into the chapter itself.')
  }
  if (productTargets.has('elements')) {
    lines.push('- Output declared on the canvas: element state updates are written back to the story bible; they do not change the chapter text.')
  }

  const upstreamChapters = [...upstream]
    .map(node => (node.kind === 'chapter' && node.refId
      ? project.chapters.find(item => item.id === node.refId)
      : undefined))
    .filter((item): item is NonNullable<typeof item> => !!item?.summary)
    .sort((a, b) => a.index - b.index)
    .slice(0, options.maxUpstreamSummaries ?? DEFAULT_UPSTREAM_LIMIT)
  for (const item of upstreamChapters) {
    lines.push(`- Wired predecessor Ch ${item.index + 1} ("${item.title}"): ${truncate(item.summary)}`)
  }

  // Elements and libraries anywhere on the chapter's line reach this chapter;
  // read them live from story data instead of copying canvas text. A scope
  // node at the head of the line owns the whole downstream chain, so its
  // sources are the union of every chain node's upstream.
  const reachable = new Set<string>()
  if (driven.size) {
    for (const id of driven) {
      reachable.add(id)
      for (const source of upstreamFor(canvas, id)) reachable.add(source)
    }
  } else {
    for (const id of upstreamFor(canvas, anchor.id)) reachable.add(id)
  }
  const reachableNodes = canvas.nodes.filter(node => reachable.has(node.id))

  const elementLines: string[] = []
  for (const node of reachableNodes) {
    if (node.kind !== 'element' || !node.refId) continue
    const element: StoryElement | undefined = project.elements?.find(item => item.id === node.refId)
    const state = element ? elementStateAt(element, chapter.index) : null
    if (!element || !state) continue
    const parts = [state.status ? `[${state.status}]` : '', state.summary, state.location ? `@${state.location}` : ''].filter(Boolean)
    elementLines.push(`  - ${element.name} (${element.kind}): ${parts.join(' ')}`)
  }
  if (elementLines.length) {
    lines.push('- Elements wired to this chapter on the canvas:')
    lines.push(...elementLines)
  }

  if (options.knowledgeBaseName) {
    const libraryNames = reachableNodes
      .filter(node => node.kind === 'knowledge' && node.refId)
      .map(node => options.knowledgeBaseName!(node.refId as string))
      .filter((name): name is string => !!name)
    if (libraryNames.length) {
      lines.push(`- Libraries wired to this chapter: ${libraryNames.map(name => `"${name}"`).join(', ')} (search them with the knowledge tool for details).`)
    }
  }

  // Material produced by web/custom nodes upstream is part of the chapter's
  // brief: fetched pages and AI research notes are read as reference text.
  const materials = reachableNodes
    .filter(node => (node.kind === 'web' || node.kind === 'custom') && node.content?.trim())
    .slice(0, 3)
  for (const node of materials) {
    const title = node.config?.title?.trim() || node.config?.url?.trim() || (node.kind === 'web' ? 'Web' : 'Note')
    lines.push(`- Reference material "${title}": ${truncate(node.content as string)}`)
  }

  return lines.length > 1 ? lines.join('\n') : ''
}

/**
 * One-line-per-node overview of the whole canvas, for chat-style surfaces that
 * need global shape rather than a chapter slice. '' on an empty canvas.
 */
export function describeCanvasForContext(
  project: StoryProject,
  options: CanvasContextOptions = {},
): string {
  const canvas = project.canvas
  if (!canvas?.nodes.length) return ''
  const order = chainOrder(canvas)
  return [
    'Story canvas (author-laid workflow):',
    ...order.map(node => `- ${nodeLabel(node, project, options)}`),
    ...canvas.edges.map(edge => `- ${edge.source} -> ${edge.target}`),
  ].join('\n')
}
