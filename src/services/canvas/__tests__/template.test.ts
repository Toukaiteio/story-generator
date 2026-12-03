import { describe, expect, it } from 'vitest'
import { buildDefaultTemplate, isLegacyDefaultTemplate, upgradeLegacyTemplate } from '@/services/canvas/template'
import { canConnectPorts, nodePorts } from '@/services/canvas/ports'
import { chainOrder, downstreamFor } from '@/services/canvas/graph'
import type { CanvasState, CanvasStepKind } from '@/types/canvas'
import type { Chapter } from '@/types/chapter'
import type { StoryProject } from '@/types/project'

const TEMPLATE_STEPS: CanvasStepKind[] = ['plan', 'write', 'proofread', 'polish', 'sync']

function chapter(index: number, status: Chapter['status'], id = `c${index}`): Chapter {
  return {
    id,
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
    content: status === 'outline' ? '' : 'text',
    proofreadingIssues: [],
    contentVersions: [],
    polishedContent: status === 'polished' ? 'final text' : '',
    status,
    summary: '',
    characterStateUpdates: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function project(chapters: Chapter[]): StoryProject {
  return {
    id: 'p1',
    name: 'P',
    directoryPath: '',
    theme: '',
    genre: '',
    targetReader: '',
    language: 'English',
    style: '',
    styleId: 'default',
    writingFormat: 'plaintext',
    chapterCount: chapters.length,
    chapterConfig: { maxChapters: chapters.length },
    constraints: { required: [], forbidden: [] },
    customRequirements: '',
    chapters,
    characters: [],
    elements: [],
    relationshipEvents: [],
    knowledgeBaseIds: [],
    status: 'draft',
    generationStage: 'idle',
    outline: '',
    summary: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

describe('buildDefaultTemplate', () => {
  it('draws the pipeline as a typed data flow from scope and bible to the chapter product', () => {
    const canvas = buildDefaultTemplate(project([chapter(0, 'outline')]))
    const steps = canvas.nodes.filter(item => item.kind === 'step').map(item => item.step)
    expect(steps).toEqual(TEMPLATE_STEPS)

    const scope = canvas.nodes.find(item => item.kind === 'batch')
    expect(scope?.id).toBe('template-scope')
    expect(scope?.config?.scope).toBe('unfinished')

    // The scope node drives the line through its outgoing edges.
    const driven = downstreamFor(canvas, scope!.id)
    const drivenSteps = chainOrder(canvas)
      .filter(node => driven.has(node.id) && node.kind === 'step')
      .map(node => node.step)
    expect(drivenSteps).toEqual(TEMPLATE_STEPS)

    // Inputs and products are explicit nodes.
    const bible = canvas.nodes.find(item => item.kind === 'bible')
    expect(bible).toBeTruthy()
    expect(canvas.edges.some(edge => edge.source === bible!.id && edge.target === 'template-step-plan')).toBe(true)
    expect(canvas.edges.some(edge => edge.source === bible!.id && edge.target === 'template-step-write')).toBe(true)

    const chapterInput = canvas.nodes.find(item => item.kind === 'chapter')
    expect(chapterInput?.id).toBe('template-chapter')
    expect(chapterInput?.refId).toBe('c0')
    expect(canvas.edges.some(edge => edge.source === 'template-chapter' && edge.target === 'template-step-plan')).toBe(true)

    const chapterProduct = canvas.nodes.find(item => item.id === 'template-product-chapter')
    const elementsProduct = canvas.nodes.find(item => item.id === 'template-product-elements')
    expect(chapterProduct?.config?.target).toBe('chapter')
    expect(elementsProduct?.config?.target).toBe('elements')
    expect(canvas.edges.some(edge => edge.source === 'template-step-polish' && edge.target === 'template-product-chapter')).toBe(true)
    expect(canvas.edges.some(edge => edge.source === 'template-step-sync' && edge.target === 'template-product-elements')).toBe(true)
    expect(canvas.edges).toHaveLength(10)
  })

  it('adds the chapter input only when the project has chapters', () => {
    const polished = buildDefaultTemplate(project([chapter(0, 'polished'), chapter(1, 'outline')]))
    const empty = buildDefaultTemplate(project([]))
    expect(polished.nodes.some(item => item.id === 'template-chapter')).toBe(true)
    expect(empty.nodes.some(item => item.id === 'template-chapter')).toBe(false)
    expect(polished.edges).toHaveLength(10)
    expect(empty.edges).toHaveLength(9)
  })

  it('wires every edge into the exact matching port', () => {
    const canvas = buildDefaultTemplate(project([chapter(0, 'outline')]))
    const nodes = new Map(canvas.nodes.map(node => [node.id, node]))

    for (const edge of canvas.edges) {
      const source = nodes.get(edge.source)
      const target = nodes.get(edge.target)
      expect(source, edge.id).toBeTruthy()
      expect(target, edge.id).toBeTruthy()
      const out = nodePorts(source!).outputs.find(port => port.id === edge.sourceHandle)
      const input = nodePorts(target!).inputs.find(port => port.id === edge.targetHandle)
      expect(out, `${edge.id} source port`).toBeTruthy()
      expect(input, `${edge.id} target port`).toBeTruthy()
      expect(canConnectPorts(out!.type, input!.type), `${edge.id} type`).toBe(true)
    }

    // Regression: untyped edges auto-attached to the first input, so the
    // bible landed on Run and Write's Story bible stayed empty.
    const bibleToPlan = canvas.edges.find(edge => edge.source === 'template-bible' && edge.target === 'template-step-plan')!
    expect(bibleToPlan.targetHandle).toBe('in-2')
    const bibleToWrite = canvas.edges.find(edge => edge.source === 'template-bible' && edge.target === 'template-step-write')!
    expect(bibleToWrite.targetHandle).toBe('in-1')
    const outlineToWrite = canvas.edges.find(edge => edge.source === 'template-step-plan' && edge.target === 'template-step-write')!
    expect(outlineToWrite.targetHandle).toBe('in-0')
  })

  const legacySteps = TEMPLATE_STEPS.map((step, index) => ({
    id: `template-step-${step}`, kind: 'step' as const, step, position: { x: index * 228, y: 0 },
  }))
  const legacyCanvas: CanvasState = {
    nodes: [...legacySteps, { id: 'template-chapter', kind: 'chapter', refId: 'c0', position: { x: 1140, y: 0 } }],
    edges: [
      ...TEMPLATE_STEPS.slice(1).map((step, index) => ({
        id: `template-edge-${TEMPLATE_STEPS[index]}-${step}`,
        source: `template-step-${TEMPLATE_STEPS[index]}`,
        target: `template-step-${step}`,
      })),
      { id: 'template-edge-sync-chapter', source: 'template-step-sync', target: 'template-chapter' },
    ],
    viewport: { x: 0, y: 0, zoom: 1 },
  }

  it('detects and upgrades the legacy chapter-anchored template', () => {
    expect(isLegacyDefaultTemplate(legacyCanvas)).toBe(true)
    const upgraded = upgradeLegacyTemplate(project([chapter(0, 'outline')]), legacyCanvas)
    expect(upgraded?.nodes.some(item => item.kind === 'batch')).toBe(true)
    expect(upgraded?.nodes.some(item => item.id === 'template-chapter')).toBe(true)
    expect(upgraded?.edges.every(edge => edge.sourceHandle && edge.targetHandle)).toBe(true)
  })

  it('keeps step directions when upgrading a customized legacy template', () => {
    const customized: CanvasState = {
      ...legacyCanvas,
      nodes: legacyCanvas.nodes.map(node =>
        node.id === 'template-step-write' ? { ...node, config: { focus: ['dialogue'] } } : node
      ),
    }
    expect(isLegacyDefaultTemplate(customized)).toBe(true)
    const upgraded = upgradeLegacyTemplate(project([]), customized)
    expect(upgraded?.nodes.find(node => node.id === 'template-step-write')?.config).toEqual({ focus: ['dialogue'] })
    expect(upgraded?.edges.every(edge => edge.sourceHandle && edge.targetHandle)).toBe(true)
  })

  it('detects and upgrades the batch-tailed template', () => {
    const batchTail: CanvasState = {
      nodes: [...legacySteps, { id: 'template-batch', kind: 'batch', config: { scope: 'unfinished' }, position: { x: 1140, y: 0 } }],
      edges: [
        ...TEMPLATE_STEPS.slice(1).map((step, index) => ({
          id: `template-edge-${TEMPLATE_STEPS[index]}-${step}`,
          source: `template-step-${TEMPLATE_STEPS[index]}`,
          target: `template-step-${step}`,
        })),
        { id: 'template-edge-sync-batch', source: 'template-step-sync', target: 'template-batch' },
      ],
      viewport: { x: 0, y: 0, zoom: 1 },
    }
    expect(isLegacyDefaultTemplate(batchTail)).toBe(true)
    const upgraded = upgradeLegacyTemplate(project([]), batchTail)
    expect(upgraded?.nodes.some(item => item.kind === 'bible')).toBe(true)
  })

  const v3Canvas: CanvasState = {
    nodes: [
      { id: 'template-scope', kind: 'batch', config: { scope: 'unfinished' }, position: { x: 0, y: 0 } },
      { id: 'template-bible', kind: 'bible', position: { x: 0, y: 190 } },
      ...legacySteps,
      { id: 'template-product-chapter', kind: 'product', config: { target: 'chapter' }, position: { x: 1260, y: 0 } },
      { id: 'template-product-elements', kind: 'product', config: { target: 'elements' }, position: { x: 1512, y: 190 } },
    ],
    edges: [
      { id: 'template-edge-scope-plan', source: 'template-scope', target: 'template-step-plan' },
      { id: 'template-edge-bible-plan', source: 'template-bible', target: 'template-step-plan' },
      { id: 'template-edge-bible-write', source: 'template-bible', target: 'template-step-write' },
      { id: 'template-edge-plan-write', source: 'template-step-plan', target: 'template-step-write' },
      { id: 'template-edge-write-proofread', source: 'template-step-write', target: 'template-step-proofread' },
      { id: 'template-edge-proofread-polish', source: 'template-step-proofread', target: 'template-step-polish' },
      { id: 'template-edge-polish-chapter', source: 'template-step-polish', target: 'template-product-chapter' },
      { id: 'template-edge-polish-sync', source: 'template-step-polish', target: 'template-step-sync' },
      { id: 'template-edge-sync-elements', source: 'template-step-sync', target: 'template-product-elements' },
    ],
    viewport: { x: 0, y: 0, zoom: 1 },
  }

  it('upgrades the untyped v3 data flow to the typed template', () => {
    expect(isLegacyDefaultTemplate(v3Canvas)).toBe(true)
    const upgraded = upgradeLegacyTemplate(project([chapter(0, 'outline')]), v3Canvas)
    expect(upgraded?.edges).toHaveLength(10)
    expect(upgraded?.edges.every(edge => edge.sourceHandle && edge.targetHandle)).toBe(true)
  })

  it('treats a template missing port handles as legacy', () => {
    const current = buildDefaultTemplate(project([]))
    const untyped: CanvasState = {
      ...current,
      edges: current.edges.map(edge => ({ id: edge.id, source: edge.source, target: edge.target })),
    }
    expect(isLegacyDefaultTemplate(untyped)).toBe(true)
  })

  it('leaves hand-edited canvases alone', () => {
    const edited: CanvasState = {
      ...legacyCanvas,
      nodes: [...legacyCanvas.nodes, { id: 'mine', kind: 'web', position: { x: 0, y: 200 } }],
    }
    expect(isLegacyDefaultTemplate(edited)).toBe(false)
    expect(upgradeLegacyTemplate(project([]), edited)).toBeNull()
  })

  it('does not treat the current template as legacy', () => {
    expect(isLegacyDefaultTemplate(buildDefaultTemplate(project([])))).toBe(false)
    expect(isLegacyDefaultTemplate(buildDefaultTemplate(project([chapter(0, 'outline')])))).toBe(false)
  })
})
