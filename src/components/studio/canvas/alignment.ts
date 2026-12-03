export interface PlacedNode {
  id: string
  x: number
  y: number
  /** Vertical offset of the node's connection point from its top edge. */
  line: number
  width?: number
  height?: number
  /** Connected neighbors also snap on handle lines and fixed chain spacing. */
  connected?: boolean
}

export interface DraggedNode {
  id: string
  x: number
  y: number
  width?: number
  height?: number
}

export interface NodeSnap {
  x: number | null
  y: number | null
  guideX: number | null
  guideY: number | null
  guidesX: number[]
  guidesY: number[]
}

type SnapKind = 'edge' | 'center' | 'handle' | 'spacing'
type SnapCandidate = [snapped: number, guide: number, kind: SnapKind]

function pickClosestSnap(
  current: number,
  candidates: SnapCandidate[],
  threshold: number,
): { value: number | null; guide: number | null; guides: number[] } {
  let best = threshold
  let value: number | null = null
  let guide: number | null = null
  for (const [candidate, candidateGuide] of candidates) {
    const distance = Math.abs(candidate - current)
    if (distance < best) {
      best = distance
      value = candidate
      guide = candidateGuide
    }
  }
  if (value === null) return { value: null, guide: null, guides: [] }

  const matching = candidates.filter(([candidate]) => Math.abs(candidate - value!) < 0.01)
  const hasEdge = matching.some(([, , kind]) => kind === 'edge')
  const guides: number[] = []
  for (const [, candidateGuide, kind] of matching) {
    // When edges align (e.g. equal-width cards share left & right), keep edge/handle guides without cutting card text.
    if (hasEdge && kind === 'center') continue
    if (!guides.some(existing => Math.abs(existing - candidateGuide) < 0.5)) {
      guides.push(candidateGuide)
    }
  }
  return { value, guide, guides }
}

function collectYSnaps(
  node: DraggedNode,
  myLine: number,
  neighbor: PlacedNode,
): SnapCandidate[] {
  const candidates: SnapCandidate[] = []
  if (neighbor.connected !== false) {
    const line = neighbor.y + neighbor.line
    candidates.push([line - myLine, line, 'handle'])
  }
  candidates.push([neighbor.y, neighbor.y, 'edge'])
  if (node.height && neighbor.height) {
    const centerY = neighbor.y + neighbor.height / 2
    const bottomY = neighbor.y + neighbor.height
    candidates.push(
      [centerY - node.height / 2, centerY, 'center'],
      [bottomY - node.height, bottomY, 'edge'],
      [bottomY, bottomY, 'edge'],
      [neighbor.y - node.height, neighbor.y, 'edge'],
    )
  }
  return candidates
}

function collectXSnaps(
  node: DraggedNode,
  neighbor: PlacedNode,
  chainSpacing: number,
): SnapCandidate[] {
  const candidates: SnapCandidate[] = [[neighbor.x, neighbor.x, 'edge']]
  if (node.width && neighbor.width) {
    const centerX = neighbor.x + neighbor.width / 2
    const rightX = neighbor.x + neighbor.width
    candidates.push(
      [centerX - node.width / 2, centerX, 'center'],
      [rightX - node.width, rightX, 'edge'],
      [rightX, rightX, 'edge'],
      [neighbor.x - node.width, neighbor.x, 'edge'],
    )
  }
  if (neighbor.connected !== false) {
    candidates.push(
      [neighbor.x + chainSpacing, neighbor.x + chainSpacing, 'spacing'],
      [neighbor.x - chainSpacing, neighbor.x - chainSpacing, 'spacing'],
    )
  }
  return candidates
}

/**
 * Snaps a dragged node onto other nodes' four edges, geometric centers, and
 * (for connected neighbors) handle lines and chain spacing.
 */
export function computeNodeSnap(
  node: DraggedNode,
  myLine: number,
  neighbors: PlacedNode[],
  threshold: number,
  chainSpacing: number,
): NodeSnap {
  const yCandidates = neighbors.flatMap(neighbor => collectYSnaps(node, myLine, neighbor))
  const xCandidates = neighbors.flatMap(neighbor => collectXSnaps(node, neighbor, chainSpacing))
  const snapY = pickClosestSnap(node.y, yCandidates, threshold)
  const snapX = pickClosestSnap(node.x, xCandidates, threshold)

  return {
    x: snapX.value,
    y: snapY.value,
    guideX: snapX.guide,
    guideY: snapY.guide,
    guidesX: snapX.guides,
    guidesY: snapY.guides,
  }
}

/**
 * One-click tidy: every node follows its first incoming node — same handle
 * line, at least one chain spacing to the right. Branch targets that would
 * stack on an already-placed slot shift down until clear.
 */
export function tidyChainLayout(
  nodes: PlacedNode[],
  edges: Array<{ source: string; target: string }>,
  order: string[],
  chainSpacing: number,
  rowGap = 120,
): Map<string, { x: number; y: number }> {
  const byId = new Map(nodes.map(node => [node.id, node]))
  const placed = new Map<string, { x: number; y: number }>()
  const incoming = new Map<string, string[]>()
  for (const edge of edges) {
    const sources = incoming.get(edge.target) ?? []
    sources.push(edge.source)
    incoming.set(edge.target, sources)
  }

  for (const id of order) {
    const node = byId.get(id)
    if (!node) continue
    const sourceId = (incoming.get(id) ?? [])[0]
    const source = sourceId ? placed.get(sourceId) : null
    if (!source) {
      placed.set(id, { x: node.x, y: node.y })
      continue
    }
    const sourceLine = source.y + (byId.get(sourceId)?.line ?? node.line)
    let x = Math.max(node.x, source.x + chainSpacing)
    let y = sourceLine - node.line
    const collides = () =>
      [...placed.values()].some(other => Math.abs(other.x - x) < chainSpacing - 24 && Math.abs(other.y - y) < rowGap / 2)
    while (collides()) y += rowGap
    placed.set(id, { x, y })
  }

  for (const node of nodes) {
    if (!placed.has(node.id)) placed.set(node.id, { x: node.x, y: node.y })
  }
  return placed
}
