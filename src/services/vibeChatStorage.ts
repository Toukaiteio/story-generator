import { idbDeleteKv, idbGetKv, idbSetKv } from '@/lib/idb'
import {
  deleteVibeChatFromActiveRoot,
  readVibeChatFromActiveRoot,
  writeVibeChatToActiveRoot,
} from '@/lib/storageManager'
import type { ToolCallStatusItem } from '@/components/ui/ToolCallStatus.vue'
import type { AgentTodoItem } from '@/services/agent/todolist'
import { deriveFallbackSessionTitle, type SessionTitleSource } from '@/services/agent/sessionTitle'

export type VibeConversationTopicSource = SessionTitleSource

export interface StoredVibeChatMessageBlock {
  id: string
  type: 'reasoning' | 'tool' | 'content'
  text: string
  toolId: string
  name?: string
  status?: ToolCallStatusItem['status']
  detail?: string
  startedAt?: number
  endedAt?: number
}

export interface StoredAgentProposal {
  id: string
  toolId?: string
  kind: string
  label: string
  detail: string
  before: string
  status: 'pending' | 'accepted' | 'declined' | 'failed'
  at: string
  error?: string
  payload: unknown
}

export interface StoredVibeChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  reasoning?: string
  toolStatuses?: ToolCallStatusItem[]
  workBlocks?: StoredVibeChatMessageBlock[]
  proposals?: StoredAgentProposal[]
  todoItems?: AgentTodoItem[]
  workspaceSnapshot?: unknown
  timestamp: string
  generationDurationMs?: number
}

export interface StoredVibeConversation {
  version: 1
  projectId: string
  key: string
  messages: StoredVibeChatMessage[]
  toolStatuses?: ToolCallStatusItem[]
  todoItems?: AgentTodoItem[]
  updatedAt: string
}

export interface VibeConversationHistoryEntry {
  id: string
  scopeKey: string
  storageKey: string
  category: string
  event: string
  topic: string
  topicSource?: VibeConversationTopicSource
  createdAt: string
  updatedAt: string
  messageCount: number
}

interface StoredVibeConversationHistoryIndex {
  version: 1
  projectId: string
  scopeKey: string
  entries: VibeConversationHistoryEntry[]
  updatedAt: string
}

const STORAGE_PREFIX = 'story-generator.vibe-chat.'
const HISTORY_SUFFIX = '__history__.index'
const SESSION_PREFIX = '__session__'

/** Conversations that are not attached to a project live in the app data dir. */
export const GLOBAL_CHAT_PROJECT_ID = '__global__'

function localStorageKey(projectId: string, key: string) {
  return `${STORAGE_PREFIX}${projectId}.${key}`
}

function historyIndexKey(scopeKey: string) {
  return `${scopeKey}.${HISTORY_SUFFIX}`
}

function sessionStorageKey(scopeKey: string, conversationId: string) {
  return `${scopeKey}.${SESSION_PREFIX}.${conversationId}`
}

function toJsonSafe<T>(value: T): T {
  const seen = new WeakSet<object>()
  return JSON.parse(JSON.stringify(value, (_key, nestedValue) => {
    if (typeof nestedValue === 'bigint') return nestedValue.toString()
    if (typeof nestedValue === 'function' || typeof nestedValue === 'symbol') return undefined
    if (nestedValue && typeof nestedValue === 'object') {
      if (seen.has(nestedValue)) return undefined
      seen.add(nestedValue)
    }
    return nestedValue
  })) as T
}

function normalizeMessage(message: StoredVibeChatMessage): StoredVibeChatMessage {
  return {
    id: String(message.id || ''),
    role: message.role === 'user' || message.role === 'assistant' || message.role === 'system'
      ? message.role
      : 'system',
    content: String(message.content ?? ''),
    reasoning: typeof message.reasoning === 'string' ? message.reasoning : undefined,
    toolStatuses: Array.isArray(message.toolStatuses)
      ? message.toolStatuses.map(normalizeToolStatus)
      : undefined,
    workBlocks: Array.isArray(message.workBlocks)
      ? message.workBlocks
        .map(item => ({
          id: String(item?.id || ''),
          type: item?.type === 'reasoning' || item?.type === 'tool' || item?.type === 'content' ? item.type : 'reasoning',
          text: String(item?.text ?? ''),
          toolId: String(item?.toolId ?? ''),
          ...(typeof item?.name === 'string' ? { name: item.name } : {}),
          ...(item?.status === 'pending' || item?.status === 'running' || item?.status === 'success'
            || item?.status === 'warning' || item?.status === 'error' || item?.status === 'cancelled'
            ? { status: item.status }
            : {}),
          ...(typeof item?.detail === 'string' ? { detail: item.detail } : {}),
          ...(Number.isFinite(Number(item?.startedAt)) ? { startedAt: Number(item.startedAt) } : {}),
          ...(Number.isFinite(Number(item?.endedAt)) ? { endedAt: Number(item.endedAt) } : {}),
        }))
        .filter(item => item.id)
      : undefined,
    proposals: Array.isArray(message.proposals)
      ? message.proposals.map(normalizeProposal).filter((item): item is StoredAgentProposal => Boolean(item))
      : undefined,
    todoItems: Array.isArray(message.todoItems)
      ? message.todoItems.map(normalizeTodoItem)
      : undefined,
    workspaceSnapshot: message.workspaceSnapshot === undefined ? undefined : toJsonSafe(message.workspaceSnapshot),
    timestamp: typeof message.timestamp === 'string' ? message.timestamp : new Date().toISOString(),
    generationDurationMs: typeof message.generationDurationMs === 'number' ? message.generationDurationMs : undefined,
  }
}

