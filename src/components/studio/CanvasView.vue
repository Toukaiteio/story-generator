<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { MarkerType, useVueFlow, VueFlow } from '@vue-flow/core'
import { Background } from '@vue-flow/background'
import { MiniMap } from '@vue-flow/minimap'
import { Controls } from '@vue-flow/controls'
import { AlignHorizontalJustifyCenter, Hand, Maximize2, Play, Plus, Square, Trash2 } from 'lucide-vue-next'
import StudioViewHeader from './StudioViewHeader.vue'
import CanvasPalette from './CanvasPalette.vue'
import CanvasInspector from './CanvasInspector.vue'
import ChapterNode from './canvas/ChapterNode.vue'
import StepNode from './canvas/StepNode.vue'
import ElementNode from './canvas/ElementNode.vue'
import KnowledgeNode from './canvas/KnowledgeNode.vue'
import BibleNode from './canvas/BibleNode.vue'
import ProductNode from './canvas/ProductNode.vue'
import BatchNode from './canvas/BatchNode.vue'
import ConditionNode from './canvas/ConditionNode.vue'
import GateNode from './canvas/GateNode.vue'
import CustomNode from './canvas/CustomNode.vue'
import WebNode from './canvas/WebNode.vue'
import WorkflowEdge from './canvas/WorkflowEdge.vue'
import { canConnectPorts, findOutputPort, nodePorts, portColor } from './canvas/ports'
import { computeNodeSnap, tidyChainLayout } from './canvas/alignment'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import { chainOrder, useCanvasGraph, useKnowledgeLibrary, useStoryProject } from '@/app'
import { computeEdgeLaneCenters } from '@/app/canvas'
import { useToast } from '@/composables/useToast'
import { translatePhrase } from '@/i18n'
import type { StudioView } from './StudioViewHeader.vue'
import type { Chapter } from '@/types/chapter'
import type { CanvasNode, CanvasNodeConfig, CanvasStepKind } from '@/types/canvas'
import type { DropdownItem } from '@/components/ui/dropdown'

import '@vue-flow/core/dist/style.css'
import '@vue-flow/controls/dist/style.css'
import '@vue-flow/minimap/dist/style.css'
import '@/assets/styles/canvas.css'

const props = defineProps<{
  chapters: Chapter[]
  busy?: boolean
  inert?: boolean
  running?: boolean
  runLabel?: string | null
}>()

const emit = defineEmits<{
  open: [chapterId: string]
  plan: [chapterId: string]
  planNext: []
  proofread: [chapterId: string]
  polish: [chapterId: string]
  syncElements: [chapterId: string]
  run: [nodeId: string]
  cancelRun: []
  switchView: [view: StudioView]
}>()

const tr = translatePhrase
const store = useCanvasGraph()
const project = useStoryProject()
const knowledge = useKnowledgeLibrary()
const toast = useToast()

const {
  findNode,
  screenToFlowCoordinate,
  setViewport,
  fitView,
  updateNodeInternals,
  viewport: flowViewport,
  zoomIn,
  zoomOut,
} = useVueFlow()

const chapterById = computed(() => new Map(props.chapters.map(chapter => [chapter.id, chapter])))
const elementById = computed(() => new Map((project.activeProject?.elements ?? []).map(element => [element.id, element])))
const knowledgeById = computed(() => new Map(knowledge.knowledgeBases.map(base => [base.id, base])))

function chapterFor(node: CanvasNode): Chapter | undefined {
  return node.refId ? chapterById.value.get(node.refId) : undefined
}

const flowNodes = computed(() =>
  store.nodes.map(node => ({
    id: node.id,
    type: node.kind,
    position: node.position,
    data: {
      chapter: node.kind === 'chapter' ? chapterFor(node) : undefined,
      step: node.step,
      element: node.kind === 'element' && node.refId ? elementById.value.get(node.refId) : undefined,
      name: node.kind === 'knowledge' && node.refId ? knowledgeById.value.get(node.refId)?.name : undefined,
      documentCount: node.kind === 'knowledge' && node.refId
        ? knowledgeById.value.get(node.refId)?.documents.length
        : undefined,
      config: node.config,
      content: node.content,
      target: node.kind === 'product' ? node.config?.target ?? 'chapter' : undefined,
      busy: props.busy || props.running,
      state: store.nodeStates[node.id] ?? null,
    },
  })),
)

