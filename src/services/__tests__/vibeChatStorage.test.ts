import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({
  fs: new Map<string, any>(),
  idb: new Map<string, any>(),
}))

vi.mock('@/lib/idb', () => ({
  idbGetKv: vi.fn(async (key: string) => store.idb.get(key) ?? null),
  idbSetKv: vi.fn(async (key: string, value: any) => {
    store.idb.set(key, structuredClone(value))
    return true
  }),
  idbDeleteKv: vi.fn(async (key: string) => {
    store.idb.delete(key)
    return true
  }),
}))

vi.mock('@/lib/storageManager', () => ({
  readVibeChatFromActiveRoot: vi.fn(async (projectId: string, key: string) => store.fs.get(`${projectId}::${key}`) ?? null),
  writeVibeChatToActiveRoot: vi.fn(async (projectId: string, key: string, payload: any) => {
    store.fs.set(`${projectId}::${key}`, structuredClone(payload))
    return true
  }),
  deleteVibeChatFromActiveRoot: vi.fn(async (projectId: string, key: string) => {
    store.fs.delete(`${projectId}::${key}`)
    return true
  }),
}))

import {
  createVibeConversationHistoryEntry,
  listVibeConversationHistory,
  loadVibeConversation,
  updateVibeConversationHistoryEntry,
} from '../vibeChatStorage'

describe('vibeChatStorage', () => {
  beforeEach(() => {
    store.fs.clear()
    store.idb.clear()
  })

  it('prefers the newer snapshot between FS and IndexedDB', async () => {
    const projectId = 'p1'
    const key = 'studio-agent.__session__.s1'
    const storageKey = `story-generator.vibe-chat.${projectId}.${key}`

    store.fs.set(`${projectId}::${key}`, {
      version: 1,
      projectId,
      key,
      messages: [{ id: 'old', role: 'assistant', content: 'stale fs', timestamp: '2026-01-01T00:00:00.000Z' }],
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    store.idb.set(storageKey, {
      version: 1,
      projectId,
      key,
      messages: [{ id: 'new', role: 'assistant', content: 'fresh idb', timestamp: '2026-01-02T00:00:00.000Z' }],
      updatedAt: '2026-01-02T00:00:00.000Z',
    })

    const newerIdb = await loadVibeConversation(projectId, undefined, key)
    expect(newerIdb?.messages[0].content).toBe('fresh idb')

    store.fs.set(`${projectId}::${key}`, {
      version: 1,
      projectId,
      key,
      messages: [{ id: 'newest', role: 'assistant', content: 'newest fs', timestamp: '2026-01-03T00:00:00.000Z' }],
      updatedAt: '2026-01-03T00:00:00.000Z',
    })

    const newerFs = await loadVibeConversation(projectId, undefined, key)
    expect(newerFs?.messages[0].content).toBe('newest fs')
  })

  it('serializes concurrent history index mutations without losing entries', async () => {
    const [a, b, c] = await Promise.all([
      createVibeConversationHistoryEntry('p1', undefined, 'studio-agent', { category: 'agent', event: 'chat', topic: 'A' }),
      createVibeConversationHistoryEntry('p1', undefined, 'studio-agent', { category: 'agent', event: 'chat', topic: 'B' }),
      createVibeConversationHistoryEntry('p1', undefined, 'studio-agent', { category: 'agent', event: 'chat', topic: 'C' }),
    ])

    await Promise.all([
      updateVibeConversationHistoryEntry('p1', undefined, 'studio-agent', a.id, { messageCount: 2 }),
      updateVibeConversationHistoryEntry('p1', undefined, 'studio-agent', b.id, { messageCount: 4 }),
      updateVibeConversationHistoryEntry('p1', undefined, 'studio-agent', c.id, { messageCount: 6 }),
    ])

    const entries = await listVibeConversationHistory('p1', undefined, 'studio-agent')
    expect(entries).toHaveLength(3)
    expect(Object.fromEntries(entries.map(item => [item.topic, item.messageCount]))).toEqual({
      A: 2,
      B: 4,
      C: 6,
    })
  })
})
