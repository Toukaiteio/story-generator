import { ref } from 'vue'
import { batchScopeCovers, chainOrder, downstreamFor, stepDirective, upstreamFor } from '@/app/canvas'
import type { CanvasNode, CanvasState } from '@/types/canvas'
import type { CanvasNodeRunState } from '@/stores/canvas'
import type { Chapter } from '@/types/chapter'

export interface CanvasPipelineActions {
  plan: (chapterId: string, auto: boolean, instruction: string) => Promise<boolean>
  write: (chapterId: string, instruction: string) => Promise<void>
  proofread: (chapterId: string, instruction: string) => Promise<void>
  polish: (chapterId: string, auto: boolean, instruction: string) => Promise<void>
  sync: (chapterId: string, instruction: string) => Promise<void>
  continueChapter: (chapterId: string, instruction: string) => Promise<void>
  humanize: (chapterId: string, instruction: string) => Promise<void>
  summary: (chapterId: string, instruction: string) => Promise<void>
  custom: (node: CanvasNode, chapterId: string) => Promise<void>
  web: (node: CanvasNode) => Promise<void>
}

export interface CanvasPipelineOptions {
  graph: () => CanvasState
  resolveChapter: (chapterId: string) => Chapter | undefined
  chaptersInOrder: () => Chapter[]
  actions: CanvasPipelineActions
  onNodeState: (nodeId: string, state: CanvasNodeRunState) => void
  onProgress: (label: string | null) => void
  onToast: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void
  label: (chapter: Chapter, position: number, total: number) => string
  /** Resolves false when the user stops at a review gate. */
  waitForGate: (node: CanvasNode) => Promise<boolean>
}

interface StepOutcome {
  state: CanvasNodeRunState
  /** Ends this chapter's chain: a rejected plan must not fall through to Write. */
  halt?: boolean
}

/**
 * Executes the canvas graph left to right. Steps, conditions, gates, custom AI
 * and web nodes all run in topological order; a condition blocks the branch
 * that did not match, and anything downstream of a blocked branch is skipped.
 * A chapter node runs once; a batch node runs the same graph for each chapter
 * in its scope.
 */