function normalizeProposal(item: any): StoredAgentProposal | null {
  if (!item || typeof item !== 'object' || !item.id || !item.payload) return null
  const status = item.status === 'accepted' || item.status === 'declined' || item.status === 'failed'
    ? item.status
    : 'pending'
  return {
    id: String(item.id),
    ...(typeof item.toolId === 'string' && item.toolId ? { toolId: item.toolId } : {}),
    kind: typeof item.kind === 'string' ? item.kind : '',
    label: typeof item.label === 'string' ? item.label : '',
    detail: typeof item.detail === 'string' ? item.detail : '',
    before: typeof item.before === 'string' ? item.before : '',
    status,
    at: typeof item.at === 'string' ? item.at : new Date().toISOString(),
    ...(typeof item.error === 'string' && item.error ? { error: item.error } : {}),
    payload: toJsonSafe(item.payload),
  }
}

function normalizeToolStatus(item: ToolCallStatusItem): ToolCallStatusItem {
  return {
    id: String(item.id || ''),
    name: String(item.name || ''),
    status: item.status === 'pending' || item.status === 'running' || item.status === 'success' || item.status === 'warning' || item.status === 'error' || item.status === 'cancelled'
      ? item.status
      : 'success',
    title: typeof item.title === 'string' ? item.title : undefined,
    description: typeof item.description === 'string' ? item.description : undefined,
    detail: typeof item.detail === 'string' ? item.detail : undefined,
    before: typeof item.before === 'string' ? item.before : undefined,
    after: typeof item.after === 'string' ? item.after : undefined,
  }
}

function normalizeTodoItem(item: AgentTodoItem): AgentTodoItem {
  return {
    id: String(item.id || ''),
    title: String(item.title || ''),
    status: item.status === 'todo' || item.status === 'in_progress' || item.status === 'done' || item.status === 'blocked'
      ? item.status
      : 'todo',
    notes: typeof item.notes === 'string' ? item.notes : undefined,
  }
}

function createConversationId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function normalizeTopicSource(raw: unknown): VibeConversationTopicSource | undefined {
  return raw === 'fallback' || raw === 'auto' || raw === 'manual' ? raw : undefined
}

function normalizeHistoryEntry(raw: any, scopeKey: string): VibeConversationHistoryEntry {
  const id = String(raw?.id || createConversationId())
  const createdAt = typeof raw?.createdAt === 'string' ? raw.createdAt : new Date().toISOString()
  const updatedAt = typeof raw?.updatedAt === 'string' ? raw.updatedAt : createdAt
  const topicSource = normalizeTopicSource(raw?.topicSource)
  return {
    id,
    scopeKey,
    storageKey: typeof raw?.storageKey === 'string' && raw.storageKey.trim()
      ? raw.storageKey.trim()
      : sessionStorageKey(scopeKey, id),
    category: String(raw?.category || ''),
    event: String(raw?.event || ''),
    topic: String(raw?.topic || '').trim(),
    ...(topicSource ? { topicSource } : {}),
    createdAt,
    updatedAt,
    messageCount: Number.isFinite(Number(raw?.messageCount)) ? Math.max(0, Number(raw.messageCount)) : 0,
  }
}

function normalizeHistoryIndex(raw: any, projectId: string, scopeKey: string): StoredVibeConversationHistoryIndex {
  const entries: VibeConversationHistoryEntry[] = Array.isArray(raw?.entries)
    ? raw.entries.map((item: any) => normalizeHistoryEntry(item, scopeKey))
    : []
  return {
    version: 1,
    projectId,
    scopeKey,
    entries: entries.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  }
}

const historyLocks = new Map<string, Promise<unknown>>()