const flowEdges = computed(() =>
  store.edges.map(edge => {
    const branch = edge.sourceHandle === 'false' ? 'branch-false' : edge.sourceHandle === 'true' ? 'branch-true' : ''
    const sourceNode = store.nodes.find(node => node.id === edge.source)
    const port = sourceNode ? findOutputPort(sourceNode, edge.sourceHandle) : undefined
    const color = branch
      ? (edge.sourceHandle === 'false' ? '#ff9f0a' : '#34c759')
      : port ? portColor(port.type) : '#8a8a8e'
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle,
      targetHandle: edge.targetHandle,
      type: 'workflow',
      class: branch,
      style: { stroke: color },
      markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color },
      interactionWidth: 16,
    }
  }),
)

function handlePoint(node: CanvasNode | undefined, handleId: string | undefined, side: 'source' | 'target') {
  const graphNode = node ? findNode(node.id) : undefined
  const baseX = graphNode?.computedPosition?.x ?? node?.position.x ?? 0
  const baseY = graphNode?.computedPosition?.y ?? node?.position.y ?? 0
  const bounds = side === 'source' ? graphNode?.handleBounds?.source : graphNode?.handleBounds?.target
  const handle = bounds?.length
    ? (handleId ? bounds.find(entry => entry.id === handleId) : bounds[0]) ?? bounds[0]
    : null
  if (handle) {
    return {
      x: baseX + handle.x + (side === 'source' ? handle.width : 0),
      y: baseY + handle.y + handle.height / 2,
    }
  }
  const width = graphNode?.dimensions?.width || 220
  const height = graphNode?.dimensions?.height || 60
  return {
    x: baseX + (side === 'source' ? width : 0),
    y: baseY + height / 2,
  }
}

const edgeLaneCenters = computed(() => {
  const nodesById = new Map(store.nodes.map(node => [node.id, node]))
  return computeEdgeLaneCenters(
    store.edges.map(edge => {
      const source = handlePoint(nodesById.get(edge.source), edge.sourceHandle, 'source')
      const target = handlePoint(nodesById.get(edge.target), edge.targetHandle, 'target')
      return {
        id: edge.id,
        sourceX: source.x,
        sourceY: source.y,
        targetX: target.x,
        targetY: target.y,
      }
    }),
  )
})

const hasViewport = computed(() => {
  const viewport = store.canvas.viewport
  return viewport.x !== 0 || viewport.y !== 0 || viewport.zoom !== 1
})

// The component remounts on every view switch; seeding Vue Flow with the
// stored viewport makes the first paint match what the user left behind
// instead of rendering at the origin and correcting afterwards.
const initialViewport = {
  x: store.canvas.viewport.x,
  y: store.canvas.viewport.y,
  zoom: store.canvas.viewport.zoom,
}

let viewportTimer: ReturnType<typeof setTimeout> | null = null
let skipViewportPersist = false

// --- Auto alignment ---------------------------------------------------------
// Dragging snaps onto connected nodes' handle lines (straight edges) and
// columns / chain spacing; the header "Tidy up" action straightens the whole
// chain in one click. Thresholds are small so the node only yields when the
// user is already aiming at alignment.
const HANDLE_LINE_FALLBACK = 21
const CHAIN_SPACING = 252
const SNAP_THRESHOLD = 12

const guides = ref<{ x: number[]; y: number[] }>({ x: [], y: [] })
const guideStyle = computed(() => {
  const { x: vx, y: vy, zoom } = flowViewport.value
  return {
    horizontal: guides.value.y.map(y => ({ top: `${y * zoom + vy}px` })),
    vertical: guides.value.x.map(x => ({ left: `${x * zoom + vx}px` })),
  }
})

