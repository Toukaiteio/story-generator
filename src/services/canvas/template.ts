import type { CanvasNodeConfig, CanvasState, CanvasNode } from '@/types/canvas'
import type { StoryProject } from '@/types/project'
import { nodePorts } from './ports'

const STEP_PITCH = 252
const ROW_GAP = 190
const TEMPLATE_STEPS = ['plan', 'write', 'proofread', 'polish'] as const

function portId(node: CanvasNode, label: string, direction: 'in' | 'out'): string {
  const ports = direction === 'in' ? nodePorts(node).inputs : nodePorts(node).outputs
  const port = ports.find(item => item.label === label)
  if (!port) throw new Error(`Missing ${direction} port "${label}" on ${node.id}`)
  return port.id
}

function link(nodes: CanvasNode[], source: string, out: string, target: string, input: string) {
  const sourceNode = nodes.find(node => node.id === source)
  const targetNode = nodes.find(node => node.id === target)
  if (!sourceNode || !targetNode) throw new Error('Unknown template node')
  return {
    id: `template-edge-${source}-${target}-${input}`,
    source,
    target,
    sourceHandle: portId(sourceNode, out, 'out'),
    targetHandle: portId(targetNode, input, 'in'),
  }
}

/**
 * The default production line is a typed data flow: every wire enters the port
 * that names exactly what it carries, so the graph is valid under the port
 * type rules without any auto-attachment.
 */
export function buildDefaultTemplate(project: StoryProject): CanvasState {
  const firstChapterId = project.chapters[0]?.id
  const nodes: CanvasState['nodes'] = [
    { id: 'template-scope', kind: 'batch', config: { scope: 'unfinished' }, position: { x: 0, y: 0 } },
    { id: 'template-bible', kind: 'bible', position: { x: 0, y: ROW_GAP } },
  ]
  if (firstChapterId) {
    nodes.push({ id: 'template-chapter', kind: 'chapter', refId: firstChapterId, position: { x: 0, y: 2 * ROW_GAP } })
  }

  TEMPLATE_STEPS.forEach((step, index) => {
    nodes.push({
      id: `template-step-${step}`,
      kind: 'step',
      step,
      position: { x: (index + 1) * STEP_PITCH, y: 0 },
    })
  })

  nodes.push(
    { id: 'template-product-chapter', kind: 'product', config: { target: 'chapter' }, position: { x: 5 * STEP_PITCH, y: 0 } },
    { id: 'template-step-sync', kind: 'step', step: 'sync', position: { x: 5 * STEP_PITCH, y: ROW_GAP } },
    { id: 'template-product-elements', kind: 'product', config: { target: 'elements' }, position: { x: 6 * STEP_PITCH, y: ROW_GAP } },
  )

  const edges: CanvasState['edges'] = [
    link(nodes, 'template-scope', 'Each chapter', 'template-step-plan', 'Run'),
    link(nodes, 'template-bible', 'Story bible', 'template-step-plan', 'Story bible'),
    link(nodes, 'template-bible', 'Story bible', 'template-step-write', 'Story bible'),
    link(nodes, 'template-step-plan', 'Chapter outline', 'template-step-write', 'Chapter outline'),
  ]
  if (firstChapterId) {
    edges.push(link(nodes, 'template-chapter', 'Chapter', 'template-step-plan', 'Chapter state'))
  }
  edges.push(
    link(nodes, 'template-step-write', 'Chapter draft', 'template-step-proofread', 'Chapter draft'),
    link(nodes, 'template-step-proofread', 'Revised draft', 'template-step-polish', 'Revised draft'),
    link(nodes, 'template-step-polish', 'Final text', 'template-product-chapter', 'Final text'),
    link(nodes, 'template-step-polish', 'Final text', 'template-step-sync', 'Final text'),
    link(nodes, 'template-step-sync', 'Element updates', 'template-product-elements', 'Element updates'),
  )

  return { nodes, edges, viewport: { x: 0, y: 0, zoom: 1 } }
}

function isTemplateNode(node: CanvasNode): boolean {
  return node.id.startsWith('template-') && !node.content?.trim()
}

/** Untouched copies of any shipped default template, keyed by node layout. */
function templateVersion(canvas: CanvasState): string | null {
  if (canvas.edges.some(edge => !edge.id.startsWith('template-edge-'))) return null
  if (!canvas.nodes.every(isTemplateNode)) return null

  const steps = canvas.nodes.filter(node => node.kind === 'step')
  if (steps.length !== 5 || !steps.every(node => node.id.startsWith('template-step-'))) return null
  const kinds = steps.map(node => node.step)
  if (!['plan', 'write', 'proofread', 'polish', 'sync'].every(step => kinds.includes(step as any))) return null

  const others = canvas.nodes.filter(node => node.kind !== 'step')
  const ids = others.map(node => node.id).sort().join(',')
  if (ids === 'template-chapter' && others[0].kind === 'chapter') return 'v1'
  if (ids === 'template-batch' && others[0].kind === 'batch'
    && (others[0].config?.scope ?? 'unfinished') === 'unfinished') return 'v2'
  const dataFlow = 'template-bible,template-product-chapter,template-product-elements,template-scope'
  const dataFlowWithChapter = 'template-bible,template-chapter,template-product-chapter,template-product-elements,template-scope'
  if (ids === dataFlow || ids === dataFlowWithChapter) {
    return canvas.edges.every(edge => edge.sourceHandle && edge.targetHandle) ? 'v4' : 'v3'
  }
  return null
}

/**
 * v1/v2 (operation chains) and v3 (untyped data flow) are upgraded in place;
 * v4 is current, and hand-edited canvases are left alone.
 */
export function isLegacyDefaultTemplate(canvas: CanvasState | undefined): boolean {
  if (!canvas?.nodes.length) return false
  const version = templateVersion(canvas)
  return version !== null && version !== 'v4'
}

/** Fresh layout, but a customized step direction or batch scope survives the upgrade. */
function carryConfigs(from: CanvasState, to: CanvasState): CanvasState {
  const stepConfigs = new Map<string, CanvasNodeConfig>()
  let batchConfig: CanvasNodeConfig | undefined
  for (const node of from.nodes) {
    if (node.kind === 'step' && node.step && node.config) stepConfigs.set(node.step, node.config)
    if (node.kind === 'batch' && node.config) batchConfig = node.config
  }
  const nodes = to.nodes.map(node => {
    const config = node.kind === 'step' && node.step
      ? stepConfigs.get(node.step)
      : node.kind === 'batch' ? batchConfig : undefined
    return config ? { ...node, config } : node
  })
  return { ...to, nodes }
}

/** Returns the current template when the canvas is an untouched older one. */
export function upgradeLegacyTemplate(project: StoryProject, canvas: CanvasState | undefined): CanvasState | null {
  if (!canvas || !isLegacyDefaultTemplate(canvas)) return null
  return carryConfigs(canvas, buildDefaultTemplate(project))
}
