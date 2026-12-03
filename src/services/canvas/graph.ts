import { generateId } from '@/lib/id'
import { CANVAS_STEP_KINDS, NODE_CONTENT_LIMIT } from '@/types/canvas'
import { STEP_FOCUS_LIMIT } from './stepFocus'
import type { Chapter } from '@/types/chapter'
import type {
  BatchScope,
  CanvasEdge,
  CanvasNode,
  CanvasNodeConfig,
  CanvasNodeKind,
  CanvasProductTarget,
  CanvasState,
  CanvasStepKind,
  ConditionTest,
} from '@/types/canvas'

const NODE_KINDS: CanvasNodeKind[] = [
  'chapter', 'element', 'knowledge', 'bible', 'product', 'step', 'batch', 'condition', 'gate', 'custom', 'web',
]
const REFERENCE_KINDS: CanvasNodeKind[] = ['chapter', 'element', 'knowledge']
const BATCH_SCOPES: BatchScope[] = ['unfinished', 'all', 'range']
const CONDITION_TESTS: ConditionTest[] = ['has-draft', 'no-draft', 'polished', 'not-polished']
const PRODUCT_TARGETS: CanvasProductTarget[] = ['chapter', 'elements']

export function isNodeKind(value: unknown): value is CanvasNodeKind {
  return NODE_KINDS.includes(value as CanvasNodeKind)
}

export function isStepKind(value: unknown): value is CanvasStepKind {
  return CANVAS_STEP_KINDS.includes(value as CanvasStepKind)
}

function normalizeConfig(value: any): CanvasNodeConfig | undefined {
  if (!value || typeof value !== 'object') return undefined
  const config: CanvasNodeConfig = {}
  if (BATCH_SCOPES.includes(value.scope)) config.scope = value.scope
  const from = Number(value.from)
  const to = Number(value.to)
  if (Number.isFinite(from)) config.from = Math.trunc(from)
  if (Number.isFinite(to)) config.to = Math.trunc(to)
  if (CONDITION_TESTS.includes(value.test)) config.test = value.test
  if (PRODUCT_TARGETS.includes(value.target)) config.target = value.target
  if (typeof value.url === 'string' && value.url.trim()) config.url = value.url.trim()
  if (typeof value.title === 'string' && value.title.trim()) config.title = value.title.trim()
  if (typeof value.prompt === 'string' && value.prompt.trim()) config.prompt = value.prompt
  if (typeof value.append === 'boolean') config.append = value.append
  if (Array.isArray(value.focus)) {
    const focus = [...new Set<string>(value.focus
      .filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item: string) => item.trim()))].slice(0, STEP_FOCUS_LIMIT)
    if (focus.length) config.focus = focus
  }
  if (typeof value.note === 'string' && value.note.trim()) config.note = value.note.trim().slice(0, 240)
  return Object.keys(config).length ? config : undefined
}

function normalizePosition(value: any): { x: number; y: number } {
  const x = Number(value?.x)
  const y = Number(value?.y)
  return {
    x: Number.isFinite(x) ? Math.round(x) : 0,
    y: Number.isFinite(y) ? Math.round(y) : 0,
  }
}