function handleLineOf(nodeId: string): number {
  const graphNode = findNode(nodeId)
  const handles = [...(graphNode?.handleBounds?.source ?? []), ...(graphNode?.handleBounds?.target ?? [])]
  if (handles.length) {
    const topMost = handles.reduce((best, h) => (h.y < best.y ? h : best))
    return topMost.y + topMost.height / 2
  }
  const el = document.querySelector(`.vue-flow__node[data-id="${nodeId}"]`)
  const handle = el?.querySelector('.vue-flow__handle')
  const nodeRect = el?.getBoundingClientRect()
  const handleRect = handle?.getBoundingClientRect()
  if (!nodeRect || !handleRect || !nodeRect.height) return HANDLE_LINE_FALLBACK
  return (handleRect.top + handleRect.height / 2 - nodeRect.top) / (flowViewport.value.zoom || 1)
}

function nodeSizeOf(nodeId: string): { width?: number; height?: number } {
  const graphNode = findNode(nodeId)
  const width = graphNode?.dimensions?.width
  const height = graphNode?.dimensions?.height
  if (width && height) return { width, height }
  const el = document.querySelector(`.vue-flow__node[data-id="${nodeId}"]`)
  const rect = el?.getBoundingClientRect()
  const zoom = flowViewport.value.zoom || 1
  if (rect?.width && rect?.height) {
    return { width: rect.width / zoom, height: rect.height / zoom }
  }
  return {}
}

function snapCandidates(nodeId: string) {
  const connectedIds = new Set<string>()
  for (const edge of store.edges) {
    if (edge.source === nodeId) connectedIds.add(edge.target)
    if (edge.target === nodeId) connectedIds.add(edge.source)
  }
  return store.nodes
    .filter(item => item.id !== nodeId)
    .map(item => ({
      id: item.id,
      x: item.position.x,
      y: item.position.y,
      line: handleLineOf(item.id),
      connected: connectedIds.has(item.id),
      ...nodeSizeOf(item.id),
    }))
}

function snapDraggedNode(node: { id: string; position: { x: number; y: number } }) {
  const candidates = snapCandidates(node.id)
  if (!candidates.length) return null
  return computeNodeSnap(
    { id: node.id, x: node.position.x, y: node.position.y, ...nodeSizeOf(node.id) },
    handleLineOf(node.id),
    candidates,
    SNAP_THRESHOLD,
    CHAIN_SPACING,
  )
}

function onNodeDrag({ node }: { node: { id: string; position: { x: number; y: number } } }) {
  const snap = snapDraggedNode(node)
  if (!snap) {
    guides.value = { x: [], y: [] }
    return
  }
  guides.value = { x: snap.guidesX, y: snap.guidesY }
  if (snap.x === null && snap.y === null) return
  store.moveNode(node.id, {
    x: Math.round(snap.x ?? node.position.x),
    y: Math.round(snap.y ?? node.position.y),
  })
}

function tidyUp() {
  const lines = new Map(store.nodes.map(node => [node.id, handleLineOf(node.id)] as const))
  const placed = tidyChainLayout(
    store.nodes.map(node => ({
      id: node.id,
      x: node.position.x,
      y: node.position.y,
      line: lines.get(node.id) ?? HANDLE_LINE_FALLBACK,
    })),
    store.edges.map(edge => ({ source: edge.source, target: edge.target })),
    chainOrder(store.canvas).map(node => node.id),
    CHAIN_SPACING,
  )
  for (const [id, position] of placed) store.moveNode(id, position)
  guides.value = { x: [], y: [] }
  remeasureHandles()
}

function onNodeDragStop({ node }: { node: { id: string; position: { x: number; y: number } } }) {
  const snap = snapDraggedNode(node)
  const x = snap?.x ?? node.position.x
  const y = snap?.y ?? node.position.y
  guides.value = { x: [], y: [] }
  store.moveNode(node.id, { x: Math.round(x), y: Math.round(y) })
}

