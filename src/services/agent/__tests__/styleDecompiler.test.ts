import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ loop: vi.fn() }))

vi.mock('../loop', () => ({ runAgentLoop: mocks.loop }))
vi.mock('@/services/writingStyle/reference', () => ({ splitReferencePassages: () => ['第一段', '第二段'] }))

import { decompileReference } from '../styleDecompiler'

const SOURCE = '## 节拍 1: 推门\n- 动作: 她推开门。'
const MODEL = { providerId: 'test', modelId: 'decompiler' }
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('decompileReference', () => {
  beforeEach(() => {
    mocks.loop.mockReset()
  })

  it('reports each passage as it settles', async () => {
    const pending: Array<() => void> = []
    mocks.loop.mockImplementation(() => new Promise(resolve => {
      pending.push(() => resolve({ content: SOURCE }))
    }))
    const events: Array<{ done: number; total: number }> = []

    const run = decompileReference('参考文本', {
      modelRef: MODEL,
      onProgress: value => events.push(value),
    })
    await flush()
    expect(events).toEqual([{ done: 0, total: 2 }])
    expect(pending).toHaveLength(2)

    pending[0]()
    await flush()
    expect(events).toEqual([{ done: 0, total: 2 }, { done: 1, total: 2 }])

    pending[1]()
    const samples = await run
    expect(samples).toHaveLength(2)
    expect(events[events.length - 1]).toEqual({ done: 2, total: 2 })
  })

  it('drops a passage that yields no usable source but still counts it as settled', async () => {
    mocks.loop.mockImplementation(async (request: any) => {
      const text = request.prompt + (request.history?.[0]?.content ?? '')
      return { content: text.includes('第一段') ? '这不是源码，只是一段散文。' : SOURCE }
    })
    const events: Array<{ done: number; total: number }> = []

    const samples = await decompileReference('参考文本', {
      modelRef: MODEL,
      onProgress: value => events.push(value),
    })

    expect(samples).toHaveLength(1)
    expect(samples[0].text).toBe('第二段')
    expect(events[events.length - 1]).toEqual({ done: 2, total: 2 })
  })
})
