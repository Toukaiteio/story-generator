import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'

const mocks = vi.hoisted(() => ({
  turn: null as null | ((options: any) => Promise<any>),
  saveConversation: vi.fn(async (_key: string, _messages: any[]) => true),
  renameSession: vi.fn(async () => undefined),
  listHistory: vi.fn(async () => [{
    id: 'session-1',
    scopeKey: 'studio-agent',
    storageKey: 'studio-agent.__session__.session-1',
    category: 'agent',
    event: 'chat',
    topic: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messageCount: 0,
  }]),
  loadConversation: vi.fn(async (): Promise<any[]> => []),
  createSession: vi.fn(async () => ({ id: 'session-1', storageKey: 'studio-agent.__session__.session-1' })),
  deleteSession: vi.fn(async () => true),
  applyProposal: vi.fn(async () => undefined),
}))

vi.mock('@/composables/useToast', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }),
}))

vi.mock('@/app', async () => {
  const { reactive } = await import('vue')
  const project = reactive({
    activeProject: {
      id: 'project-1',
      directoryPath: '',
      chapters: [{
        index: 0,
        title: 'Chapter 1',
        content: '',
        outline: { objective: '', conflict: '', keyEvents: [], characterActions: [], infoReveals: [], endingHook: '' },
      }],
      elements: [],
      characters: [],
    },
  })
  const ui = reactive({ vibeModelRef: '', agentYoloMode: false })
  return {
    useStoryProject: () => project,
    useWorkspaceUi: () => ui,
    useAgentConversations: () => ({
      listHistory: mocks.listHistory,
      loadConversation: mocks.loadConversation,
      saveConversation: mocks.saveConversation,
      createSession: mocks.createSession,
      renameSession: mocks.renameSession,
      deleteSession: mocks.deleteSession,
    }),
    runStudioAgentTurn: (options: any) => mocks.turn!(options),
    decodeProviderModelRef: () => null,
    toChatMessages: (list: any[]) => list.map(item => ({ role: item.role, content: item.content })),
    toStoredMessage: (role: string, content: string, reasoning = '', extras: any = {}) => ({
      id: `stored-${role}-${content.length}`,
      role,
      content,
      reasoning,
      ...extras,
      timestamp: new Date().toISOString(),
    }),
    applyStudioProposal: mocks.applyProposal,
  }
})

import { resetStudioAgentState, useStudioAgent } from '../useStudioAgent'

async function flush() {
  await Promise.resolve()
  await Promise.resolve()
  await new Promise(resolve => setTimeout(resolve, 0))
}

