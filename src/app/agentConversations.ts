import type { ChatMessage, ProviderModelRef } from '@/types/provider'
import {
  GLOBAL_CHAT_PROJECT_ID,
  type StoredVibeChatMessage,
  type VibeConversationHistoryEntry,
  type VibeConversationTopicSource,
} from '@/services/vibeChatStorage'
import { generateSessionTitle, type SessionTitleInput } from '@/services/agent/sessionTitle'
import { generateId } from '@/lib/id'
import { useStoryProject } from './data'
import { resolveModel } from './modelResolver'

const AGENT_SCOPE_KEY = 'studio-agent'

export interface AgentSessionTitleOptions extends SessionTitleInput {
  modelRef?: ProviderModelRef | null
  signal?: AbortSignal
}

/**
 * Generates a short semantic title for a conversation using the active agent model.
 * Fails softly to '' when no provider is configured or the request fails.
 */
export async function generateAgentSessionTitle(options: AgentSessionTitleOptions): Promise<string> {
  try {
    const { modelRef } = resolveModel('studioAgent', options.modelRef)
    return await generateSessionTitle({
      userPrompt: options.userPrompt,
      assistantReply: options.assistantReply,
      projectName: options.projectName,
      language: options.language,
      modelRef,
      signal: options.signal,
    })
  } catch {
    return ''
  }
}

export interface AgentConversationPorts {
  loadConversation: (key: string) => Promise<StoredVibeChatMessage[]>
  saveConversation: (key: string, messages: StoredVibeChatMessage[]) => Promise<boolean>
  listHistory: () => Promise<VibeConversationHistoryEntry[]>
  listHistoryFor: (projectId: string, directoryPath?: string) => Promise<VibeConversationHistoryEntry[]>
  createSession: (topic?: string) => Promise<VibeConversationHistoryEntry>
  createSessionFor: (projectId: string, directoryPath?: string, topic?: string) => Promise<VibeConversationHistoryEntry>
  renameSession: (
    id: string,
    topic?: string,
    messageCount?: number,
    topicSource?: VibeConversationTopicSource,
  ) => Promise<void>
  renameSessionFor?: (
    projectId: string,
    directoryPath: string | undefined,
    id: string,
    topic: string,
    options?: {
      topicSource?: VibeConversationTopicSource
      onlyIfSourceIn?: Array<VibeConversationTopicSource | undefined>
      updatedAt?: string
    },
  ) => Promise<boolean>
  deleteSession: (id: string) => Promise<boolean>
  deleteSessionFor: (projectId: string, directoryPath: string | undefined, id: string) => Promise<boolean>
  adoptSession: (
    projectId: string,
    directoryPath: string | undefined,
    topic: string,
    messages: StoredVibeChatMessage[],
    topicSource?: VibeConversationTopicSource,
  ) => Promise<VibeConversationHistoryEntry>
}

/**
 * Agent transcripts live in the existing Vibe chat store, scoped per project.
 * Sessions are history entries; each entry's storageKey holds one conversation.
 * A global scope keeps project-less conversations (story creation) in app data.
 */