export function useCanvasPipeline(options: CanvasPipelineOptions) {
  const running = ref(false)
  let stopRequested = false

  function batchChapters(node: CanvasNode): Chapter[] {
    return options.chaptersInOrder().filter(chapter => batchScopeCovers(node, chapter))
  }

  function evaluateCondition(node: CanvasNode, chapter: Chapter): boolean {
    const test = node.config?.test ?? 'has-draft'
    const hasDraft = chapter.content.trim().length > 0
    switch (test) {
      case 'has-draft': return hasDraft
      case 'no-draft': return !hasDraft
      case 'polished': return chapter.status === 'polished'
      default: return chapter.status !== 'polished'
    }
  }

  async function executeStep(node: CanvasNode, chapter: Chapter, auto: boolean): Promise<StepOutcome> {
    const fresh = options.resolveChapter(chapter.id)
    if (!fresh) return { state: 'skipped', halt: true }
    const hasDraft = fresh.content.trim().length > 0
    const instruction = stepDirective(node.step, node.config)
    try {
      switch (node.step) {
        case 'plan':
          if (hasDraft || fresh.outline.objective.trim()) return { state: 'skipped' }
          return (await options.actions.plan(fresh.id, auto, instruction))
            ? { state: 'done' }
            : { state: 'skipped', halt: true }
        case 'write':
          if (hasDraft) return { state: 'skipped' }
          await options.actions.write(fresh.id, instruction)
          return { state: 'done' }
        case 'proofread':
          if (!hasDraft) return { state: 'skipped' }
          await options.actions.proofread(fresh.id, instruction)
          return { state: 'done' }
        case 'polish':
          if (!hasDraft) return { state: 'skipped' }
          await options.actions.polish(fresh.id, auto, instruction)
          return { state: 'done' }
        case 'sync':
          if (!hasDraft) return { state: 'skipped' }
          await options.actions.sync(fresh.id, instruction)
          return { state: 'done' }
        case 'continue':
          if (!hasDraft) return { state: 'skipped' }
          await options.actions.continueChapter(fresh.id, instruction)
          return { state: 'done' }
        case 'humanize':
          if (!hasDraft) return { state: 'skipped' }
          await options.actions.humanize(fresh.id, instruction)
          return { state: 'done' }
        case 'summary':
          if (!hasDraft) return { state: 'skipped' }
          await options.actions.summary(fresh.id, instruction)
          return { state: 'done' }
        default:
          return { state: 'skipped' }
      }
    } catch (error: any) {
      options.onToast(error?.message || 'Workflow step failed', 'error')
      return { state: 'error', halt: true }
    }
  }

  async function runGraph(targetId: string, chapter: Chapter, auto: boolean, direction: 'upstream' | 'downstream' = 'upstream'): Promise<boolean> {
    const canvas = options.graph()
    const reachable = direction === 'downstream'
      ? downstreamFor(canvas, targetId)
      : upstreamFor(canvas, targetId)
    reachable.add(targetId)
    const nodes = canvas.nodes.filter(node => reachable.has(node.id))
    const edges = canvas.edges.filter(edge => reachable.has(edge.source) && reachable.has(edge.target))
    const order = chainOrder({ nodes, edges, viewport: canvas.viewport })
    const blockedEdges = new Set<string>()
    // Nodes whose output may feed downstream work. A step skipped because it
    // had nothing to do (already drafted, already outlined) stays live; a node
    // on a rejected condition branch does not.
    const liveOut = new Set<string>()
    // A scope node at the head of the line enables the chain it drives.
    if (direction === 'downstream') liveOut.add(targetId)

    for (const node of order) {
      if (stopRequested) return false
      if (node.id === targetId) continue
      const incoming = edges.filter(edge => edge.target === node.id)
      const live = incoming.filter(edge => !blockedEdges.has(edge.id) && liveOut.has(edge.source))
      if (incoming.length && !live.length) {
        options.onNodeState(node.id, 'skipped')
        continue
      }

      if (node.kind === 'chapter' || node.kind === 'element' || node.kind === 'knowledge' || node.kind === 'bible' || node.kind === 'product') {
        liveOut.add(node.id)
        continue
      }

      if (node.kind === 'condition') {
        const pass = evaluateCondition(node, chapter)
        liveOut.add(node.id)
        options.onNodeState(node.id, 'done')
        for (const edge of edges) {
          if (edge.source !== node.id) continue
          const branch = edge.sourceHandle === 'false' ? 'false' : 'true'
          if (pass === (branch === 'true')) continue
          blockedEdges.add(edge.id)
        }
        continue
      }

      if (node.kind === 'gate') {
        if (!auto) {
          const continueRun = await options.waitForGate(node)
          if (!continueRun) {
            stopRequested = true
            return false
          }
        }
        liveOut.add(node.id)
        options.onNodeState(node.id, 'done')
        continue
      }

      options.onNodeState(node.id, 'running')
      if (node.kind === 'custom' || node.kind === 'web') {
        try {
          if (node.kind === 'custom') await options.actions.custom(node, chapter.id)
          else await options.actions.web(node)
          liveOut.add(node.id)
          options.onNodeState(node.id, 'done')
        } catch (error: any) {
          options.onNodeState(node.id, 'error')
          options.onToast(error?.message || 'Node failed', 'error')
          return false
        }
        continue
      }

      if (node.kind === 'step') {
        const outcome = await executeStep(node, chapter, auto)
        if (outcome.state !== 'error') liveOut.add(node.id)
        options.onNodeState(node.id, outcome.state)
        if (outcome.halt) return false
      }
    }

    options.onNodeState(targetId, 'done')
    return true
  }

  async function runNode(targetNodeId: string): Promise<boolean> {
    if (running.value) return false
    const canvas = options.graph()
    const target = canvas.nodes.find(node => node.id === targetNodeId)
    if (!target) return false

    if (target.kind === 'chapter') {
      const chapter = target.refId ? options.resolveChapter(target.refId) : undefined
      if (!chapter) {
        options.onToast('Chapter not found', 'info')
        return false
      }
      if (!upstreamFor(canvas, target.id).size) {
        options.onToast('Connect steps to this chapter first', 'info')
        return false
      }
      running.value = true
      stopRequested = false
      try {
        options.onProgress(options.label(chapter, chapter.index + 1, 1))
        return await runGraph(target.id, chapter, false)
      } finally {
        running.value = false
        options.onProgress(null)
      }
    }

    if (target.kind === 'batch') {
      const chapters = batchChapters(target)
      const total = chapters.length
      // A scope node at the head of the line drives its downstream chain; a
      // scope node at the tail keeps the original upstream-chain behaviour.
      const direction = downstreamFor(canvas, target.id).size ? 'downstream' : 'upstream'
      const wired = direction === 'downstream'
        ? downstreamFor(canvas, target.id).size
        : upstreamFor(canvas, target.id).size
      if (!total) {
        options.onToast('Nothing left to write', 'info')
        return false
      }
      if (!wired) {
        options.onToast('Drag steps onto the canvas first', 'info')
        return false
      }
      running.value = true
      stopRequested = false
      let halted = false
      try {
        for (let index = 0; index < chapters.length; index++) {
          if (stopRequested) break
          const chapter = chapters[index]
          options.onProgress(options.label(chapter, index + 1, total))
          const ok = await runGraph(target.id, chapter, true, direction)
          if (!ok) {
            halted = true
            break
          }
        }
        return !stopRequested && !halted
      } finally {
        running.value = false
        options.onProgress(null)
      }
    }

    options.onToast('Select a chapter or batch node to run', 'info')
    return false
  }

  function stop() {
    stopRequested = true
  }

  return { running, runNode, stop }
}