function withHistoryLock<T>(projectId: string, scopeKey: string, task: () => Promise<T>): Promise<T> {
  const lockKey = `${projectId}::${scopeKey}`
  const prev = historyLocks.get(lockKey) ?? Promise.resolve()
  const run = prev.catch(() => undefined).then(task)
  const tail = run.finally(() => {
    if (historyLocks.get(lockKey) === tail) historyLocks.delete(lockKey)
  })
  historyLocks.set(lockKey, tail)
  return run
}

function recordTimestamp(record: StoredVibeConversation | null | undefined): number {
  const parsed = Date.parse(record?.updatedAt ?? '')
  return Number.isFinite(parsed) ? parsed : 0
}

export async function loadVibeConversation(projectId: string, _directoryPath: string | undefined, key: string) {
  if (!projectId || !key) return null

  const storageKey = localStorageKey(projectId, key)
  const [fsRecord, idbRecord] = await Promise.all([
    readVibeChatFromActiveRoot<StoredVibeConversation>(projectId, key),
    idbGetKv<StoredVibeConversation>(storageKey),
  ])

  if (fsRecord && idbRecord) {
    return recordTimestamp(idbRecord) > recordTimestamp(fsRecord) ? idbRecord : fsRecord
  }
  if (fsRecord) return fsRecord
  if (idbRecord) return idbRecord

  try {
    const raw = localStorage.getItem(storageKey)
    return raw ? JSON.parse(raw) as StoredVibeConversation : null
  } catch {
    return null
  }
}

export async function saveVibeConversation(
  projectId: string,
  _directoryPath: string | undefined,
  key: string,
  messages: StoredVibeChatMessage[],
  state: { toolStatuses?: ToolCallStatusItem[]; todoItems?: AgentTodoItem[] } = {}
) {
  if (!projectId || !key) return false

  const payload: StoredVibeConversation = {
    version: 1,
    projectId,
    key,
    messages: messages.map(normalizeMessage),
    toolStatuses: (state.toolStatuses ?? []).map(normalizeToolStatus),
    todoItems: (state.todoItems ?? []).map(normalizeTodoItem),
    updatedAt: new Date().toISOString(),
  }
  const safePayload = toJsonSafe(payload)
  const storageKey = localStorageKey(projectId, key)

  const wroteFs = await writeVibeChatToActiveRoot(projectId, key, safePayload)
  const wroteIdb = await idbSetKv(storageKey, safePayload)

  try {
    localStorage.setItem(storageKey, JSON.stringify(safePayload))
  } catch {
    // Ignore localStorage quota overflow when IndexedDB/FS succeeded.
  }

  return wroteFs || wroteIdb
}

export async function deleteVibeConversation(
  projectId: string,
  _directoryPath: string | undefined,
  key: string
) {
  if (!projectId || !key) return false

  const storageKey = localStorageKey(projectId, key)
  await deleteVibeChatFromActiveRoot(projectId, key)
  await idbDeleteKv(storageKey)

  try {
    localStorage.removeItem(storageKey)
  } catch {
    // Ignore storage removal errors.
  }
  return true
}

async function saveHistoryIndex(
  projectId: string,
  directoryPath: string | undefined,
  scopeKey: string,
  index: StoredVibeConversationHistoryIndex
) {
  const payload: StoredVibeConversationHistoryIndex = {
    ...index,
    projectId,
    scopeKey,
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: [...index.entries].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
  }
  await saveVibeConversation(projectId, directoryPath, historyIndexKey(scopeKey), [
    {
      id: 'history-index',
      role: 'system',
      content: JSON.stringify(payload),
      timestamp: payload.updatedAt,
    },
  ], {})
  return payload
}

async function readHistoryIndexPayload(projectId: string, directoryPath: string | undefined, scopeKey: string) {
  const stored = await loadVibeConversation(projectId, directoryPath, historyIndexKey(scopeKey))
  if (!stored?.messages?.length) return null
  const [indexMessage] = stored.messages
  if (!indexMessage || indexMessage.role !== 'system') return null
  try {
    return JSON.parse(indexMessage.content)
  } catch {
    return null
  }
}

export async function listVibeConversationHistory(projectId: string, directoryPath: string | undefined, scopeKey: string) {
  if (!projectId || !scopeKey) return []
  const payload = await readHistoryIndexPayload(projectId, directoryPath, scopeKey)
  return normalizeHistoryIndex(payload, projectId, scopeKey).entries
}

