import { describe, expect, it } from 'vitest'
import { writeJsonStorage } from '@/lib/storage'
import {
  AGENT_MODEL_STORAGE_KEY,
  loadAgentBindings,
  normalizeChapterPipeline,
  pickModelRefForRole,
} from '../providerHelpers'
import { normalizeChapters, normalizeWritingStyleSnapshot } from '../projectMigrate'

const WRITER = { providerId: 'provider-1', modelId: 'writer-model' }

describe('chapter pipeline setting', () => {
  it('defaults to direct writing', () => {
    expect(normalizeChapterPipeline(undefined)).toBe('direct')
    expect(normalizeChapterPipeline('source')).toBe('source')
    expect(normalizeChapterPipeline('nope')).toBe('direct')
    expect(normalizeChapterPipeline('direct')).toBe('direct')
  })

  it('gives the two stage roles an expert-tier model like the writer they split from', () => {
    const providers = [{
      id: 'provider-1', type: 'openai', name: 'Provider', baseUrl: '', isActive: true,
      models: [
        { id: 'cheap', name: 'cheap', tier: 'standard' },
        { id: 'strong', name: 'strong', tier: 'expert' },
      ],
    }] as any

    expect(pickModelRefForRole(providers, 'author')).toEqual({ providerId: 'provider-1', modelId: 'strong' })
    expect(pickModelRefForRole(providers, 'compiler')).toEqual({ providerId: 'provider-1', modelId: 'strong' })
  })
})

describe('agent model bindings', () => {
  it('lets the author and compiler roles inherit an existing writer binding', () => {
    writeJsonStorage(AGENT_MODEL_STORAGE_KEY, { ...emptyBindings(), writer: WRITER })
    const bindings = loadAgentBindings()

    expect(bindings.author).toEqual(WRITER)
    expect(bindings.compiler).toEqual(WRITER)
    expect(bindings.writer).toEqual(WRITER)
  })

  it('keeps an explicit stage binding over the inherited one', () => {
    const own = { providerId: 'provider-1', modelId: 'prose-model' }
    writeJsonStorage(AGENT_MODEL_STORAGE_KEY, { ...emptyBindings(), writer: WRITER, compiler: own })

    expect(loadAgentBindings().compiler).toEqual(own)
  })
})

function emptyBindings(): Record<string, null> {
  return {
    outline: null, detailer: null, character: null, storyPlanner: null, chapterPlanner: null,
    chapterTitlePlanner: null, writer: null, editingAI: null, proofreader: null, polisher: null,
    relationshipTracker: null, skillAgent: null, studioAgent: null, author: null, compiler: null,
  }
}

describe('chapter source persistence', () => {
  const chapter = {
    id: 'c1', index: 0, title: 'Opening', content: 'Prose', source: '## 节拍 1: 开场\n- 动作: 开门。',
    outline: { objective: '', conflict: '', keyEvents: [], characterActions: [], infoReveals: [], endingHook: '' },
  }

  it('survives the chapter whitelist on load', () => {
    expect(normalizeChapters([chapter])[0].source).toBe('## 节拍 1: 开场\n- 动作: 开门。')
    expect('source' in normalizeChapters([{ ...chapter, source: '  ' }])[0]).toBe(false)
  })

  it('keeps a style snapshot that is reference prose alone', () => {
    const snapshot = normalizeWritingStyleSnapshot({
      id: 'style-1',
      name: 'Voice',
      content: '',
      reference: '参考正文。',
      samples: [{ text: '参考正文。', source: '## 节拍 1: a' }, { text: '', source: '## 节拍 2: b' }],
    }, 'style-1', '')

    expect(snapshot).toMatchObject({
      id: 'style-1',
      reference: '参考正文。',
      samples: [{ text: '参考正文。', source: '## 节拍 1: a' }],
    })
  })
})