export function emptyCanvas(): CanvasState {
  return { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
}

/**
 * Drops structurally invalid nodes, then any edge whose endpoints no longer
 * exist. A step node with an unknown `step`, or a data node with a blank
 * `refId`, would render dead UI, so both are removed rather than repaired.
 */
export function normalizeCanvas(value: unknown): CanvasState {
  if (!value || typeof value !== 'object') return emptyCanvas()
  const raw = value as Partial<CanvasState>

  const nodes: CanvasNode[] = []
  const nodeIds = new Set<string>()
  for (const item of Array.isArray(raw.nodes) ? raw.nodes : []) {
    const id = typeof item?.id === 'string' ? item.id : ''
    if (!id || nodeIds.has(id) || !isNodeKind(item.kind)) continue
    const kind = item.kind as CanvasNodeKind
    if (kind === 'step' && !isStepKind(item.step)) continue
    if (REFERENCE_KINDS.includes(kind)) {
      const refId = typeof item.refId === 'string' ? item.refId.trim() : ''
      if (!refId) continue
    }
    nodeIds.add(id)
    const content = typeof item.content === 'string' ? item.content.slice(0, NODE_CONTENT_LIMIT) : ''
    nodes.push({
      id,
      kind,
      ...(kind === 'step' ? { step: item.step as CanvasStepKind } : {}),
      ...(REFERENCE_KINDS.includes(kind) ? { refId: String(item.refId).trim() } : {}),
      ...(content ? { content } : {}),
      ...(normalizeConfig(item.config) ? { config: normalizeConfig(item.config) } : {}),
      position: normalizePosition(item.position),
    })
  }

  const edges: CanvasEdge[] = []
  const edgeIds = new Set<string>()
  const pairs = new Set<string>()
  for (const item of Array.isArray(raw.edges) ? raw.edges : []) {
    const source = typeof item?.source === 'string' ? item.source : ''
    const target = typeof item?.target === 'string' ? item.target : ''
    if (!source || !target || source === target) continue
    if (!nodeIds.has(source) || !nodeIds.has(target)) continue
    const handle = (value: unknown): string | undefined =>
      typeof value === 'string' && value.trim() ? value.trim().slice(0, 40) : undefined
    const sourceHandle = handle(item.sourceHandle)
    const targetHandle = handle(item.targetHandle)
    const pair = `${source}:${sourceHandle ?? ''}->${target}:${targetHandle ?? ''}`
    if (pairs.has(pair)) continue
    pairs.add(pair)
    const id = typeof item.id === 'string' && item.id && !edgeIds.has(item.id) ? item.id : `e-${source}-${target}`
    edgeIds.add(id)
    edges.push({
      id,
      source,
      target,
      ...(sourceHandle ? { sourceHandle } : {}),
      ...(targetHandle ? { targetHandle } : {}),
    })
  }

  const zoom = Number(raw.viewport?.zoom)
  const viewport = {
    x: Number.isFinite(Number(raw.viewport?.x)) ? Math.round(Number(raw.viewport?.x)) : 0,
    y: Number.isFinite(Number(raw.viewport?.y)) ? Math.round(Number(raw.viewport?.y)) : 0,
    zoom: Number.isFinite(zoom) ? Math.min(2.5, Math.max(0.25, zoom)) : 1,
  }

  return { nodes, edges, viewport }
}

export function createNode(input: {
  kind: CanvasNodeKind
  refId?: string
  step?: CanvasStepKind
  position: { x: number; y: number }
  config?: CanvasNodeConfig
}): CanvasNode {
  return {
    id: generateId(),
    kind: input.kind,
    ...(input.kind === 'step' ? { step: input.step ?? 'plan' } : {}),
    ...(REFERENCE_KINDS.includes(input.kind) && input.refId ? { refId: input.refId } : {}),
    ...(input.config ? { config: input.config } : {}),
    position: input.position,
  }
}

export function findNode(canvas: CanvasState, id: string): CanvasNode | undefined {
  return canvas.nodes.find(node => node.id === id)
}

export function adjacency(edges: CanvasEdge[]): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const edge of edges) {
    const list = map.get(edge.source)
    if (list) list.push(edge.target)
    else map.set(edge.source, [edge.target])
  }
  return map
}

/** True when `source -> target` would close a cycle. Self-links count as cycles. */
export function wouldCreateCycle(canvas: CanvasState, source: string, target: string): boolean {
  if (source === target) return true
  // A new source->target edge loops when target already reaches source.
  const next = adjacency(canvas.edges)
  const seen = new Set<string>([target])
  const stack = [target]
  while (stack.length) {
    const current = stack.pop() as string
    for (const neighbor of next.get(current) ?? []) {
      if (neighbor === source) return true
      if (seen.has(neighbor)) continue
      seen.add(neighbor)
      stack.push(neighbor)
    }
  }
  return false
}

export function addEdge(
  canvas: CanvasState,
  source: string,
  target: string,
  sourceHandle?: string,
  targetHandle?: string,
): CanvasState {
  if (!findNode(canvas, source) || !findNode(canvas, target)) return canvas
  if (canvas.edges.some(edge =>
    edge.source === source && edge.target === target
    && edge.sourceHandle === sourceHandle && edge.targetHandle === targetHandle
  )) return canvas
  if (wouldCreateCycle(canvas, source, target)) return canvas
  return {
    ...canvas,
    edges: [...canvas.edges, {
      id: `e-${source}-${sourceHandle ?? ''}-${target}`,
      source,
      target,
      ...(sourceHandle ? { sourceHandle } : {}),
      ...(targetHandle ? { targetHandle } : {}),
    }],
  }
}

export function removeNode(canvas: CanvasState, id: string): CanvasState {
  return {
    ...canvas,
    nodes: canvas.nodes.filter(node => node.id !== id),
    edges: canvas.edges.filter(edge => edge.source !== id && edge.target !== id),
  }
}

export function removeEdge(canvas: CanvasState, id: string): CanvasState {
  return { ...canvas, edges: canvas.edges.filter(edge => edge.id !== id) }
}

/**
 * Kahn topological order over the whole canvas, with node id as the tiebreak
 * so layout stays deterministic run to run. Orphan nodes interleave by id.
 */