function onConnect(connection: { source?: string | null; target?: string | null; sourceHandle?: string | null; targetHandle?: string | null }) {
  if (!connection.source || !connection.target) return
  if (store.rejectsConnection(connection.source, connection.target)) {
    toast.info(tr('Connections cannot loop back'))
    return
  }
  const sourceNode = store.nodes.find(node => node.id === connection.source)
  const targetNode = store.nodes.find(node => node.id === connection.target)
  if (sourceNode && targetNode && connection.sourceHandle && connection.targetHandle) {
    const out = nodePorts(sourceNode).outputs.find(port => port.id === connection.sourceHandle)
    const input = nodePorts(targetNode).inputs.find(port => port.id === connection.targetHandle)
    if (out && input && !canConnectPorts(out.type, input.type)) {
      toast.info(tr('These ports have different data types'))
      return
    }
  }
  store.connect(connection.source, connection.target, connection.sourceHandle ?? undefined, connection.targetHandle ?? undefined)
}

function onEdgeDoubleClick({ edge }: { edge: { id: string } }) {
  store.disconnect(edge.id)
}

function onViewportChangeEnd(viewport: { x: number; y: number; zoom: number }) {
  if (skipViewportPersist) return
  if (viewportTimer) clearTimeout(viewportTimer)
  viewportTimer = setTimeout(() => {
    viewportTimer = null
    store.setViewport({ x: Math.round(viewport.x), y: Math.round(viewport.y), zoom: viewport.zoom })
  }, 300)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Delete' && event.key !== 'Backspace') return
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, [contenteditable="true"]')) return
  if (!store.selectedNodeId) return
  event.preventDefault()
  store.deleteNode(store.selectedNodeId)
}

function onDrop(event: DragEvent) {
  const raw = event.dataTransfer?.getData('application/x-story-canvas-node')
  if (!raw) return
  event.preventDefault()
  let payload: { kind: string; refId?: string; step?: CanvasStepKind; target?: string }
  try {
    payload = JSON.parse(raw)
  } catch {
    return
  }
  const position = screenToFlowCoordinate({ x: event.clientX, y: event.clientY })
  const node = store.addNode({
    kind: payload.kind as CanvasNode['kind'],
    refId: payload.refId,
    step: payload.step,
    config: defaultConfigFor(payload.kind, payload.target),
    position,
  })
  if (!node) toast.info(tr('That item is already on the canvas'))
}

function defaultConfigFor(kind: string, target?: string): CanvasNodeConfig | undefined {
  if (kind === 'batch') return { scope: 'unfinished' }
  if (kind === 'condition') return { test: 'has-draft' }
  if (kind === 'custom') return { append: false }
  if (kind === 'product') return { target: target === 'elements' ? 'elements' : 'chapter' }
  return undefined
}

let pendingFit = false

async function restoreViewport() {
  await nextTick()
  if (hasViewport.value) {
    pendingFit = false
    skipViewportPersist = true
    setViewport({ x: store.canvas.viewport.x, y: store.canvas.viewport.y, zoom: store.canvas.viewport.zoom }, { duration: 0 })
    skipViewportPersist = false
    return
  }
  pendingFit = store.nodes.length > 0
}

function onNodesInitialized() {
  if (!pendingFit) return
  pendingFit = false
  fitView({ padding: 0.25, duration: 0 })
}

// Vue Flow caches handle bounds on first measure; the detail chips change the
// card height afterwards, so re-measure whenever that footprint can change.
// Wait for real layout (double rAF) — measuring earlier can read zero-size
// nodes and poison the cached bounds.
function remeasureHandles() {
  nextTick(() => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => updateNodeInternals())
    })
  })
}

watch(() => store.nodes.map(node => `${node.id}:${JSON.stringify(node.config ?? null)}`).join('|'), remeasureHandles)

watch(() => project.activeProjectId, restoreViewport)

const templateConfirmOpen = ref(false)

