import { describe, expect, it } from 'vitest'
import { computeNodeSnap, tidyChainLayout } from '../alignment'

describe('computeNodeSnap', () => {
  const neighbors = [
    { id: 'a', x: 0, y: 100, line: 21 },
    { id: 'b', x: 300, y: 220, line: 21 },
  ]

  it('snaps the handle line to the closest connected node', () => {
    const snap = computeNodeSnap({ id: 'n', x: 240, y: 110 }, 21, neighbors, 12, 228)
    expect(snap.y).toBe(100) // a handle line 121 − own offset 21
    expect(snap.guideY).toBe(121)
  })

  it('snaps x to column alignment or chain spacing, whichever is closer', () => {
    const snap = computeNodeSnap({ id: 'n', x: 292, y: 121 }, 21, neighbors, 12, 228)
    expect(snap.x).toBe(300) // column alignment with b
    expect(snap.guideX).toBe(300)

    const chained = computeNodeSnap({ id: 'n', x: 234, y: 121 }, 21, neighbors, 12, 228)
    expect(chained.x).toBe(228) // a.x + 228 chain spacing
  })

  it('returns nulls when nothing is within the threshold', () => {
    const snap = computeNodeSnap({ id: 'n', x: 500, y: 400 }, 21, neighbors, 12, 228)
    expect(snap.x).toBeNull()
    expect(snap.y).toBeNull()
    expect(snap.guideX).toBeNull()
    expect(snap.guideY).toBeNull()
  })

  it('aligns cards whose connection offsets differ', () => {
    const tall = [{ id: 'chapter', x: 300, y: 60, line: 57 }]
    const snap = computeNodeSnap({ id: 'n', x: 60, y: 100 }, 21, tall, 12, 228)
    expect(snap.y).toBe(96) // chapter handle line 117 − own offset 21
  })

  it('snaps top, bottom, and vertical center edges across unconnected nodes of different heights', () => {
    const ref = [{ id: 'tall', x: 300, y: 100, line: 40, width: 220, height: 160, connected: false }]
    const me = { id: 'short', width: 220, height: 80 }

    // Top-to-top alignment (100 vs 106)
    const topSnap = computeNodeSnap({ ...me, x: 0, y: 106 }, 20, ref, 12, 252)
    expect(topSnap.y).toBe(100)
    expect(topSnap.guideY).toBe(100)

    // Bottom-to-bottom alignment (ref bottom 260 => short.y = 180)
    const bottomSnap = computeNodeSnap({ ...me, x: 0, y: 173 }, 20, ref, 12, 252)
    expect(bottomSnap.y).toBe(180)
    expect(bottomSnap.guideY).toBe(260)

    // Vertical center alignment (ref center 180 => short.y = 140)
    const centerYSnap = computeNodeSnap({ ...me, x: 0, y: 135 }, 20, ref, 12, 252)
    expect(centerYSnap.y).toBe(140)
    expect(centerYSnap.guideY).toBe(180)

    // Top-to-bottom adjacency (ref bottom 260 => short.y = 260)
    const belowSnap = computeNodeSnap({ ...me, x: 0, y: 266 }, 20, ref, 12, 252)
    expect(belowSnap.y).toBe(260)
    expect(belowSnap.guideY).toBe(260)

    // Bottom-to-top adjacency (ref top 100 => short.y = 20)
    const aboveSnap = computeNodeSnap({ ...me, x: 0, y: 14 }, 20, ref, 12, 252)
    expect(aboveSnap.y).toBe(20)
    expect(aboveSnap.guideY).toBe(100)
  })

  it('snaps left, right, horizontal center, and opposing side edges across nodes of different widths', () => {
    const ref = [{ id: 'wide', x: 200, y: 100, line: 20, width: 300, height: 80, connected: false }]
    const me = { id: 'narrow', width: 200, height: 80 }

    // Left-to-left alignment (200)
    const leftSnap = computeNodeSnap({ ...me, x: 207, y: 400 }, 20, ref, 12, 252)
    expect(leftSnap.x).toBe(200)
    expect(leftSnap.guideX).toBe(200)

    // Right-to-right alignment (ref right 500 => narrow.x = 300)
    const rightSnap = computeNodeSnap({ ...me, x: 294, y: 400 }, 20, ref, 12, 252)
    expect(rightSnap.x).toBe(300)
    expect(rightSnap.guideX).toBe(500)

    // Horizontal center alignment (ref center 350 => narrow.x = 250)
    const centerXSnap = computeNodeSnap({ ...me, x: 256, y: 400 }, 20, ref, 12, 252)
    expect(centerXSnap.x).toBe(250)
    expect(centerXSnap.guideX).toBe(350)

    // Left-to-right adjacency (ref right 500 => narrow.x = 500)
    const rightSideSnap = computeNodeSnap({ ...me, x: 493, y: 400 }, 20, ref, 12, 252)
    expect(rightSideSnap.x).toBe(500)
    expect(rightSideSnap.guideX).toBe(500)

    // Right-to-left adjacency (ref left 200 => narrow.x = 0)
    const leftSideSnap = computeNodeSnap({ ...me, x: 7, y: 400 }, 20, ref, 12, 252)
    expect(leftSideSnap.x).toBe(0)
    expect(leftSideSnap.guideX).toBe(200)
  })

  it('does not apply handle-line or chain-spacing snaps to unconnected nodes', () => {
    const unconnected = [{ id: 'other', x: 0, y: 100, line: 50, width: 220, height: 100, connected: false }]
    // Handle line would be 150 - 20 = 130 (distance 4), top/center/bottom are all far from 134.
    const snap = computeNodeSnap({ id: 'n', x: 256, y: 134, width: 220, height: 100 }, 20, unconnected, 12, 252)
    expect(snap.x).toBeNull()
    expect(snap.y).toBeNull()
  })

  it('shows both left and right vertical guides when equal-width nodes align', () => {
    const ref = [{ id: 'a', x: 100, y: 80, line: 21, width: 220, height: 120, connected: false }]
    const snap = computeNodeSnap({ id: 'b', x: 105, y: 260, width: 220, height: 80 }, 21, ref, 12, 252)
    expect(snap.x).toBe(100)
    expect(snap.guidesX).toEqual([100, 320])
  })
})