describe('useStudioAgent', () => {
  beforeEach(() => {
    resetStudioAgentState()
    mocks.saveConversation.mockClear()
    mocks.renameSession.mockClear()
    mocks.listHistory.mockClear()
    mocks.loadConversation.mockClear()
    mocks.applyProposal.mockClear()
  })

  it('keeps work artifacts in the transcript when a run is stopped', async () => {
    mocks.turn = async (options: any) => {
      options.onToolStatus({ callId: 'tool-1', name: 'write_chapter_draft', status: 'running' })
      options.onToolStatus({ callId: 'tool-1', name: 'write_chapter_draft', status: 'success' })
      void options.onProposal({ kind: 'set_chapter_content', chapterIndex: 1, content: 'Chapter one draft' })
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          const error = new Error('Aborted')
          error.name = 'AbortError'
          reject(error)
        })
      })
    }

    const scope = effectScope()
    const agent = scope.run(() => useStudioAgent())!
    await flush()

    agent.draft.value = 'help me write chapter one'
    const turn = agent.send()
    await flush()

    const assistant = agent.messages.value[1]
    expect(assistant.toolStatuses).toEqual([
      { id: 'tool-1', name: 'write_chapter_draft', status: 'success', detail: undefined },
    ])
    expect(assistant.proposals).toHaveLength(1)

    agent.stop()
    await turn

    const stopped = agent.messages.value[1]
    expect(agent.messages.value).toHaveLength(2)
    expect(stopped.content).toBe('Stopped.')
    expect(stopped.toolStatuses).toHaveLength(1)
    expect(stopped.proposals?.[0].status).toBe('pending')
    expect(agent.proposalLog.value).toHaveLength(1)

    expect(mocks.saveConversation).toHaveBeenCalled()
    const calls = mocks.saveConversation.mock.calls
    const [, stored] = calls[calls.length - 1]
    expect(stored).toHaveLength(2)
    expect(stored[1].toolStatuses).toHaveLength(1)
    expect(stored[1].proposals[0]).toMatchObject({ kind: 'set_chapter_content', status: 'pending' })

    scope.stop()
  })

  it('restores work artifacts when a transcript is reloaded', async () => {
    mocks.loadConversation.mockResolvedValueOnce([
      {
        id: 'm1',
        role: 'assistant',
        content: 'Stopped.',
        timestamp: new Date().toISOString(),
        toolStatuses: [{ id: 't1', name: 'read_chapters', status: 'success' }],
        proposals: [{
          id: 'p1',
          kind: 'set_bible',
          label: 'Update story bible',
          detail: 'theme: grief',
          before: 'theme: unknown',
          status: 'accepted',
          at: new Date().toISOString(),
          payload: { kind: 'set_bible', theme: 'grief' },
        }],
      },
    ])

    const scope = effectScope()
    const agent = scope.run(() => useStudioAgent())!
    await flush()

    expect(agent.messages.value[0].toolStatuses).toHaveLength(1)
    expect(agent.messages.value[0].proposals?.[0].proposal).toMatchObject({ kind: 'set_bible' })
    expect(agent.proposalLog.value[0].status).toBe('accepted')

    scope.stop()
  })

  it('keeps thinking and tool events in the order they happened', async () => {
    mocks.turn = async (options: any) => {
      options.onReasoningToken('Read the bible first.')
      options.onToolStatus({ callId: 't1', name: 'read_story_bible', status: 'running' })
      options.onToolStatus({ callId: 't1', name: 'read_story_bible', status: 'success' })
      options.onReasoningToken('Now update the bible.')
      options.onToolStatus({ callId: 't2', name: 'propose_story_bible', status: 'running' })
      options.onToolStatus({ callId: 't2', name: 'propose_story_bible', status: 'success' })
      return { content: 'Theme updated.', messages: [] }
    }

    const scope = effectScope()
    const agent = scope.run(() => useStudioAgent())!
    await flush()

    agent.draft.value = 'set the theme'
    await agent.send()

    const blocks = agent.messages.value[1].workBlocks ?? []
    expect(blocks.map(block => block.type)).toEqual(['thinking', 'tool', 'thinking', 'tool'])
    expect(blocks[1]).toMatchObject({ toolId: 't1', name: 'read_story_bible', status: 'success' })
    expect(blocks[3]).toMatchObject({ toolId: 't2', name: 'propose_story_bible', status: 'success' })
    expect(blocks[0].text).toContain('Read the bible first')
    expect(blocks[2].text).toContain('Now update the bible')

    const calls = mocks.saveConversation.mock.calls
    const saved = calls[calls.length - 1][1]
    expect(saved[1].workBlocks.map((block: any) => block.type)).toEqual(['reasoning', 'tool', 'reasoning', 'tool'])

    scope.stop()
  })

  it('restores the work timeline in order', async () => {
    mocks.loadConversation.mockResolvedValueOnce([
      {
        id: 'm1',
        role: 'assistant',
        content: 'Done.',
        timestamp: new Date().toISOString(),
        workBlocks: [
          { id: 'b1', type: 'reasoning', text: 'Plan the chapter.', toolId: '' },
          { id: 'b2', type: 'tool', text: '', toolId: 't1', name: 'read_chapters', status: 'success' },
        ],
      },
    ])

    const scope = effectScope()
    const agent = scope.run(() => useStudioAgent())!
    await flush()

    expect(agent.messages.value[0].workBlocks?.map(block => block.type)).toEqual(['thinking', 'tool'])
    expect(agent.messages.value[0].workBlocks?.[1]).toMatchObject({ toolId: 't1', name: 'read_chapters', status: 'success' })

    scope.stop()
  })

  it('drops a reasoning echo from restored transcripts', async () => {
    mocks.loadConversation.mockResolvedValueOnce([
      {
        id: 'm1',
        role: 'assistant',
        content: 'The user asks to fix two words.',
        reasoning: 'The user asks to fix two words.',
        timestamp: new Date().toISOString(),
      },
    ])

    const scope = effectScope()
    const agent = scope.run(() => useStudioAgent())!
    await flush()

    expect(agent.messages.value[0].content).toBe('')
    expect(agent.messages.value[0].reasoning).toBe('The user asks to fix two words.')

    scope.stop()
  })

  it('applies proposals immediately in YOLO mode', async () => {
    mocks.turn = async (options: any) => {
      const decision = await options.onProposal({ kind: 'set_bible', theme: 'grief' })
      expect(decision).toEqual({ accepted: true })
      return { content: 'Theme set.', messages: [] }
    }

    const scope = effectScope()
    const agent = scope.run(() => useStudioAgent())!
    await flush()

    agent.yoloMode.value = true
    agent.draft.value = 'set the theme to grief'
    await agent.send()

    expect(mocks.applyProposal).toHaveBeenCalledTimes(1)
    expect(agent.messages.value[1].proposals?.[0].status).toBe('accepted')
    expect(agent.proposalLog.value[0].status).toBe('accepted')

    scope.stop()
  })

  it('reports a failed save instead of pretending the user accepted', async () => {
    mocks.applyProposal.mockRejectedValueOnce(new Error('disk full'))
    let decision: any = null
    mocks.turn = async (options: any) => {
      decision = await options.onProposal({ kind: 'set_bible', theme: 'grief' })
      return { content: 'done', messages: [] }
    }

    const scope = effectScope()
    const agent = scope.run(() => useStudioAgent())!
    await flush()

    agent.yoloMode.value = true
    agent.draft.value = 'set the theme to grief'
    await agent.send()

    expect(decision).toEqual({ accepted: false, error: 'disk full' })
    expect(agent.messages.value[1].proposals?.[0].status).toBe('failed')
    expect(agent.messages.value[1].proposals?.[0].error).toBe('disk full')
    expect(agent.proposalLog.value[0].status).toBe('failed')

    scope.stop()
  })
})
