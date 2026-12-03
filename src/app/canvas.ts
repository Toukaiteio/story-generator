import { useCanvasStore } from '@/stores/canvas'

/** Port the Canvas UI reads and commands, keeping the Pinia store an engine detail. */
export function useCanvasGraph() {
  return useCanvasStore()
}

export type CanvasGraphPort = ReturnType<typeof useCanvasGraph>

export {
  batchScopeCovers,
  chainOrder,
  downstreamFor,
  emptyCanvas,
  normalizeCanvas,
  subgraphFor,
  upstreamFor,
  wouldCreateCycle,
} from '@/services/canvas/graph'
export { describeCanvasForContext } from '@/services/pipeline/canvasContext'
export { STEP_FOCUS_PRESETS, stepDirective, stepFocusSummary } from '@/services/canvas/stepFocus'
export { stepInstructionBlock, workflowPositionBlock } from '@/services/agent/promptBlocks'
export {
  PORT_TYPE_COLORS,
  nodePorts,
  portColor,
  canConnectPorts,
  findOutputPort,
} from '@/services/canvas/ports'
export type {
  PortType,
  NodePort,
  NodePorts,
} from '@/services/canvas/ports'
export {
  EDGE_DOT_RADIUS,
  EDGE_TARGET_GAP,
  computeEdgeLaneCenters,
} from '@/services/canvas/edgeLanes'
export type {
  EdgeLaneInput,
  EdgeLaneOptions,
} from '@/services/canvas/edgeLanes'
export type {
  CanvasEdge,
  CanvasNode,
  CanvasNodeKind,
  CanvasState,
  CanvasStepKind,
} from '@/types/canvas'
