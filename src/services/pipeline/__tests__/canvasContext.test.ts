import { describe, expect, it } from 'vitest'
import { buildCanvasContext } from '@/services/pipeline/canvasContext'
import type { CanvasState } from '@/types/canvas'
import type { Chapter } from '@/types/chapter'
import type { StoryProject } from '@/types/project'

function chapter(index: number, id: string, extra: Partial<Chapter> = {}): Chapter {
  return {
    id,
    index,
    title: `Chapter ${index + 1}`,
    outline: {
      objective: `Objective ${index + 1}`,
      conflict: '',
      keyEvents: [],
      characterActions: [],
      infoReveals: [],
      endingHook: '',
    },
    content: '',
    proofreadingIssues: [],
    contentVersions: [],
    polishedContent: '',
    status: 'draft',
    summary: `Summary ${index + 1}`,
    characterStateUpdates: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  }
}

function project(canvas?: CanvasState, chapters: Chapter[] = [chapter(0, 'c1'), chapter(1, 'c2')]): StoryProject {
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
    elements: [
      {
        id: 'el1',
        kind: 'character',
        name: 'Lin',
        states: [{ id: 's1', chapterIndex: 0, status: 'active', summary: 'Wounded, hiding it.', createdAt: '2026-01-01T00:00:00.000Z' }],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    relationshipEvents: [],
    knowledgeBaseIds: [],
    status: 'draft',
    generationStage: 'idle',
    outline: '',
    summary: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    canvas,
  }
}

const nodes = [
  { id: 'ch1', kind: 'chapter' as const, refId: 'c1', position: { x: 0, y: 0 } },
  { id: 'ch2', kind: 'chapter' as const, refId: 'c2', position: { x: 0, y: 160 } },
  { id: 'step-proof', kind: 'step' as const, step: 'proofread' as const, position: { x: 200, y: 0 } },
  { id: 'el-node', kind: 'element' as const, refId: 'el1', position: { x: 400, y: 0 } },
  { id: 'kb-node', kind: 'knowledge' as const, refId: 'kb1', position: { x: 400, y: 80 } },
]

const edges = [
  { id: 'e1', source: 'step-proof', target: 'ch1' },
  { id: 'e2', source: 'ch1', target: 'ch2' },
  { id: 'e3', source: 'el-node', target: 'step-proof' },
  { id: 'e4', source: 'kb-node', target: 'step-proof' },
]

describe('buildCanvasContext', () => {
  it('returns an empty string when the project has no canvas', () => {
    expect(buildCanvasContext(project(), 'c1')).toBe('')
  })

  it('returns an empty string when the chapter is not on the canvas', () => {
    const canvas = { nodes: [nodes[0]], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
    expect(buildCanvasContext(project(canvas), 'c2')).toBe('')
  })

  it('describes position, neighbors, and live element state', () => {
    const canvas = { nodes, edges, viewport: { x: 0, y: 0, zoom: 1 } }
    const text = buildCanvasContext(project(canvas), 'c1', { knowledgeBaseName: () => 'Lore' })
    expect(text).toContain('Workflow position')
    expect(text).toContain('Flows into this chapter: [step:proofread]')
    expect(text).toContain('Followed by: Ch 2 "Chapter 2"')
    expect(text).toContain('This chapter has no draft yet.')
    expect(text).toContain('Lin (character): [active] Wounded, hiding it.')
    expect(text).toContain('Lore')
  })

  it('includes an upstream chapter summary when one exists', () => {
    const canvas = {
      nodes,
      edges: [{ id: 'up', source: 'ch2', target: 'ch1' }],
      viewport: { x: 0, y: 0, zoom: 1 },
    }
    const text = buildCanvasContext(project(canvas), 'c1')
    expect(text).toContain('Wired predecessor Ch 2 ("Chapter 2"): Summary 2')
  })

  it('reports draft size when the chapter already has prose', () => {
    const canvas = { nodes, edges, viewport: { x: 0, y: 0, zoom: 1 } }
    const text = buildCanvasContext(project(canvas, [chapter(0, 'c1', { content: 'Two words' })]), 'c1')
    expect(text).toContain('This chapter already holds 2 words of draft')
  })

  it('omits upstream summaries when the predecessor has none', () => {
    const chapters = [chapter(0, 'c1'), { ...chapter(1, 'c2'), summary: '' }]
    const canvas = {
      nodes,
      edges: [{ id: 'up', source: 'ch2', target: 'ch1' }],
      viewport: { x: 0, y: 0, zoom: 1 },
    }
    const text = buildCanvasContext(project(canvas, chapters), 'c1')
    expect(text).not.toContain('Wired predecessor')
  })

  it('skips libraries when no name resolver is supplied', () => {
    const canvas = { nodes, edges, viewport: { x: 0, y: 0, zoom: 1 } }
    const text = buildCanvasContext(project(canvas), 'c1')
    expect(text).not.toContain('Libraries wired')
  })

  it('uses the upstream chain of an Each chapter node when no chapter node exists', () => {
    const canvas = {
      nodes: [
        { id: 'step-write', kind: 'step' as const, step: 'write' as const, position: { x: 200, y: 0 } },
        { id: 'custom', kind: 'custom' as const, config: { title: 'Research' }, content: 'Notes on the setting.', position: { x: 100, y: 0 } },
        { id: 'web', kind: 'web' as const, config: { url: 'https://example.com' }, content: 'Fetched page body.', position: { x: 0, y: 0 } },
        { id: 'batch', kind: 'batch' as const, config: { scope: 'unfinished' as const }, position: { x: 400, y: 0 } },
      ],
      edges: [
        { id: 'e1', source: 'web', target: 'custom' },
        { id: 'e2', source: 'custom', target: 'step-write' },
        { id: 'e3', source: 'step-write', target: 'batch' },
      ],
      viewport: { x: 0, y: 0, zoom: 1 },
    }
    const text = buildCanvasContext(project(canvas), 'c1')
    expect(text).toContain('Flows into this chapter')
    expect(text).toContain('Reference material "Research": Notes on the setting.')
    expect(text).toContain('Fetched page body.')
  })

  it('states the scope-driven chain with declared inputs and outputs', () => {
    const canvas = {
      nodes: [
        { id: 'scope', kind: 'batch' as const, config: { scope: 'unfinished' as const }, position: { x: 0, y: 0 } },
        { id: 'bible', kind: 'bible' as const, position: { x: 0, y: 150 } },
        { id: 'plan', kind: 'step' as const, step: 'plan' as const, position: { x: 228, y: 0 } },
        { id: 'write', kind: 'step' as const, step: 'write' as const, position: { x: 456, y: 0 } },
        { id: 'product-ch', kind: 'product' as const, config: { target: 'chapter' as const }, position: { x: 684, y: 0 } },
        { id: 'product-el', kind: 'product' as const, config: { target: 'elements' as const }, position: { x: 684, y: 150 } },
      ],
      edges: [
        { id: 'e1', source: 'scope', target: 'plan' },
        { id: 'e2', source: 'bible', target: 'plan' },
        { id: 'e3', source: 'plan', target: 'write' },
        { id: 'e4', source: 'write', target: 'product-ch' },
        { id: 'e5', source: 'write', target: 'product-el' },
      ],
      viewport: { x: 0, y: 0, zoom: 1 },
    }
    const text = buildCanvasContext(project(canvas), 'c1')
    expect(text).toContain('This scope node drives plan → write for each chapter.')
    expect(text).toContain('Input declared on the canvas: the story bible')
    expect(text).toContain('Output declared on the canvas: the finished text is written into the chapter itself.')
    expect(text).toContain('Output declared on the canvas: element state updates are written back to the story bible')
  })

  it('ignores a batch node whose scope excludes the chapter', () => {    const canvas = {
      nodes: [
        { id: 'step-write', kind: 'step' as const, step: 'write' as const, position: { x: 200, y: 0 } },
        { id: 'batch', kind: 'batch' as const, config: { scope: 'range' as const, from: 2, to: 2 }, position: { x: 400, y: 0 } },
      ],
      edges: [{ id: 'e1', source: 'step-write', target: 'batch' }],
      viewport: { x: 0, y: 0, zoom: 1 },
    }
    expect(buildCanvasContext(project(canvas), 'c1')).toBe('')
  })
})