export function chainOrder(canvas: CanvasState): CanvasNode[] {
  const remaining = new Map(canvas.nodes.map(node => [node.id, node]))
  const indegree = new Map<string, number>()
  for (const node of canvas.nodes) indegree.set(node.id, 0)
  for (const edge of canvas.edges) {
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1)
  }

  const next = adjacency(canvas.edges)
  const ready = [...indegree.entries()].filter(([, value]) => value === 0).map(([id]) => id).sort()
  const order: CanvasNode[] = []
  while (ready.length) {
    const id = ready.shift() as string
    const node = remaining.get(id)
    if (node) {
      order.push(node)
      remaining.delete(id)
    }
    for (const neighbor of (next.get(id) ?? []).slice().sort()) {
      const value = (indegree.get(neighbor) ?? 0) - 1
      indegree.set(neighbor, value)
      if (value <= 0) {
        ready.push(neighbor)
        ready.sort()
      }
    }
  }
  // A canvas normalized through normalizeCanvas is always a DAG; anything left
  // here means unnormalized input, so append it rather than silently drop it.
  for (const node of remaining.values()) order.push(node)
  return order
}

/** Node ids reachable from or pointing into `nodeId` within `depth` hops. */
export function subgraphFor(canvas: CanvasState, nodeId: string, depth = 2): Set<string> {
  const result = new Set<string>([nodeId])
  if (!findNode(canvas, nodeId)) return result

  const outgoing = adjacency(canvas.edges)
  const incoming = new Map<string, string[]>()
  for (const edge of canvas.edges) {
    const list = incoming.get(edge.target)
    if (list) list.push(edge.source)
    else incoming.set(edge.target, [edge.source])
  }

  for (const directions of [outgoing, incoming]) {
    let frontier = [nodeId]
    const visited = new Set<string>([nodeId])
    for (let hop = 0; hop < depth && frontier.length; hop += 1) {
      const nextFrontier: string[] = []
      for (const current of frontier) {
        for (const neighbor of directions.get(current) ?? []) {
          if (visited.has(neighbor)) continue
          visited.add(neighbor)
          result.add(neighbor)
          nextFrontier.push(neighbor)
        }
      }
      frontier = nextFrontier
    }
  }
  return result
}

/**
 * Every node that reaches `nodeId` through edges, i.e. everything the author
 * wired into it. Bounded by `limit` so a pathological graph cannot blow up a
 * prompt; the DAG guard keeps this finite.
 */
export function upstreamFor(canvas: CanvasState, nodeId: string, limit = 64): Set<string> {
  const upstream = new Set<string>()
  if (!findNode(canvas, nodeId)) return upstream
  const incoming = new Map<string, string[]>()
  for (const edge of canvas.edges) {
    const list = incoming.get(edge.target)
    if (list) list.push(edge.source)
    else incoming.set(edge.target, [edge.source])
  }
  const stack = [...(incoming.get(nodeId) ?? [])]
  while (stack.length && upstream.size < limit) {
    const current = stack.pop() as string
    if (upstream.has(current)) continue
    upstream.add(current)
    for (const parent of incoming.get(current) ?? []) stack.push(parent)
  }
  return upstream
}

/**
 * Every node a scope node drives through its outgoing edges. A batch node at
 * the head of the pipeline executes this set per chapter; a batch at the tail
 * keeps the upstream-based legacy behaviour.
 */
export function downstreamFor(canvas: CanvasState, nodeId: string, limit = 64): Set<string> {
  const downstream = new Set<string>()
  if (!findNode(canvas, nodeId)) return downstream
  const next = adjacency(canvas.edges)
  const stack = [...(next.get(nodeId) ?? [])]
  while (stack.length && downstream.size < limit) {
    const current = stack.pop() as string
    if (downstream.has(current)) continue
    downstream.add(current)
    for (const child of next.get(current) ?? []) stack.push(child)
  }
  return downstream
}

/**
 * Steps that flow into a chapter node, in pipeline order. This is the
 * executable chain: the pipeline runs each step against the chapter.
 */
export function ancestorStepChain(
  canvas: CanvasState,
  chapterNodeId: string,
): Array<{ nodeId: string; step: CanvasStepKind }> {
  const upstream = upstreamFor(canvas, chapterNodeId)
  const chain: Array<{ nodeId: string; step: CanvasStepKind }> = []
  for (const node of chainOrder(canvas)) {
    if (node.kind !== 'step' || !node.step || !upstream.has(node.id)) continue
    chain.push({ nodeId: node.id, step: node.step })
  }
  return chain
}

/**
 * Whether an "Each chapter" node iterates this chapter. The executor and the
 * context builder share it so a batch pipeline feeds generation the same slice
 * it runs.
 */
export function batchScopeCovers(node: CanvasNode, chapter: Chapter): boolean {
  const scope = node.config?.scope ?? 'unfinished'
  if (scope === 'all') return true
  const number = chapter.index + 1
  if (scope === 'range') {
    const from = node.config?.from ?? 1
    const to = node.config?.to ?? Number.MAX_SAFE_INTEGER
    return number >= from && number <= to
  }
  return !(chapter.status === 'polished' && chapter.polishedContent.trim())
}
