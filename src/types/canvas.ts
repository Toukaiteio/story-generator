import type { ID } from './common'

export type CanvasNodeKind =
  | 'chapter'
  | 'element'
  | 'knowledge'
  | 'bible'
  | 'product'
  | 'step'
  | 'batch'
  | 'condition'
  | 'gate'
  | 'custom'
  | 'web'

export type CanvasProductTarget = 'chapter' | 'elements'

export type CanvasStepKind =
  | 'plan'
  | 'write'
  | 'proofread'
  | 'polish'
  | 'sync'
  | 'continue'
  | 'humanize'
  | 'summary'

export type BatchScope = 'unfinished' | 'all' | 'range'
export type ConditionTest = 'has-draft' | 'no-draft' | 'polished' | 'not-polished'

export interface CanvasNodeConfig {
  scope?: BatchScope
  /** 1-based chapter numbers for the range scope. */
  from?: number
  to?: number
  test?: ConditionTest
  title?: string
  prompt?: string
  append?: boolean
  url?: string
  /** Where a product node writes its line's result. */
  target?: CanvasProductTarget
  /** Selected direction keys for a step node; see STEP_FOCUS_PRESETS. */
  focus?: string[]
  /** One-line author instruction appended to the selected directions. */
  note?: string
}

/**
 * Canvas nodes index story data; they never copy it. `refId` points at a
 * chapter/element/knowledge id and content is read live when generation runs.
 * Configurable nodes (custom/web) keep their own output in `content`.
 */
export interface CanvasNode {
  id: ID
  kind: CanvasNodeKind
  refId?: ID
  step?: CanvasStepKind
  position: { x: number; y: number }
  config?: CanvasNodeConfig
  content?: string
}

export interface CanvasEdge {
  id: ID
  source: ID
  target: ID
  /** Port id the edge leaves from; condition branches use 'true'/'false'. */
  sourceHandle?: string
  /** Port id the edge enters on the target node. */
  targetHandle?: string
}

export interface CanvasViewport {
  x: number
  y: number
  zoom: number
}

export interface CanvasState {
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  viewport: CanvasViewport
}

export const NODE_CONTENT_LIMIT = 20000

export const CANVAS_STEP_KINDS: CanvasStepKind[] = [
  'plan', 'write', 'proofread', 'polish', 'sync', 'continue', 'humanize', 'summary',
]
