import { describe, expect, it } from 'vitest'
import {
  addEdge,
  chainOrder,
  emptyCanvas,
  normalizeCanvas,
  removeNode,
  subgraphFor,
  wouldCreateCycle,
} from '@/services/canvas/graph'
import type { CanvasState } from '@/types/canvas'

function canvasWith(nodes: CanvasState['nodes'], edges: CanvasState['edges'] = []): CanvasState {
  return { nodes, edges, viewport: { x: 0, y: 0, zoom: 1 } }
}

const chapterNode = (id: string, y = 0) => ({ id, kind: 'chapter' as const, refId: `ch-${id}`, position: { x: 0, y } })
const stepNode = (id: string, step: 'plan' | 'write' = 'plan', y = 0) => ({ id, kind: 'step' as const, step, position: { x: 200, y } })

describe('normalizeCanvas', () => {
  it('returns an empty canvas for missing or invalid input', () => {
    expect(normalizeCanvas(undefined)).toEqual(emptyCanvas())
    expect(normalizeCanvas('nope')).toEqual(emptyCanvas())
    expect(normalizeCanvas({ nodes: [{ id: 'a', kind: 'chapter' }], edges: [] })).toEqual(emptyCanvas())
  })

  it('keeps valid nodes and drops step nodes without a known step', () => {
    const canvas = normalizeCanvas({
      nodes: [
        chapterNode('a'),
        { id: 'b', kind: 'step', step: 'nonsense', position: { x: 0, y: 0 } },
        stepNode('c', 'write'),
      ],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
    })
    expect(canvas.nodes.map(node => node.id)).toEqual(['a', 'c'])
  })

  it('drops duplicate ids, self edges, duplicate pairs, and edges to missing nodes', () => {
    const canvas = normalizeCanvas({
      nodes: [chapterNode('a'), chapterNode('a'), stepNode('s')],
      edges: [
        { id: 'e1', source: 's', target: 'a' },
        { id: 'e2', source: 's', target: 'a' },
        { id: 'e3', source: 'a', target: 'a' },
        { id: 'e4', source: 'a', target: 'ghost' },
      ],
      viewport: { x: 0, y: 0, zoom: 1 },
    })
    expect(canvas.nodes).toHaveLength(2)
    expect(canvas.edges).toHaveLength(1)
    expect(canvas.edges[0]).toMatchObject({ source: 's', target: 'a' })
  })

  it('clamps zoom into the supported range', () => {
    expect(normalizeCanvas({ nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 12 } }).viewport.zoom).toBe(2.5)
    expect(normalizeCanvas({ nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 0.01 } }).viewport.zoom).toBe(0.25)
  })
})

describe('cycle guard', () => {
  it('rejects a self connection', () => {
    const canvas = canvasWith([chapterNode('a')])
    expect(wouldCreateCycle(canvas, 'a', 'a')).toBe(true)
  })

  it('rejects a connection that closes a longer loop', () => {
    const canvas = canvasWith([stepNode('s1'), stepNode('s2'), chapterNode('a')], [
      { id: 'e1', source: 's1', target: 's2' },
      { id: 'e2', source: 's2', target: 'a' },
    ])
    expect(wouldCreateCycle(canvas, 'a', 's1')).toBe(true)
  })

  it('allows an acyclic connection', () => {
    const canvas = canvasWith([stepNode('s1'), chapterNode('a')])
    expect(wouldCreateCycle(canvas, 's1', 'a')).toBe(false)
    expect(addEdge(canvas, 's1', 'a').edges).toHaveLength(1)
  })

  it('does not duplicate an existing edge', () => {
    const canvas = canvasWith([stepNode('s1'), chapterNode('a')], [
      { id: 'e1', source: 's1', target: 'a' },
    ])
    expect(addEdge(canvas, 's1', 'a')).toBe(canvas)
  })
})

describe('chainOrder', () => {
  it('orders nodes topologically with id tiebreaks', () => {
    const canvas = canvasWith([chapterNode('c'), stepNode('b', 'write'), stepNode('a')], [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'c' },
    ])
    expect(chainOrder(canvas).map(node => node.id)).toEqual(['a', 'b', 'c'])
  })

  it('includes disconnected nodes without losing them', () => {
    const canvas = canvasWith([chapterNode('z'), chapterNode('a')])
    expect(chainOrder(canvas).map(node => node.id).sort()).toEqual(['a', 'z'])
  })
})

describe('removeNode', () => {
  it('cascades connected edges', () => {
    const canvas = canvasWith([stepNode('s'), chapterNode('a'), chapterNode('b')], [
      { id: 'e1', source: 's', target: 'a' },
      { id: 'e2', source: 'a', target: 'b' },
    ])
    const next = removeNode(canvas, 'a')
    expect(next.nodes.map(node => node.id)).toEqual(['s', 'b'])
    expect(next.edges).toEqual([])
  })
})

describe('subgraphFor', () => {
  it('collects both directions within the depth limit', () => {
    const canvas = canvasWith(
      [chapterNode('a'), stepNode('b'), chapterNode('c'), chapterNode('d')],
      [
        { id: 'e1', source: 'b', target: 'a' },
        { id: 'e2', source: 'a', target: 'c' },
        { id: 'e3', source: 'c', target: 'd' },
      ],
    )
    expect([...subgraphFor(canvas, 'a', 1)].sort()).toEqual(['a', 'b', 'c'])
    expect([...subgraphFor(canvas, 'a', 2)].sort()).toEqual(['a', 'b', 'c', 'd'])
  })
})