function runTargetNodeId(): string | null {
  const selected = store.selectedNodeId
    ? store.nodes.find(node => node.id === store.selectedNodeId)
    : null
  if (selected && (selected.kind === 'chapter' || selected.kind === 'batch')) return selected.id
  return store.nodes.find(node => node.kind === 'batch')?.id
    ?? store.nodes.find(node => node.kind === 'chapter')?.id
    ?? null
}

function requestRun(nodeId?: string) {
  const target = nodeId ?? runTargetNodeId()
  if (!target) {
    toast.info(tr('Drag a chapter node onto the canvas first'))
    return
  }
  emit('run', target)
}

const selectedNode = computed(() =>
  store.selectedNodeId ? store.nodes.find(node => node.id === store.selectedNodeId) ?? null : null,
)
const inspectorNode = computed(() => {
  const node = selectedNode.value
  if (!node) return null
  return ['step', 'batch', 'condition', 'custom', 'web'].includes(node.kind) ? node : null
})

function loadTemplate() {
  if (store.isEmpty) {
    store.applyTemplate(project.activeProject)
    return
  }
  templateConfirmOpen.value = true
}

function confirmTemplate() {
  store.applyTemplate(project.activeProject)
}

const headerMenu = computed<DropdownItem[]>(() => [
  { heading: 'Workflow' },
  { label: 'Plan next chapter', icon: Plus, disabled: props.busy || props.running, action: () => emit('planNext') },
  { label: 'Tidy up', icon: AlignHorizontalJustifyCenter, disabled: props.running, action: tidyUp },
  { divider: true },
  { label: 'Fit view', icon: Maximize2, action: () => fitView({ padding: 0.2 }) },
  { label: 'Zoom in', action: () => zoomIn() },
  { label: 'Zoom out', action: () => zoomOut() },
  { divider: true },
  { label: 'Load default workflow', disabled: props.running, action: loadTemplate },
  { label: 'Clear canvas', icon: Trash2, danger: true, disabled: store.isEmpty || props.running, action: () => store.clear() },
])

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  void restoreViewport()
  remeasureHandles()
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  if (viewportTimer) clearTimeout(viewportTimer)
  store.flush()
})
</script>

