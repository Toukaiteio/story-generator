import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'

const mocks = vi.hoisted(() => ({
  run: null as null | ((options: any) => Promise<any>),
  saveConversation: vi.fn(async (_key: string, _messages: any[]) => true),
  renameSession: vi.fn(async () => undefined),
  listHistory: vi.fn(async (): Promise<any[]> => []),
  loadConversation: vi.fn(async (): Promise<any[]> => []),
  createSession: vi.fn(async () => ({ id: 'creation-1', storageKey: 'story-creation.__session__.creation-1' })),
  deleteSession: vi.fn(async () => true),
}))

vi.mock('@/composables/useToast', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }),
}))

vi.mock('@/i18n', () => ({
  translatePhrase: (source: string) => source,
}))

vi.mock('@/app', async () => {
  const { reactive } = await import('vue')
  return {
    useWorkspaceUi: () => reactive({ vibeModelRef: '' }),
    useWritingStyleLibrary: () => ({ styles: [] }),
    useAgentConversations: () => ({
      listHistory: mocks.listHistory,
      loadConversation: mocks.loadConversation,
      saveConversation: mocks.saveConversation,
      createSession: mocks.createSession,
      renameSession: mocks.renameSession,
      deleteSession: mocks.deleteSession,
    }),
    decodeProviderModelRef: () => null,
    runStoryCreationAgent: (options: any) => mocks.run!(options),
    toStoredMessage: (role: string, content: string, _reasoning = '', extras: any = {}) => ({
      id: `stored-${role}-${content.length}`,
      role,
      content,
      ...extras,
      timestamp: new Date().toISOString(),
    }),
  }
})

import { useStoryCreationAgent } from '../useStoryCreationAgent'

async function flush() {
  await Promise.resolve()
  await Promise.resolve()
  await new Promise(resolve => setTimeout(resolve, 0))
}

describe('useStoryCreationAgent', () => {
  beforeEach(() => {
    mocks.saveConversation.mockClear()
    mocks.renameSession.mockClear()
    mocks.listHistory.mockReset()
    mocks.listHistory.mockResolvedValue([])
    mocks.loadConversation.mockReset()
    mocks.loadConversation.mockResolvedValue([])
    mocks.createSession.mockClear()
    mocks.deleteSession.mockClear()
  })

  it('persists the project-less conversation with its work log', async () => {
    mocks.listHistory.mockResolvedValue([{
      id: 'creation-1',
      scopeKey: 'story-creation',
      storageKey: 'story-creation.__session__.creation-1',
      category: 'agent',
      event: 'chat',
      topic: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messageCount: 0,
    }])
    mocks.run = async (options: any) => {
      options.onToolStatus({ callId: 'tool-1', name: 'ask_user', status: 'running' })
      options.onToolStatus({ callId: 'tool-1', name: 'ask_user', status: 'success' })
      return { project: { id: 'project-1' }, content: 'Your story is ready.' }
    }

    const scope = effectScope()
    const agent = scope.run(() => useStoryCreationAgent())!
    await agent.loadSessions()

    agent.draft.value = 'a story about grief'
    const created: string[] = []
    agent.send(id => created.push(id))
    await flush()

    expect(created).toEqual(['project-1'])
    const assistant = agent.messages.value[1]
    expect(assistant.content).toBe('Your story is ready.')
    expect(assistant.toolStatuses).toHaveLength(1)

    const calls = mocks.saveConversation.mock.calls
    expect(calls.length).toBeGreaterThan(0)
    const stored = calls[calls.length - 1][1]
    expect(stored[0]).toMatchObject({ role: 'user', content: 'a story about grief' })
    expect(stored[1].toolStatuses).toHaveLength(1)
    expect(mocks.renameSession).toHaveBeenCalled()

    scope.stop()
  })

  it('restores and deletes stored creation conversations', async () => {
    const entry = {
      id: 'creation-1',
      scopeKey: 'story-creation',
      storageKey: 'story-creation.__session__.creation-1',
      category: 'agent',
      event: 'chat',
      topic: 'a story about grief',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messageCount: 2,
    }
    mocks.listHistory.mockResolvedValueOnce([entry]).mockResolvedValue([])
    mocks.loadConversation.mockResolvedValue([{
      id: 'm1',
      role: 'assistant',
      content: 'Which tone?',
      timestamp: new Date().toISOString(),
      toolStatuses: [{ id: 't1', name: 'ask_user', status: 'success' }],
    }])

    const scope = effectScope()
    const agent = scope.run(() => useStoryCreationAgent())!
    await agent.loadSessions()

    expect(agent.sessions.value).toHaveLength(1)
    expect(agent.messages.value[0].content).toBe('Which tone?')
    expect(agent.messages.value[0].toolStatuses).toHaveLength(1)

    await agent.removeSession('creation-1')
    expect(mocks.deleteSession).toHaveBeenCalledWith('creation-1')
    expect(agent.messages.value).toHaveLength(0)

    scope.stop()
  })
})
