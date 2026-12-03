import type { CanvasNode } from '@/types/canvas'

export type PortType =
  | 'bible'
  | 'chapter'
  | 'outline'
  | 'draft'
  | 'elements'
  | 'material'
  | 'summary'
  | 'control'
  | 'any'

/** One color per data type, ComfyUI style: type is readable from the wire. */
export const PORT_TYPE_COLORS: Record<PortType, string> = {
  bible: '#d19a2f',
  chapter: '#d6498f',
  outline: '#9b59b6',
  draft: '#2f80ed',
  elements: '#e67e22',
  material: '#159d8c',
  summary: '#c0392b',
  control: '#8e8e93',
  any: '#8e8e93',
}

export interface NodePort {
  id: string
  label: string
  type: PortType
  /** Inputs that may stay unconnected render as a hollow dot with a 可选 hint. */
  optional?: boolean
  /** Explicit color override; condition branches keep their semantic colors. */
  color?: string
}

export interface NodePorts {
  inputs: NodePort[]
  outputs: NodePort[]
}

type PortSpec = [label: string, type: PortType, optional?: boolean]

const ports = (inputs: PortSpec[], outputs: PortSpec[]): NodePorts => ({
  inputs: inputs.map(([label, type, optional], index) => ({
    id: `in-${index}`,
    label,
    type,
    ...(optional ? { optional } : {}),
  })),
  outputs: outputs.map(([label, type], index) => ({ id: `out-${index}`, label, type })),
})

/** What each step kind consumes and produces, one port per parameter. */
const STEP_PORTS: Record<string, NodePorts> = {
  plan: ports(
    [['Run', 'control'], ['Chapter state', 'chapter', true], ['Story bible', 'bible']],
    [['Chapter outline', 'outline']],
  ),
  write: ports(
    [
      ['Chapter outline', 'outline'],
      ['Story bible', 'bible'],
      ['Elements', 'elements', true],
      ['Reference', 'material', true],
    ],
    [['Chapter draft', 'draft']],
  ),
  proofread: ports([['Chapter draft', 'draft']], [['Revised draft', 'draft']]),
  polish: ports([['Revised draft', 'draft']], [['Final text', 'draft']]),
  sync: ports([['Final text', 'draft']], [['Element updates', 'elements']]),
  continue: ports([['Chapter draft', 'draft']], [['Extended draft', 'draft']]),
  humanize: ports([['Chapter draft', 'draft']], [['Final text', 'draft']]),
  summary: ports([['Chapter draft', 'draft']], [['Chapter summary', 'summary']]),
}

const KIND_PORTS: Record<string, NodePorts> = {
  chapter: ports([['Final text', 'draft']], [['Chapter', 'chapter']]),
  element: ports([], [['Element state', 'elements']]),
  knowledge: ports([], [['Library', 'material']]),
  bible: ports([], [['Story bible', 'bible']]),
  batch: ports([['Run', 'any']], [['Each chapter', 'control']]),
  condition: {
    inputs: [{ id: 'in-0', label: 'Input', type: 'any' }],
    outputs: [
      { id: 'true', label: 'Pass', type: 'control', color: '#34c759' },
      { id: 'false', label: 'Fail', type: 'control', color: '#ff9f0a' },
    ],
  },
  gate: ports([['Input', 'any']], [['Continue', 'control']]),
  custom: ports([['Context', 'any', true]], [['Material', 'material']]),
  web: ports([], [['Material', 'material']]),
}

export function nodePorts(node: Pick<CanvasNode, 'kind' | 'step' | 'config'>): NodePorts {
  if (node.kind === 'step') {
    return STEP_PORTS[node.step ?? 'plan'] ?? ports([['Input', 'any']], [['Output', 'any']])
  }
  if (node.kind === 'product') {
    return node.config?.target === 'elements'
      ? ports([['Element updates', 'elements']], [])
      : ports([['Final text', 'draft']], [])
  }
  return KIND_PORTS[node.kind] ?? ports([['Input', 'any']], [['Output', 'any']])
}

export function portColor(type: PortType): string {
  return PORT_TYPE_COLORS[type] ?? PORT_TYPE_COLORS.any
}

/** ComfyUI rule: a wire only joins ports of the same type ('any' is a wildcard). */
export function canConnectPorts(source: PortType, target: PortType): boolean {
  return source === target || source === 'any' || target === 'any'
}

export function findOutputPort(node: CanvasNode, handleId: string | null | undefined): NodePort | undefined {
  const outputs = nodePorts(node).outputs
  return outputs.find(port => port.id === handleId) ?? outputs[0]
}