<template>
  <div class="flex h-full min-h-0 min-w-0 flex-col" :inert="inert">
    <StudioViewHeader
      view="canvas"
      :title="tr('Workflow canvas')"
      :meta="running ? (runLabel || tr('Running')) : `${store.nodes.length} ${tr('nodes')}`"
      :menu-items="headerMenu"
      @update:view="emit('switchView', $event)"
    >
      <template #actions>
        <button
          v-if="running"
          class="app-key-action h-9 gap-1.5 px-3.5 text-caption"
          @click="emit('cancelRun')"
        >
          <Square :size="13" />
          <span>{{ tr('Stop') }}</span>
        </button>
        <button v-else class="app-key-action h-9 gap-1.5 px-3.5 text-caption" :disabled="busy" @click="requestRun()">
          <Play :size="14" />
          <span>{{ tr('Run') }}</span>
        </button>
      </template>
    </StudioViewHeader>

    <div class="flex min-h-0 min-w-0 flex-1">
      <CanvasPalette
        :chapters="chapters"
        :elements="project.activeProject?.elements ?? []"
        :knowledge-bases="knowledge.knowledgeBases"
        :disabled="inert"
        :busy="busy || running"
        @open="emit('open', $event)"
        @plan="emit('plan', $event)"
        @proofread="emit('proofread', $event)"
        @polish="emit('polish', $event)"
        @sync-elements="emit('syncElements', $event)"
      />

      <div
        class="relative min-h-0 min-w-0 flex-1 overflow-hidden border-l border-line bg-surface-0"
        @dragover.prevent
        @drop="onDrop"
      >
        <VueFlow
          :nodes="flowNodes"
          :edges="flowEdges"
          :default-viewport="initialViewport"
          :nodes-draggable="true"
          :nodes-connectable="true"
          :elements-selectable="true"
          :delete-key-code="null"
          :min-zoom="0.3"
          :max-zoom="2"
          class="story-canvas"
          @node-drag="onNodeDrag"
          @node-drag-stop="onNodeDragStop"
          @nodes-initialized="onNodesInitialized"
          @connect="onConnect"
          @edge-double-click="onEdgeDoubleClick"
          @node-click="$event.node?.id && store.select($event.node.id)"
          @pane-click="store.select(null)"
          @viewport-change-end="onViewportChangeEnd"
        >
          <template #edge-workflow="edgeProps">
            <WorkflowEdge v-bind="edgeProps" :center-x="edgeLaneCenters[edgeProps.id]" />
          </template>
          <template #node-chapter="{ id, data, selected }">
            <ChapterNode
              :data="data"
              :selected="selected"
              @open="data.chapter && emit('open', data.chapter.id)"
              @run="requestRun(id)"
              @plan="data.chapter && emit('plan', data.chapter.id)"
              @proofread="data.chapter && emit('proofread', data.chapter.id)"
              @polish="data.chapter && emit('polish', data.chapter.id)"
              @sync-elements="data.chapter && emit('syncElements', data.chapter.id)"
              @remove="store.deleteNode(id)"
            />
          </template>
          <template #node-step="{ id, data, selected }">
            <StepNode :data="data" :selected="selected" @remove="store.deleteNode(id)" />
          </template>
          <template #node-element="{ id, data, selected }">
            <ElementNode :data="data" :selected="selected" @remove="store.deleteNode(id)" />
          </template>
          <template #node-knowledge="{ id, data, selected }">
            <KnowledgeNode :data="data" :selected="selected" @remove="store.deleteNode(id)" />
          </template>
          <template #node-bible="{ id, data, selected }">
            <BibleNode :data="data" :selected="selected" @remove="store.deleteNode(id)" />
          </template>
          <template #node-product="{ id, data, selected }">
            <ProductNode :data="data" :selected="selected" @remove="store.deleteNode(id)" />
          </template>
          <template #node-batch="{ id, data, selected }">
            <BatchNode :data="data" :selected="selected" @remove="store.deleteNode(id)" />
          </template>
          <template #node-condition="{ id, data, selected }">
            <ConditionNode :data="data" :selected="selected" @remove="store.deleteNode(id)" />
          </template>
          <template #node-gate="{ id, data, selected }">
            <GateNode :data="data" :selected="selected" @remove="store.deleteNode(id)" />
          </template>
          <template #node-custom="{ id, data, selected }">
            <CustomNode :data="data" :selected="selected" @remove="store.deleteNode(id)" />
          </template>
          <template #node-web="{ id, data, selected }">
            <WebNode :data="data" :selected="selected" @remove="store.deleteNode(id)" />
          </template>

          <Background :gap="24" :size="1.4" pattern-color="#C7C7CC" />
          <MiniMap
            pannable
            zoomable
            :node-color="() => '#007AFF'"
            mask-color="rgba(242, 242, 247, 0.72)"
            class="story-canvas__minimap"
          />
          <Controls position="bottom-left" class="story-canvas__controls" />
        </VueFlow>

        <div
          v-for="(line, index) in guideStyle.horizontal"
          :key="`h-${index}`"
          class="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-accent/60"
          :style="line"
        />
        <div
          v-for="(line, index) in guideStyle.vertical"
          :key="`v-${index}`"
          class="pointer-events-none absolute inset-y-0 z-10 border-l border-dashed border-accent/60"
          :style="line"
        />

        <CanvasInspector
          :node="inspectorNode"
          @update="store.updateNodeConfig(selectedNode?.id ?? '', $event)"
          @close="store.select(null)"
        />

        <div
          v-if="store.isEmpty"
          class="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <Hand :size="44" :stroke-width="1.4" class="canvas-empty-hand text-text-muted" />
        </div>
      </div>
    </div>

    <ConfirmDialog
      v-model="templateConfirmOpen"
      :title="tr('Load default workflow')"
      :message="tr('This replaces every node and connection on the canvas.')"
      :confirm-text="tr('Replace')"
      variant="warning"
      @confirm="confirmTemplate"
    />

  </div>
</template>