export async function createVibeConversationHistoryEntry(
  projectId: string,
  directoryPath: string | undefined,
  scopeKey: string,
  metadata: {
    category: string
    event: string
    topic?: string
    topicSource?: VibeConversationTopicSource
  }
) {
  return withHistoryLock(projectId, scopeKey, async () => {
    const entries = await listVibeConversationHistory(projectId, directoryPath, scopeKey)
    const now = new Date().toISOString()
    const topicSource = normalizeTopicSource(metadata.topicSource)
    const entry: VibeConversationHistoryEntry = {
      id: createConversationId(),
      scopeKey,
      storageKey: '',
      category: metadata.category,
      event: metadata.event,
      topic: (metadata.topic || '').trim(),
      ...(topicSource ? { topicSource } : {}),
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
    }
    entry.storageKey = sessionStorageKey(scopeKey, entry.id)
    const nextEntries = [entry, ...entries]
    await saveHistoryIndex(projectId, directoryPath, scopeKey, {
      version: 1,
      projectId,
      scopeKey,
      entries: nextEntries,
      updatedAt: now,
    })
    return entry
  })
}

export async function ensureVibeConversationHistory(
  projectId: string,
  directoryPath: string | undefined,
  scopeKey: string,
  metadata: {
    category: string
    event: string
    topic?: string
  }
) {
  const existing = await listVibeConversationHistory(projectId, directoryPath, scopeKey)
  if (existing.length) return existing

  const legacy = await loadVibeConversation(projectId, directoryPath, scopeKey)
  const created = await createVibeConversationHistoryEntry(projectId, directoryPath, scopeKey, metadata)
  if (legacy) {
    await saveVibeConversation(projectId, directoryPath, created.storageKey, legacy.messages ?? [], {
      toolStatuses: legacy.toolStatuses ?? [],
      todoItems: legacy.todoItems ?? [],
    })
    await updateVibeConversationHistoryEntry(projectId, directoryPath, scopeKey, created.id, {
      messageCount: Array.isArray(legacy.messages) ? legacy.messages.length : 0,
      updatedAt: legacy.updatedAt || new Date().toISOString(),
      topic: metadata.topic || inferTopicFromMessages(legacy.messages),
      topicSource: metadata.topic ? undefined : 'fallback',
    })
  }
  return listVibeConversationHistory(projectId, directoryPath, scopeKey)
}

function inferTopicFromMessages(messages: StoredVibeChatMessage[] | undefined) {
  if (!Array.isArray(messages)) return ''
  const firstUserMessage = messages.find(item => item.role === 'user' && item.content.trim())
  if (!firstUserMessage) return ''
  return deriveFallbackSessionTitle(firstUserMessage.content)
}

export async function updateVibeConversationHistoryEntry(
  projectId: string,
  directoryPath: string | undefined,
  scopeKey: string,
  conversationId: string,
  patch: Partial<Pick<VibeConversationHistoryEntry, 'topic' | 'topicSource' | 'updatedAt' | 'messageCount' | 'category' | 'event'>>,
  options?: { onlyIfSourceIn?: Array<VibeConversationTopicSource | undefined> }
) {
  return withHistoryLock(projectId, scopeKey, async () => {
    const indexPayload = await readHistoryIndexPayload(projectId, directoryPath, scopeKey)
    const index = normalizeHistoryIndex(indexPayload, projectId, scopeKey)
    const entry = index.entries.find(item => item.id === conversationId)
    if (!entry) return null

    if (options?.onlyIfSourceIn && !options.onlyIfSourceIn.includes(entry.topicSource)) {
      return null
    }

    const canUpdateTopic = typeof patch.topic === 'string' && !(
      patch.topicSource === 'fallback'
      && Boolean(entry.topic)
      && entry.topicSource !== 'fallback'
    )
    if (canUpdateTopic) {
      entry.topic = patch.topic!.trim()
      if (patch.topicSource) entry.topicSource = patch.topicSource
    }
    if (typeof patch.category === 'string') entry.category = patch.category
    if (typeof patch.event === 'string') entry.event = patch.event
    if (Number.isFinite(Number(patch.messageCount))) entry.messageCount = Math.max(0, Number(patch.messageCount))
    entry.updatedAt = typeof patch.updatedAt === 'string' ? patch.updatedAt : new Date().toISOString()

    const persisted = await saveHistoryIndex(projectId, directoryPath, scopeKey, index)
    return persisted.entries.find(item => item.id === conversationId) ?? null
  })
}

export async function removeVibeConversationHistoryEntry(
  projectId: string,
  directoryPath: string | undefined,
  scopeKey: string,
  conversationId: string
) {
  return withHistoryLock(projectId, scopeKey, async () => {
    const indexPayload = await readHistoryIndexPayload(projectId, directoryPath, scopeKey)
    const index = normalizeHistoryIndex(indexPayload, projectId, scopeKey)
    const target = index.entries.find(item => item.id === conversationId)
    if (!target) return false

    index.entries = index.entries.filter(item => item.id !== conversationId)
    await saveHistoryIndex(projectId, directoryPath, scopeKey, index)
    await deleteVibeConversation(projectId, directoryPath, target.storageKey)
    return true
  })
}
