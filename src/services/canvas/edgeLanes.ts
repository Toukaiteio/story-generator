export const EDGE_DOT_RADIUS = 4
export const EDGE_TARGET_GAP = 3

export interface EdgeLaneInput {
  id: string
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
}

export interface EdgeLaneOptions {
  /** Desired center-to-center spacing between parallel vertical runs. */
  laneGap?: number
  /** Maximum difference between default midpoints to consider edges in the same corridor. */
  corridorThreshold?: number
  /** Extra vertical margin so rounded corners do not visually overlap adjacent lines. */
  verticalPadding?: number
  /** Minimum horizontal clearance from routed endpoints so 90-degree bends never fold back. */
  minMargin?: number
}

interface RoutedEdge {
  id: string
  startX: number
  endX: number
  midX: number
  sourceY: number
  targetY: number
  minY: number
  maxY: number
}

const DEFAULT_OPTIONS: Required<EdgeLaneOptions> = {
  laneGap: 10,
  corridorThreshold: 14,
  verticalPadding: 8,
  minMargin: 5,
}

function overlaps(a: RoutedEdge, b: RoutedEdge, corridorThreshold: number, verticalPadding: number): boolean {
  if (Math.abs(a.midX - b.midX) > corridorThreshold) return false
  return Math.max(a.minY, b.minY) <= Math.min(a.maxY, b.maxY) + verticalPadding
}

function sortCluster(cluster: RoutedEdge[]): RoutedEdge[] {
  const netDy = cluster.reduce((sum, edge) => sum + (edge.targetY - edge.sourceY), 0)
  // Order inner-before-outer relative to bend direction so parallel horizontal segments do not cross.
  if (netDy <= 0) {
    return [...cluster].sort((a, b) =>
      (a.targetY - b.targetY)
      || (a.sourceY - b.sourceY)
      || a.id.localeCompare(b.id),
    )
  }
  return [...cluster].sort((a, b) =>
    (b.sourceY - a.sourceY)
    || (b.targetY - a.targetY)
    || a.id.localeCompare(b.id),
  )
}

/**
 * Computes per-edge vertical corridor X positions so SmoothStep wires that share
 * the same horizontal gap and overlapping Y span split into parallel lanes.
 */
export function computeEdgeLaneCenters(
  edges: EdgeLaneInput[],
  options: EdgeLaneOptions = {},
): Record<string, number> {
  const {
    laneGap,
    corridorThreshold,
    verticalPadding,
    minMargin,
  } = { ...DEFAULT_OPTIONS, ...options }

  const routed: RoutedEdge[] = []
  for (const edge of edges) {
    const startX = edge.sourceX + EDGE_DOT_RADIUS
    const endX = edge.targetX - EDGE_DOT_RADIUS - EDGE_TARGET_GAP
    if (endX - startX < 8 || Math.abs(edge.targetY - edge.sourceY) < 0.5) continue
    routed.push({
      id: edge.id,
      startX,
      endX,
      midX: (startX + endX) / 2,
      sourceY: edge.sourceY,
      targetY: edge.targetY,
      minY: Math.min(edge.sourceY, edge.targetY),
      maxY: Math.max(edge.sourceY, edge.targetY),
    })
  }

  const centers: Record<string, number> = {}
  const visited = new Set<number>()

  for (let i = 0; i < routed.length; i++) {
    if (visited.has(i)) continue
    const queue = [i]
    visited.add(i)
    const component: RoutedEdge[] = []

    while (queue.length) {
      const current = queue.shift()!
      const edge = routed[current]
      component.push(edge)
      for (let j = 0; j < routed.length; j++) {
        if (visited.has(j)) continue
        if (!overlaps(edge, routed[j], corridorThreshold, verticalPadding)) continue
        visited.add(j)
        queue.push(j)
      }
    }

    if (component.length < 2) {
      centers[component[0].id] = component[0].midX
      continue
    }

    const safeMin = Math.max(...component.map(edge => edge.startX + minMargin))
    const safeMax = Math.min(...component.map(edge => edge.endX - minMargin))
    if (safeMax <= safeMin) {
      for (const edge of component) centers[edge.id] = edge.midX
      continue
    }

    const ordered = sortCluster(component)
    const step = Math.min(laneGap, (safeMax - safeMin) / (ordered.length - 1))
    const totalSpan = step * (ordered.length - 1)
    const idealCenter = ordered.reduce((sum, edge) => sum + edge.midX, 0) / ordered.length
    const bandStart = Math.max(safeMin, Math.min(safeMax - totalSpan, idealCenter - totalSpan / 2))

    ordered.forEach((edge, index) => {
      centers[edge.id] = bandStart + index * step
    })
  }

  return centers
}