export function useAgentConversations(options: {
  scopeKey?: string
  global?: boolean
} = {}): AgentConversationPorts {
  const store = useStoryProject()
  const project = () => store.activeProject
  const scopeKey = options.scopeKey ?? AGENT_SCOPE_KEY
  const scope = () => options.global
    ? { projectId: GLOBAL_CHAT_PROJECT_ID, directoryPath: undefined, scopeKey }
    : {
      projectId: project()?.id ?? '',
      directoryPath: project()?.directoryPath,
      scopeKey,
    }

  return {
    loadConversation: async key => {
      const s = scope()
      if (!s.projectId || !key) return []
      const { loadVibeConversation } = await import('./vibe')
      const stored = await loadVibeConversation(s.projectId, s.directoryPath, key)
      return stored?.messages ?? []
    },
    saveConversation: async (key, messages) => {
      const s = scope()
      if (!s.projectId || !key) return false
      const { saveVibeConversation } = await import('./vibe')
      return saveVibeConversation(s.projectId, s.directoryPath, key, messages)
    },
    listHistory: async () => {
      const s = scope()
      if (!s.projectId) return []
      const { listVibeConversationHistory } = await import('./vibe')
      return listVibeConversationHistory(s.projectId, s.directoryPath, s.scopeKey)
    },
    listHistoryFor: async (projectId, directoryPath) => {
      if (!projectId) return []
      const { listVibeConversationHistory } = await import('./vibe')
      return listVibeConversationHistory(projectId, directoryPath, scopeKey)
    },
    createSession: async topic => {
      const s = scope()
      const { createVibeConversationHistoryEntry } = await import('./vibe')
      return createVibeConversationHistoryEntry(s.projectId, s.directoryPath, s.scopeKey, {
        category: 'agent',
        event: 'chat',
        topic,
      })
    },
    createSessionFor: async (projectId, directoryPath, topic) => {
      const { createVibeConversationHistoryEntry } = await import('./vibe')
      return createVibeConversationHistoryEntry(projectId, directoryPath, scopeKey, {
        category: 'agent',
        event: 'chat',
        topic,
      })
    },
    renameSession: async (id, topic, messageCount, topicSource) => {
      const s = scope()
      const { updateVibeConversationHistoryEntry } = await import('./vibe')
      await updateVibeConversationHistoryEntry(s.projectId, s.directoryPath, s.scopeKey, id, {
        ...(topic === undefined ? {} : { topic }),
        ...(topicSource === undefined ? {} : { topicSource }),
        ...(messageCount === undefined ? {} : { messageCount }),
      })
    },
    renameSessionFor: async (projectId, directoryPath, id, topic, renameOptions) => {
      const targetProjectId = options.global ? GLOBAL_CHAT_PROJECT_ID : projectId
      if (!targetProjectId || !id) return false
      const { updateVibeConversationHistoryEntry } = await import('./vibe')
      const updated = await updateVibeConversationHistoryEntry(
        targetProjectId,
        options.global ? undefined : directoryPath,
        scopeKey,
        id,
        {
          topic,
          ...(renameOptions?.topicSource ? { topicSource: renameOptions.topicSource } : {}),
          ...(renameOptions?.updatedAt ? { updatedAt: renameOptions.updatedAt } : {}),
        },
        renameOptions?.onlyIfSourceIn ? { onlyIfSourceIn: renameOptions.onlyIfSourceIn } : undefined,
      )
      return Boolean(updated)
    },
    deleteSession: async id => {
      const s = scope()
      const { removeVibeConversationHistoryEntry } = await import('./vibe')
      return removeVibeConversationHistoryEntry(s.projectId, s.directoryPath, s.scopeKey, id)
    },
    deleteSessionFor: async (projectId, directoryPath, id) => {
      const { removeVibeConversationHistoryEntry } = await import('./vibe')
      return removeVibeConversationHistoryEntry(projectId, directoryPath, scopeKey, id)
    },
    adoptSession: async (targetProjectId, targetDirectoryPath, topic, messages, topicSource) => {
      const {
        createVibeConversationHistoryEntry,
        saveVibeConversation,
        updateVibeConversationHistoryEntry,
      } = await import('./vibe')
      const entry = await createVibeConversationHistoryEntry(targetProjectId, targetDirectoryPath, AGENT_SCOPE_KEY, {
        category: 'agent',
        event: 'chat',
        topic,
        topicSource,
      })
      await saveVibeConversation(targetProjectId, targetDirectoryPath, entry.storageKey, messages)
      await updateVibeConversationHistoryEntry(targetProjectId, targetDirectoryPath, AGENT_SCOPE_KEY, entry.id, {
        topic,
        ...(topicSource ? { topicSource } : {}),
        messageCount: messages.length,
      })
      return entry
    },
  }
}

function messageHistoryText(message: StoredVibeChatMessage): string {
  const contentBlocks = message.workBlocks
    ?.filter(block => block.type === 'content' && block.text?.trim())
    .map(block => block.text.trim())
  if (contentBlocks?.length) return contentBlocks.join('\n\n')
  return message.content
}

/** Converts transcript messages into the shape runAgentLoop expects. */
export function toChatMessages(messages: StoredVibeChatMessage[]): ChatMessage[] {
  return messages
    .filter(message => message.role === 'user' || message.role === 'assistant')
    .map(message => ({ role: message.role, content: messageHistoryText(message) }))
}

/** Wraps a plain chat message for persistence, carrying its work artifacts. */
export function toStoredMessage(
  role: StoredVibeChatMessage['role'],
  content: string,
  reasoning = '',
  extras: Pick<StoredVibeChatMessage, 'toolStatuses' | 'proposals' | 'workBlocks' | 'todoItems'> & {
    id?: string
    timestamp?: string
  } = {},
): StoredVibeChatMessage {
  return {
    id: extras.id || generateId(),
    role,
    content,
    ...(reasoning ? { reasoning } : {}),
    ...(extras.toolStatuses?.length ? { toolStatuses: extras.toolStatuses } : {}),
    ...(extras.workBlocks?.length ? { workBlocks: extras.workBlocks } : {}),
    ...(extras.proposals?.length ? { proposals: extras.proposals } : {}),
    ...(extras.todoItems?.length ? { todoItems: extras.todoItems } : {}),
    timestamp: extras.timestamp || new Date().toISOString(),
  }
}

export const AGENT_SCOPE = AGENT_SCOPE_KEY