describe('tidyChainLayout', () => {
  const line = 21
  const nodes = [
    { id: 'plan', x: 0, y: 40, line },
    { id: 'write', x: 240, y: -72, line },
    { id: 'proof', x: 456, y: 30, line },
    { id: 'batch', x: 660, y: 30, line },
  ]
  const edges = [
    { source: 'plan', target: 'write' },
    { source: 'write', target: 'proof' },
    { source: 'proof', target: 'batch' },
  ]
  const order = ['plan', 'write', 'proof', 'batch']

  it('pulls every chain node onto the head node handle line and enforces spacing', () => {
    const tidy = tidyChainLayout(nodes, edges, order, 228)
    expect(tidy.get('plan')).toEqual({ x: 0, y: 40 })
    expect(tidy.get('write')).toEqual({ x: 240, y: 40 })
    expect(tidy.get('proof')).toEqual({ x: 468, y: 40 }) // pushed right of write
    expect(tidy.get('batch')).toEqual({ x: 696, y: 40 })
  })

  it('keeps wider user spacing instead of compressing it', () => {
    const wide = nodes.map(n => ({ ...n, x: n.x * 2 }))
    const tidy = tidyChainLayout(wide, edges, order, 228)
    expect(tidy.get('write')!.x).toBe(480) // 2× spacing preserved
  })

  it('spreads branch targets that would stack on the same slot', () => {
    const branchNodes = [
      { id: 'cond', x: 0, y: 0, line },
      { id: 'a', x: 240, y: 300, line },
      { id: 'b', x: 240, y: 400, line },
    ]
    const branchEdges = [
      { source: 'cond', target: 'a' },
      { source: 'cond', target: 'b' },
    ]
    const tidy = tidyChainLayout(branchNodes, branchEdges, ['cond', 'a', 'b'], 228)
    expect(tidy.get('a')).toEqual({ x: 240, y: 0 }) // node.x 240 ≥ spacing, kept
    expect(tidy.get('b')!.y).toBe(120) // shifted below the occupied slot
    expect(tidy.get('b')!.x).toBe(240)
  })

  it('leaves head nodes untouched', () => {
    const tidy = tidyChainLayout([nodes[0]], [], ['plan'], 228)
    expect(tidy.get('plan')).toEqual({ x: 0, y: 40 })
  })
})
