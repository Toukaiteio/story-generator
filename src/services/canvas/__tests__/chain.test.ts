import { describe, expect, it } from 'vitest'
import { ancestorStepChain, upstreamFor } from '@/services/canvas/graph'
import type { CanvasState } from '@/types/canvas'

function canvasWith(nodes: CanvasState['nodes'], edges: CanvasState['edges'] = []): CanvasState {
  return { nodes, edges, viewport: { x: 0, y: 0, zoom: 1 } }
}

const chapterNode = { id: 'ch', kind: 'chapter' as const, refId: 'c1', position: { x: 600, y: 0 } }
const step = (id: string, kind: 'plan' | 'write' | 'proofread' | 'polish' | 'sync', x: number) => ({
  id,
  kind: 'step' as const,
  step: kind,
  position: { x, y: 0 },
})

describe('upstreamFor', () => {
  it('walks the whole chain, not just direct predecessors', () => {
    const canvas = canvasWith(
      [step('plan', 'plan', 0), step('write', 'write', 200), step('proof', 'proofread', 400), chapterNode],
      [
        { id: 'e1', source: 'plan', target: 'write' },
        { id: 'e2', source: 'write', target: 'proof' },
        { id: 'e3', source: 'proof', target: 'ch' },
      ],
    )
    expect([...upstreamFor(canvas, 'ch')].sort()).toEqual(['plan', 'proof', 'write'])
  })

  it('ignores downstream nodes', () => {
    const canvas = canvasWith([chapterNode, step('next', 'polish', 800)], [
      { id: 'e1', source: 'ch', target: 'next' },
    ])
    expect(upstreamFor(canvas, 'ch').size).toBe(0)
  })
})

describe('ancestorStepChain', () => {
  it('returns steps in pipeline order regardless of insertion order', () => {
    const canvas = canvasWith(
      [step('proof', 'proofread', 400), chapterNode, step('write', 'write', 200), step('plan', 'plan', 0)],
      [
        { id: 'e1', source: 'plan', target: 'write' },
        { id: 'e2', source: 'write', target: 'proof' },
        { id: 'e3', source: 'proof', target: 'ch' },
      ],
    )
    expect(ancestorStepChain(canvas, 'ch').map(item => item.step)).toEqual(['plan', 'write', 'proofread'])
  })

  it('ignores chapter/element nodes and steps that do not reach the chapter', () => {
    const canvas = canvasWith(
      [chapterNode, step('plan', 'plan', 0), step('loose', 'polish', 200)],
      [{ id: 'e1', source: 'plan', target: 'ch' }],
    )
    expect(ancestorStepChain(canvas, 'ch').map(item => item.nodeId)).toEqual(['plan'])
  })
})
