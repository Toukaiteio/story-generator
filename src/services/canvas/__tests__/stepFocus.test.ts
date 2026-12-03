import { describe, expect, it } from 'vitest'
import { normalizeCanvas } from '@/services/canvas/graph'
import { STEP_FOCUS_PRESETS, stepDirective, stepFocusSummary } from '@/services/canvas/stepFocus'
import type { CanvasState } from '@/types/canvas'

function canvasWithConfig(config: unknown): CanvasState {
  return normalizeCanvas({
    nodes: [{ id: 'p', kind: 'step', step: 'proofread', position: { x: 0, y: 0 }, config }],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  })
}

const tr = (key: string) => key

describe('stepDirective', () => {
  it('returns an empty string for unconfigured nodes', () => {
    expect(stepDirective('proofread', undefined)).toBe('')
    expect(stepDirective('proofread', {})).toBe('')
    expect(stepDirective(undefined, { focus: ['grammar'] })).toBe('')
  })

  it('compiles selected directions and the author note in order', () => {
    const text = stepDirective('proofread', {
      focus: ['continuity', 'character'],
      note: 'Also check the letter dates in chapter 3.',
    })
    expect(text).toBe([
      `- ${STEP_FOCUS_PRESETS.proofread![1].directive}`,
      `- ${STEP_FOCUS_PRESETS.proofread![2].directive}`,
      '- Also check the letter dates in chapter 3.',
    ].join('\n'))
  })

  it('ignores unknown focus keys and blank notes', () => {
    expect(stepDirective('write', { focus: ['bogus'], note: '   ' })).toBe('')
  })
})

describe('normalizeCanvas step config', () => {
  it('keeps focus and note across a save/load round trip', () => {
    const canvas = canvasWithConfig({ focus: ['grammar', 'continuity', 'grammar'], note: '  重点查时间线  ' })
    expect(canvas.nodes[0].config).toEqual({ focus: ['grammar', 'continuity'], note: '重点查时间线' })
  })

  it('drops unrelated keys and clamps the note', () => {
    const canvas = canvasWithConfig({ focus: ['', '  ', 'grammar'], note: 'x'.repeat(300), bogus: true })
    expect(canvas.nodes[0].config?.focus).toEqual(['grammar'])
    expect(canvas.nodes[0].config?.note).toHaveLength(240)
    expect(canvas.nodes[0].config).not.toHaveProperty('bogus')
  })

  it('limits the number of selected directions', () => {
    const canvas = canvasWithConfig({ focus: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] })
    expect(canvas.nodes[0].config?.focus).toHaveLength(6)
  })

  it('lists the configured directions as readable labels', () => {
    expect(stepFocusSummary('proofread', { focus: ['grammar', 'bogus'], note: '  Check dates  ' }, tr))
      .toEqual(['Typos and grammar', 'Check dates'])
  })
})
