import { describe, expect, it, vi } from 'vitest'
import { useCanvasPipeline } from '../useCanvasPipeline'
import type { CanvasEdge, CanvasNode, CanvasState, CanvasStepKind } from '@/types/canvas'
import type { Chapter } from '@/types/chapter'

function chapter(index: number, content: string, status: Chapter['status'] = 'draft'): Chapter {
  return {
    id: `c${index}`,
    index,
    title: `Chapter ${index + 1}`,
    outline: {
      objective: '',
      conflict: '',
      keyEvents: [],
      characterActions: [],
      infoReveals: [],
      endingHook: '',
    },
    content,
    proofreadingIssues: [],
    contentVersions: [],
    polishedContent: status === 'polished' ? 'final' : '',
    status,
    summary: '',
    characterStateUpdates: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function node(id: string, patch: Partial<CanvasNode> = {}): CanvasNode {
  return { id, kind: 'step', position: { x: 0, y: 0 }, ...patch }
}

function edge(source: string, target: string, sourceHandle?: CanvasEdge['sourceHandle']): CanvasEdge {
  return { id: `${source}:${sourceHandle ?? 'out'}->${target}`, source, target, sourceHandle }
}

function graph(nodes: CanvasNode[], edges: CanvasEdge[]): CanvasState {
  return { nodes, edges, viewport: { x: 0, y: 0, zoom: 1 } }
}

const STEP_CHAIN: CanvasStepKind[] = ['plan', 'write', 'proofread']

function stepGraph(target: CanvasNode = node('ch', { kind: 'chapter', refId: 'c0' })): CanvasState {
  const steps = STEP_CHAIN.map((step, index) => node(`n-${step}`, { step }))
  return graph(
    [...steps, target],
    [
      ...STEP_CHAIN.slice(1).map((step, index) => edge(`n-${STEP_CHAIN[index]}`, `n-${step}`)),
      edge(`n-${STEP_CHAIN[STEP_CHAIN.length - 1]}`, target.id),
    ],
  )
}

function setup(overrides: { planAccepted?: boolean; failWrite?: boolean; chapters?: Chapter[]; canvas?: CanvasState } = {}) {
  const chapters = overrides.chapters ?? [chapter(0, ''), chapter(1, 'existing draft')]
  const calls: string[] = []
  const states: Array<[string, string]> = []
  const toasts: string[] = []
  const gates: string[] = []

  const actions = {
    plan: vi.fn(async (id: string, _auto: boolean, _instruction: string) => {
      calls.push(`plan:${id}`)
      if (overrides.planAccepted === false) return false
      const target = chapters.find(item => item.id === id)
      if (target) target.status = 'outline'
      return true
    }),
    write: vi.fn(async (id: string, _instruction: string) => {
      calls.push(`write:${id}`)
      if (overrides.failWrite) throw new Error('model down')
      const target = chapters.find(item => item.id === id)
      if (target) target.content = 'prose'
    }),
    proofread: vi.fn(async (id: string, instruction: string) => { calls.push(`proofread:${id}`); if (instruction) calls.push(`directive:${instruction}`) }),
    polish: vi.fn(async (id: string, _auto: boolean, instruction: string) => { calls.push(`polish:${id}`); if (instruction) calls.push(`directive:${instruction}`) }),
    sync: vi.fn(async (id: string, _instruction: string) => { calls.push(`sync:${id}`) }),
    continueChapter: vi.fn(async (id: string, _instruction: string) => { calls.push(`continue:${id}`) }),
    humanize: vi.fn(async (id: string, _instruction: string) => { calls.push(`humanize:${id}`) }),
    summary: vi.fn(async (id: string, _instruction: string) => { calls.push(`summary:${id}`) }),
    custom: vi.fn(async (item: CanvasNode, id: string) => { calls.push(`custom:${item.id}:${id}`) }),
    web: vi.fn(async (item: CanvasNode) => { calls.push(`web:${item.id}`) }),
  }

  const pipeline = useCanvasPipeline({
    graph: () => overrides.canvas ?? stepGraph(),
    resolveChapter: id => chapters.find(item => item.id === id),
    chaptersInOrder: () => chapters,
    actions,
    onNodeState: (nodeId, state) => { states.push([nodeId, state]) },
    onProgress: () => {},
    onToast: message => { toasts.push(message) },
    label: () => 'label',
    waitForGate: async item => { gates.push(item.id); return true },
  })

  return { pipeline, chapters, calls, states, actions, toasts, gates }
}

describe('useCanvasPipeline', () => {
  it('runs plan then write then proofread for a chapter without prose', async () => {
    const { pipeline, calls } = setup()
    await pipeline.runNode('ch')
    expect(calls).toEqual(['plan:c0', 'write:c0', 'proofread:c0'])
  })

  it('skips writing when the chapter already has prose', async () => {
    const { pipeline, calls, states } = setup({ chapters: [chapter(0, 'already written')] })
    await pipeline.runNode('ch')
    expect(calls).toEqual(['proofread:c0'])
    expect(states).toContainEqual(['n-write', 'skipped'])
  })

  it('stops the chain when the user rejects the plan', async () => {
    const { pipeline, calls, states } = setup({ planAccepted: false })
    await pipeline.runNode('ch')
    expect(calls).toEqual(['plan:c0'])
    expect(states).toContainEqual(['n-plan', 'skipped'])
  })

  it('skips planning when the chapter already owns an outline', async () => {
    const planned = chapter(0, '')
    planned.outline.objective = 'Survive the first night'
    const { pipeline, calls } = setup({ chapters: [planned] })
    await pipeline.runNode('ch')
    expect(calls).toEqual(['write:c0', 'proofread:c0'])
  })

  it('marks the failing node and halts', async () => {
    const { pipeline, states, toasts } = setup({ failWrite: true })
    await pipeline.runNode('ch')
    expect(states).toContainEqual(['n-write', 'error'])
    expect(states).not.toContainEqual(['n-proofread', 'running'])
    expect(toasts.some(message => message.includes('model down'))).toBe(true)
  })

  it('runs only the branch the condition selects', async () => {
    const canvas = graph(
      [
        node('cond', { kind: 'condition', config: { test: 'has-draft' } }),
        node('research', { kind: 'custom', config: { prompt: 'dig' } }),
        node('lookup', { kind: 'web', config: { url: 'https://example.com' } }),
        node('ch', { kind: 'chapter', refId: 'c0' }),
      ],
      [edge('cond', 'research', 'true'), edge('cond', 'lookup', 'false'), edge('research', 'ch'), edge('lookup', 'ch')],
    )
    const withDraft = setup({ chapters: [chapter(0, 'prose')], canvas })
    await withDraft.pipeline.runNode('ch')
    expect(withDraft.calls).toEqual(['custom:research:c0'])

    const withoutDraft = setup({ chapters: [chapter(0, '')], canvas })
    await withoutDraft.pipeline.runNode('ch')
    expect(withoutDraft.calls).toEqual(['web:lookup'])
  })

  it('pauses at a review gate for a single chapter', async () => {
    const canvas = graph(
      [
        node('gate', { kind: 'gate' }),
        node('n-write', { step: 'write' }),
        node('ch', { kind: 'chapter', refId: 'c0' }),
      ],
      [edge('gate', 'n-write'), edge('n-write', 'ch')],
    )
    const { pipeline, gates, calls } = setup({ canvas })
    await pipeline.runNode('ch')
    expect(gates).toEqual(['gate'])
    expect(calls).toEqual(['write:c0'])
  })

  it('batch runs every unfinished chapter with auto mode and skips polished ones', async () => {
    const chapters = [chapter(0, 'done', 'polished'), chapter(1, ''), chapter(2, 'draft')]
    const canvas = stepGraph(node('batch', { kind: 'batch', config: { scope: 'unfinished' } }))
    const { pipeline, actions, calls, gates } = setup({ chapters, canvas })
    await pipeline.runNode('batch')
    expect(gates).toEqual([])
    expect(actions.plan).toHaveBeenCalledTimes(1)
    expect(actions.plan.mock.calls[0][0]).toBe('c1')
    expect(actions.plan.mock.calls[0][1]).toBe(true)
    expect(calls).toContain('proofread:c2')
  })

  it('batch honours a chapter range', async () => {
    const chapters = [chapter(0, ''), chapter(1, ''), chapter(2, '')]
    const canvas = stepGraph(node('batch', { kind: 'batch', config: { scope: 'range', from: 2, to: 2 } }))
    const { pipeline, actions } = setup({ chapters, canvas })
    await pipeline.runNode('batch')
    expect(actions.write).toHaveBeenCalledTimes(1)
    expect(actions.write.mock.calls[0][0]).toBe('c1')
  })

  it('runs the downstream chain when the scope node sits at the head', async () => {
    const chapters = [chapter(0, '')]
    const canvas = graph(
      [
        node('scope', { kind: 'batch', config: { scope: 'unfinished' } }),
        node('n-plan', { step: 'plan' }),
        node('n-write', { step: 'write' }),
        node('prod', { kind: 'product', config: { target: 'chapter' } }),
      ],
      [edge('scope', 'n-plan'), edge('n-plan', 'n-write'), edge('n-write', 'prod')],
    )
    const { pipeline, calls } = setup({ chapters, canvas })
    await pipeline.runNode('scope')
    expect(calls).toEqual(['plan:c0', 'write:c0'])
  })

  it('forwards the configured directions to the step action', async () => {
    const canvas = graph(
      [
        node('n-proof', { step: 'proofread', config: { focus: ['continuity'], note: 'Check chapter 3 dates' } }),
        node('ch', { kind: 'chapter', refId: 'c0' }),
      ],
      [edge('n-proof', 'ch')],
    )
    const { pipeline, calls } = setup({ chapters: [chapter(0, 'prose')], canvas })
    await pipeline.runNode('ch')
    expect(calls.some(call => call.startsWith('directive:- Focus on timeline'))).toBe(true)
    expect(calls.some(call => call.includes('Check chapter 3 dates'))).toBe(true)
  })
})
