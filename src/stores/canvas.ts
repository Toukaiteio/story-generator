import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useProjectStore } from '@/stores/project'
import {
  addEdge as addEdgeToState,
  createNode,
  emptyCanvas,
  normalizeCanvas,
  removeEdge as removeEdgeFromState,
  removeNode as removeNodeFromState,
  wouldCreateCycle,
} from '@/services/canvas/graph'
import { buildDefaultTemplate, upgradeLegacyTemplate } from '@/services/canvas/template'
import type { StoryProject } from '@/types/project'
import type { CanvasNode, CanvasNodeConfig, CanvasNodeKind, CanvasState, CanvasStepKind } from '@/types/canvas'

export type CanvasNodeRunState = 'queued' | 'running' | 'done' | 'skipped' | 'error'

const SAVE_DEBOUNCE_MS = 400

/**
 * Workflow canvas state lives inside the project (`project.canvas`) so it
 * persists and exports with the story. This store owns the working copy and
 * writes back on a debounce; switching projects flushes the pending write
 * against the project it came from.
 */
export const useCanvasStore = defineStore('canvas', () => {
  const projectStore = useProjectStore()
  const canvas = ref<CanvasState>(emptyCanvas())
  const selectedNodeId = ref<string | null>(null)
  const nodeStates = ref<Record<string, CanvasNodeRunState>>({})
  let loadedProjectId: string | null = null
  let saveTimer: ReturnType<typeof setTimeout> | null = null

  const activeProjectId = computed(() => projectStore.activeProjectId)
  const nodes = computed(() => canvas.value.nodes)
  const edges = computed(() => canvas.value.edges)
  const isEmpty = computed(() => canvas.value.nodes.length === 0)

  function flush() {
    if (!saveTimer) return
    clearTimeout(saveTimer)
    saveTimer = null
    persist()
  }

  function persist() {
    if (!loadedProjectId) return
    projectStore.updateProject(loadedProjectId, { canvas: canvas.value })
  }

  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = null
      persist()
    }, SAVE_DEBOUNCE_MS)
  }

  function loadFor(projectId: string | null) {
    if (projectId === loadedProjectId) return
    flush()
    loadedProjectId = projectId
    const project = projectId ? projectStore.getProjectById(projectId) : null
    canvas.value = normalizeCanvas(project?.canvas)
    nodeStates.value = {}
    selectedNodeId.value = null
    if (project && upgradeLegacyCanvas(project)) return
    seedTemplateIfNeeded(project)
  }

  function upgradeLegacyCanvas(project: StoryProject): boolean {
    const upgraded = upgradeLegacyTemplate(project, canvas.value)
    if (!upgraded) return false
    canvas.value = upgraded
    projectStore.updateProject(project.id, { canvas: upgraded, canvasSeeded: true })
    return true
  }

  /**
   * First open of a project without a wired pipeline gets the default template
   * so the canvas shows what it is for. The flag makes "clear canvas" stick,
   * and an existing hand-built step chain is never replaced.
   */
  function seedTemplateIfNeeded(project: StoryProject | null) {
    if (!project || project.canvasSeeded) return
    if (canvas.value.nodes.some(node => node.kind === 'step')) return
    canvas.value = buildDefaultTemplate(project)
    projectStore.updateProject(project.id, { canvas: canvas.value, canvasSeeded: true })
  }

  function applyTemplate(project: StoryProject | null) {
    if (!project) return
    canvas.value = buildDefaultTemplate(project)
    nodeStates.value = {}
    scheduleSave()
    projectStore.updateProject(project.id, { canvasSeeded: true })
  }

  function setNodeState(nodeId: string, state: CanvasNodeRunState | null) {
    if (!state) {
      const next = { ...nodeStates.value }
      delete next[nodeId]
      nodeStates.value = next
      return
    }
    nodeStates.value = { ...nodeStates.value, [nodeId]: state }
  }

  function resetNodeStates() {
    nodeStates.value = {}
  }

  watch(activeProjectId, id => loadFor(id), { immediate: true })

  const REFERENCE_KINDS: CanvasNodeKind[] = ['chapter', 'element', 'knowledge']

  function addNode(input: {
    kind: CanvasNodeKind
    refId?: string
    step?: CanvasStepKind
    config?: CanvasNodeConfig
    position: { x: number; y: number }
  }): CanvasNode | null {
    if (REFERENCE_KINDS.includes(input.kind) && !input.refId) return null
    if (input.kind === 'step' && !input.step) return null
    // One node per referenced item: duplicates add noise, not information.
    if (input.refId && canvas.value.nodes.some(node => node.kind === input.kind && node.refId === input.refId)) return null
    const node = createNode(input)
    canvas.value = { ...canvas.value, nodes: [...canvas.value.nodes, node] }
    scheduleSave()
    return node
  }

  function connect(source: string, target: string, sourceHandle?: string, targetHandle?: string): boolean {
    const next = addEdgeToState(canvas.value, source, target, sourceHandle, targetHandle)
    if (next === canvas.value) return false
    canvas.value = next
    scheduleSave()
    return true
  }

  function rejectsConnection(source: string, target: string): boolean {
    return source === target || wouldCreateCycle(canvas.value, source, target)
  }

  function disconnect(edgeId: string) {
    const next = removeEdgeFromState(canvas.value, edgeId)
    if (next === canvas.value) return
    canvas.value = next
    scheduleSave()
  }

  function deleteNode(nodeId: string) {
    canvas.value = removeNodeFromState(canvas.value, nodeId)
    if (selectedNodeId.value === nodeId) selectedNodeId.value = null
    scheduleSave()
  }

  function moveNode(nodeId: string, position: { x: number; y: number }) {
    canvas.value = {
      ...canvas.value,
      nodes: canvas.value.nodes.map(node => (node.id === nodeId ? { ...node, position } : node)),
    }
    scheduleSave()
  }

  function setViewport(viewport: { x: number; y: number; zoom: number }) {
    canvas.value = { ...canvas.value, viewport }
    scheduleSave()
  }

  function updateNodeConfig(nodeId: string, patch: CanvasNodeConfig) {
    canvas.value = {
      ...canvas.value,
      nodes: canvas.value.nodes.map(node =>
        node.id === nodeId ? { ...node, config: { ...node.config, ...patch } } : node
      ),
    }
    scheduleSave()
  }

  function setNodeContent(nodeId: string, content: string) {
    const trimmed = content.slice(0, 20000)
    canvas.value = {
      ...canvas.value,
      nodes: canvas.value.nodes.map(node => (node.id === nodeId ? { ...node, content: trimmed } : node)),
    }
    scheduleSave()
  }

  function select(nodeId: string | null) {
    selectedNodeId.value = nodeId
  }

  function clear() {
    canvas.value = emptyCanvas()
    selectedNodeId.value = null
    nodeStates.value = {}
    scheduleSave()
  }

  return {
    canvas,
    nodes,
    edges,
    isEmpty,
    selectedNodeId,
    nodeStates,
    loadFor,
    flush,
    addNode,
    connect,
    rejectsConnection,
    disconnect,
    deleteNode,
    moveNode,
    setViewport,
    select,
    clear,
    applyTemplate,
    setNodeState,
    resetNodeStates,
    updateNodeConfig,
    setNodeContent,
  }
})
