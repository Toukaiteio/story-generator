import { describe, expect, it } from 'vitest'
import {
  EDGE_DOT_RADIUS,
  EDGE_TARGET_GAP,
  computeEdgeLaneCenters,
} from '@/services/canvas/edgeLanes'

describe('computeEdgeLaneCenters', () => {
  it('separates overlapping upward edges in the same horizontal corridor without crossing', () => {
    const centers = computeEdgeLaneCenters([
      { id: 'gray', sourceX: 220, sourceY: 120, targetX: 350, targetY: 85 },
      { id: 'pink', sourceX: 220, sourceY: 290, targetX: 350, targetY: 106 },
    ])

    expect(centers.pink - centers.gray).toBeCloseTo(10, 5)
    // Upper destination (gray -> y=85) takes the left lane so pink (290 -> 106) stays clear to the right.
    expect(centers.gray).toBeLessThan(centers.pink)
  })

  it('orders overlapping downward edges so higher wires route outer-right and avoid crossings', () => {
    const centers = computeEdgeLaneCenters([
      { id: 'upper', sourceX: 220, sourceY: 100, targetX: 350, targetY: 240 },
      { id: 'lower', sourceX: 220, sourceY: 125, targetX: 350, targetY: 265 },
    ])

    expect(centers.upper - centers.lower).toBeCloseTo(10, 5)
    expect(centers.lower).toBeLessThan(centers.upper)
  })

  it('splits three converging edges cleanly into three parallel lanes', () => {
    const centers = computeEdgeLaneCenters([
      { id: 'a', sourceX: 220, sourceY: 120, targetX: 360, targetY: 80 },
      { id: 'b', sourceX: 220, sourceY: 260, targetX: 360, targetY: 101 },
      { id: 'c', sourceX: 220, sourceY: 400, targetX: 360, targetY: 122 },
    ])

    expect(centers.b - centers.a).toBeCloseTo(10, 5)
    expect(centers.c - centers.b).toBeCloseTo(10, 5)
  })

  it('keeps vertically disjoint edges in the same X column centered on their midpoint', () => {
    const centers = computeEdgeLaneCenters([
      { id: 'top', sourceX: 220, sourceY: 80, targetX: 350, targetY: 110 },
      { id: 'bottom', sourceX: 220, sourceY: 300, targetX: 350, targetY: 340 },
    ])

    const expectedMid = (220 + EDGE_DOT_RADIUS + (350 - EDGE_DOT_RADIUS - EDGE_TARGET_GAP)) / 2
    expect(centers.top).toBeCloseTo(expectedMid, 5)
    expect(centers.bottom).toBeCloseTo(expectedMid, 5)
  })

  it('compresses lane spacing inside tight auto-aligned node gaps without leaving bounds', () => {
    const sourceX = 220
    const targetX = 252
    const centers = computeEdgeLaneCenters([
      { id: 'a', sourceX, sourceY: 100, targetX, targetY: 60 },
      { id: 'b', sourceX, sourceY: 200, targetX, targetY: 81 },
      { id: 'c', sourceX, sourceY: 300, targetX, targetY: 102 },
    ])

    const startX = sourceX + EDGE_DOT_RADIUS
    const endX = targetX - EDGE_DOT_RADIUS - EDGE_TARGET_GAP
    expect(centers.a).toBeGreaterThanOrEqual(startX + 5 - 1e-6)
    expect(centers.c).toBeLessThanOrEqual(endX - 5 + 1e-6)
    expect(centers.b).toBeGreaterThan(centers.a)
    expect(centers.c).toBeGreaterThan(centers.b)
  })

  it('skips flat or backward edges cleanly', () => {
    const centers = computeEdgeLaneCenters([
      { id: 'flat', sourceX: 220, sourceY: 120, targetX: 350, targetY: 120 },
      { id: 'backward', sourceX: 350, sourceY: 120, targetX: 220, targetY: 200 },
    ])

    expect(centers.flat).toBeUndefined()
    expect(centers.backward).toBeUndefined()
  })
})
