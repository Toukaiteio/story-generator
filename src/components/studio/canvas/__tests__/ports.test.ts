import { describe, expect, it } from 'vitest'
import { canConnectPorts, nodePorts, portColor } from '../ports'
import type { CanvasNodeKind, CanvasStepKind } from '@/types/canvas'

describe('nodePorts', () => {
  it('gives every step one port per parameter and one per output', () => {
    const plan = nodePorts({ kind: 'step', step: 'plan' })
    expect(plan.inputs.map(port => port.label)).toEqual(['Run', 'Chapter state', 'Story bible'])
    expect(plan.outputs.map(port => port.type)).toEqual(['outline'])

    const write = nodePorts({ kind: 'step', step: 'write' })
    expect(write.inputs.map(port => port.type)).toEqual(['outline', 'bible', 'elements', 'material'])
    expect(write.outputs.map(port => port.type)).toEqual(['draft'])
  })

  it('marks optional inputs so the UI can distinguish them', () => {
    const write = nodePorts({ kind: 'step', step: 'write' })
    const required = write.inputs.filter(port => !port.optional).map(port => port.label)
    expect(required).toEqual(['Chapter outline', 'Story bible'])
    expect(write.inputs.filter(port => port.optional).map(port => port.label)).toEqual(['Elements', 'Reference'])
  })

  it('keeps condition branches on their semantic ids and colors', () => {
    const condition = nodePorts({ kind: 'condition' })
    expect(condition.outputs.map(port => port.id)).toEqual(['true', 'false'])
    expect(condition.outputs[0].color).not.toBe(condition.outputs[1].color)
  })

  it('matches product nodes to their declared target', () => {
    expect(nodePorts({ kind: 'product', config: { target: 'elements' } }).inputs[0].type).toBe('elements')
    expect(nodePorts({ kind: 'product', config: { target: 'chapter' } }).inputs[0].type).toBe('draft')
    expect(nodePorts({ kind: 'product', config: { target: 'chapter' } }).outputs).toEqual([])
  })

  it('has a provider node for every concrete input type', () => {
    const kinds: CanvasNodeKind[] = ['chapter', 'element', 'knowledge', 'bible', 'product', 'batch', 'condition', 'gate', 'custom', 'web']
    const steps: CanvasStepKind[] = ['plan', 'write', 'proofread', 'polish', 'sync', 'continue', 'humanize', 'summary']
    const provided = new Set<string>()
    for (const kind of kinds) for (const port of nodePorts({ kind }).outputs) provided.add(port.type)
    for (const step of steps) for (const port of nodePorts({ kind: 'step', step }).outputs) provided.add(port.type)
    for (const kind of kinds) {
      if (kind === 'product') continue
      for (const port of nodePorts({ kind }).inputs) {
        if (port.type === 'any') continue
        expect(provided.has(port.type), `input "${port.label}" (${port.type}) has no provider`).toBe(true)
      }
    }
    for (const step of steps) {
      for (const port of nodePorts({ kind: 'step', step }).inputs) {
        if (port.type === 'any') continue
        expect(provided.has(port.type), `input "${port.label}" (${port.type}) has no provider`).toBe(true)
      }
    }
  })
})

describe('canConnectPorts', () => {
  it('rejects different concrete types', () => {
    expect(canConnectPorts('outline', 'draft')).toBe(false)
    expect(canConnectPorts('elements', 'draft')).toBe(false)
  })

  it('accepts equal types and any wildcards', () => {
    expect(canConnectPorts('draft', 'draft')).toBe(true)
    expect(canConnectPorts('any', 'elements')).toBe(true)
    expect(canConnectPorts('control', 'any')).toBe(true)
  })
})

describe('portColor', () => {
  it('gives each type a distinct color', () => {
    const types = ['bible', 'chapter', 'outline', 'draft', 'elements', 'material', 'summary', 'control'] as const
    const colors = types.map(portColor)
    expect(new Set(colors).size).toBe(types.length)
  })
})
