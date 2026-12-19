import { computed, onScopeDispose, reactive, ref, watch } from 'vue'
import type {
  StoredAgentProposal,
  StoredVibeChatMessage,
  StoredVibeChatMessageBlock,
  VibeConversationHistoryEntry,
} from '@/services/vibeChatStorage'
import type { ToolCallStatusItem } from '@/components/ui/ToolCallStatus.vue'
import type { PiToolStatus } from '@/services/agent/piRuntime'
import type { StudioProposal } from '@/services/agent/studioAgentTools'
import type { StoryProject } from '@/types/project'
import {
  applyStudioProposal,
  decodeProviderModelRef,
  deriveFallbackSessionTitle,
  generateAgentSessionTitle,
  runStoryCreationAgent,
  runStudioAgentTurn,
  toChatMessages,
  toStoredMessage,
  useAgentConversations,
  type AgentTodoItem,
  type StudioAgentQuestion,
  type StudioProposalDecision,
  type VibeConversationTopicSource,
} from '@/app'
import { useStoryProject, useWorkspaceUi } from '@/app'
import { useToast } from '@/composables/useToast'
import { translatePhrase } from '@/i18n'

export type ProposalStatus = 'pending' | 'accepted' | 'declined' | 'failed'

/** A reviewable change, carried by the assistant message that proposed it. */
export interface AgentProposalEntry {
  id: string
  toolId?: string
  label: string
  detail: string
  before: string
  status: ProposalStatus
  at: string
  proposal: StudioProposal
  /** Why applying the change failed; set only when status is failed. */
  error?: string
}

/** One ordered event in the assistant's work timeline. */
export interface AgentWorkBlock {
  id: string
  type: 'thinking' | 'tool' | 'content'
  text?: string
  toolId?: string
  name?: string
  status?: ToolCallStatusItem['status']
  detail?: string
  startedAt?: number
  endedAt?: number
}

export interface AgentMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  reasoning?: string
  timestamp: string
  pending?: boolean
  toolStatuses?: ToolCallStatusItem[]
  workBlocks?: AgentWorkBlock[]
  proposals?: AgentProposalEntry[]
  todoItems?: AgentTodoItem[]
}

export interface PendingQuestion extends StudioAgentQuestion {}

/** Proposal status as shown in the changes panel. */
export interface ProposalLogEntry {
  id: string
  label: string
  before: string
  after: string
  status: ProposalStatus
  at: string
  proposal: StudioProposal
  error?: string
}

const PROPOSAL_LABELS: Record<StudioProposal['kind'], string> = {
  replace_outline: 'Replace story outline',
  set_bible: 'Update story bible',
  create_chapter: 'Add chapter',
  delete_chapter: 'Delete chapter',
  update_chapter_plan: 'Update chapter plan',
  set_chapter_content: 'Write chapter draft',
  set_chapter_source: 'Update chapter source',
  edit_chapter_content: 'Edit chapter prose',
  create_element: 'Add story element',
  update_element: 'Update story element',
  delete_element: 'Delete story element',
  create_character: 'Add character',
  update_character: 'Update character',
  delete_character: 'Delete character',
  save_writing_style: 'Save writing style',
}

function proposalDetail(proposal: StudioProposal): string {
  switch (proposal.kind) {
    case 'replace_outline': return proposal.outline
    case 'set_bible': return Object.entries(proposal).filter(([key]) => key !== 'kind').map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`).join('\n')
    case 'create_chapter': return `${proposal.title}\n${proposal.objective}`
    case 'delete_chapter': return `Chapter ${proposal.chapterIndex}`
    case 'update_chapter_plan': return `Chapter ${proposal.chapterIndex}\n${[proposal.title, proposal.objective, proposal.conflict, proposal.endingHook].filter(Boolean).join('\n')}`
    case 'set_chapter_content': return proposal.content
    case 'set_chapter_source': return proposal.source
    case 'edit_chapter_content': return proposal.edits.map(edit => edit.newText).join('\n\n')
    case 'create_element': return `${proposal.name} (${proposal.elementKind})\n${proposal.summary}`
    case 'update_element': {
      const lines = [
        proposal.newName ? `${proposal.name} -> ${proposal.newName}` : proposal.name,
        proposal.elementKind ? `kind: ${proposal.elementKind}` : '',
        proposal.aliases ? `aliases: ${proposal.aliases.join(', ')}` : '',
        proposal.state ? proposal.state.summary : '',
      ]
      return lines.filter(Boolean).join('\n')
    }
    case 'delete_element': return ''
    case 'create_character': return `${proposal.name} (${proposal.role})\n${[proposal.motivation, proposal.goals].filter(Boolean).join('\n')}`
    case 'update_character': {
      const lines = [
        proposal.newName ? `${proposal.name} -> ${proposal.newName}` : proposal.name,
        proposal.role ? `role: ${proposal.role}` : '',
        proposal.personality ? `personality: ${proposal.personality.join(', ')}` : '',
        proposal.appearance ? `appearance: ${proposal.appearance}` : '',
        proposal.backstory ? `backstory: ${proposal.backstory}` : '',
        proposal.motivation ? `motivation: ${proposal.motivation}` : '',
        proposal.goals ? `goals: ${proposal.goals}` : '',
        proposal.conflicts ? `conflicts: ${proposal.conflicts}` : '',
        proposal.currentState ? `currentState: ${proposal.currentState}` : '',
        proposal.relations ? `relations: ${proposal.relations.map(rel => `${rel.relation} -> ${rel.targetName}`).join(', ')}` : '',
      ]
      return lines.filter(Boolean).join('\n')
    }
    case 'delete_character': return ''
    case 'save_writing_style': {
      const lines = [
        proposal.name,
        proposal.description ?? '',
        proposal.skill?.signature ? `signature: ${proposal.skill.signature}` : '',
        proposal.content,
      ]
      return lines.filter(Boolean).join('\n\n')
    }
  }
}

function chapterAt(project: StoryProject, chapterIndex: number) {
  return project.chapters.find(chapter => chapter.index === chapterIndex - 1) ?? null
}

/** Snapshot of the field a proposal would replace, for a real diff preview. */
function proposalBefore(proposal: StudioProposal, project: StoryProject | null): string {
  if (!project) return ''
  switch (proposal.kind) {
    case 'replace_outline':
      return project.outline || ''
    case 'set_bible':
      return [
        `theme: ${project.theme}`,
        `genre: ${project.genre}`,
        `targetReader: ${project.targetReader}`,
        `summary: ${project.summary}`,
      ].join('\n')
    case 'update_chapter_plan': {
      const chapter = chapterAt(project, proposal.chapterIndex)
      if (!chapter) return ''
      return [chapter.title, chapter.outline.objective, chapter.outline.conflict, chapter.outline.endingHook]
        .filter(Boolean).join('\n')
    }
    case 'set_chapter_content':
      return chapterAt(project, proposal.chapterIndex)?.content ?? ''
    case 'set_chapter_source':
      return chapterAt(project, proposal.chapterIndex)?.source ?? ''
    case 'edit_chapter_content':
      return proposal.edits.map(edit => edit.oldText).join('\n\n')
    case 'save_writing_style':
      return project.style || project.writingStyleSnapshot?.name || ''
    case 'update_character':
    case 'delete_character': {
      const character = (proposal.characterId ? project.characters.find(item => item.id === proposal.characterId) : undefined)
        ?? project.characters.find(item => item.name === proposal.name)
      if (!character) return ''
      return [
        `${character.name} (${character.role})`,
        character.motivation ? `motivation: ${character.motivation}` : '',
        character.goals ? `goals: ${character.goals}` : '',
        character.currentState ? `currentState: ${character.currentState}` : '',
      ].filter(Boolean).join('\n')
    }
    case 'update_element':
    case 'delete_element': {
      const elements = project.elements ?? []
      const element = (proposal.elementId ? elements.find(item => item.id === proposal.elementId) : undefined)
        ?? elements.find(item => item.name === proposal.name)
      if (!element) return ''
      const latest = element.states[element.states.length - 1]
      return [
        `${element.name} (${element.kind})`,
        element.aliases?.length ? `aliases: ${element.aliases.join(', ')}` : '',
        latest ? latest.summary : '',
      ].filter(Boolean).join('\n')
    }
    default:
      return ''
  }
}

function toLogEntry(entry: AgentProposalEntry): ProposalLogEntry {
  return {
    id: entry.id,
    label: entry.label,
    before: entry.before,
    after: entry.detail,
    status: entry.status,
    at: entry.at,
    proposal: entry.proposal,
    ...(entry.error ? { error: entry.error } : {}),
  }
}

function toStoredProposal(entry: AgentProposalEntry): StoredAgentProposal {
  return {
    id: entry.id,
    ...(entry.toolId ? { toolId: entry.toolId } : {}),
    kind: entry.proposal.kind,
    label: entry.label,
    detail: entry.detail,
    before: entry.before,
    status: entry.status,
    at: entry.at,
    ...(entry.error ? { error: entry.error } : {}),
    payload: entry.proposal,
  }
}

function fromStoredProposal(item: StoredAgentProposal): AgentProposalEntry {
  return {
    id: item.id,
    ...(item.toolId ? { toolId: item.toolId } : {}),
    label: item.label,
    detail: item.detail,
    before: item.before,
    status: item.status,
    at: item.at,
    proposal: item.payload as StudioProposal,
    ...(item.error ? { error: item.error } : {}),
  }
}

function toStoredWorkBlock(block: AgentWorkBlock): StoredVibeChatMessageBlock {
  return {
    id: block.id,
    type: block.type === 'thinking' ? 'reasoning' : block.type,
    text: block.text ?? '',
    toolId: block.toolId ?? '',
    ...(block.name ? { name: block.name } : {}),
    ...(block.status ? { status: block.status } : {}),
    ...(block.detail ? { detail: block.detail } : {}),
    ...(block.startedAt ? { startedAt: block.startedAt } : {}),
    ...(block.endedAt ? { endedAt: block.endedAt } : {}),
  }
}

function fromStoredWorkBlock(block: StoredVibeChatMessageBlock): AgentWorkBlock {
  return {
    id: block.id,
    type: block.type === 'reasoning' ? 'thinking' : block.type,
    ...(block.text ? { text: block.text } : {}),
    ...(block.toolId ? { toolId: block.toolId } : {}),
    ...(block.name ? { name: block.name } : {}),
    ...(block.status ? { status: block.status } : {}),
    ...(block.detail ? { detail: block.detail } : {}),
    ...(block.startedAt ? { startedAt: block.startedAt } : {}),
    ...(block.endedAt ? { endedAt: block.endedAt } : {}),
  }
}

/**
 * One agent workspace per app: transcript state is module-level so the
 * persistent workspace sidebar and the Agent view share the same session.
 */
const sessions = ref<VibeConversationHistoryEntry[]>([])
const sessionsByProject = ref<Record<string, VibeConversationHistoryEntry[]>>({})
const creationSessions = ref<VibeConversationHistoryEntry[]>([])
const activeSessionId = ref<string | null>(null)
const messages = ref<AgentMessage[]>([])
const draft = ref('')
const busy = ref(false)
const startedAt = ref<number | null>(null)
const streaming = ref('')
const reasoning = ref('')
const pendingQuestion = ref<PendingQuestion | null>(null)
const proposalLog = ref<ProposalLogEntry[]>([])

let controller: AbortController | null = null
let toolCounter = 0
let questionResolver: ((answer: string) => void) | null = null
const proposalResolvers = new Map<string, (decision: StudioProposalDecision) => void>()
const applyingProposals = new Set<string>()
/** The assistant message currently being written; its work artifacts live on it. */
let activeAssistant: AgentMessage | null = null
let loadingSessions = false
let handoffProjectId: string | null = null
let pendingSelectSessionId: string | null = null
let pendingDraftSession = false
let activeScopes = 0
let projectWatcherBound = false
let legacyCreationMigrated = false
let checkpointTimer: ReturnType<typeof setTimeout> | null = null
let saveChain: Promise<void> = Promise.resolve()
const titleRequestsInFlight = new Set<string>()

function clearCheckpointTimer() {
  if (checkpointTimer !== null) {
    clearTimeout(checkpointTimer)
    checkpointTimer = null
  }
}

/** Test hook: clears the shared transcript state between cases. */
export function resetStudioAgentState() {
  clearCheckpointTimer()
  controller?.abort()
  controller = null
  sessions.value = []
  sessionsByProject.value = {}
  creationSessions.value = []
  activeSessionId.value = null
  messages.value = []
  draft.value = ''
  busy.value = false
  startedAt.value = null
  streaming.value = ''
  reasoning.value = ''
  pendingQuestion.value = null
  proposalLog.value = []
  questionResolver = null
  proposalResolvers.clear()
  applyingProposals.clear()
  activeAssistant = null
  loadingSessions = false
  handoffProjectId = null
  pendingSelectSessionId = null
  pendingDraftSession = false
  activeScopes = 0
  projectWatcherBound = false
  legacyCreationMigrated = false
  saveChain = Promise.resolve()
  titleRequestsInFlight.clear()
}

export function useStudioAgent() {
  const tr = translatePhrase
  const projectStore = useStoryProject()
  const ui = useWorkspaceUi()
  const conversations = useAgentConversations()
  const creationConversations = useAgentConversations({ scopeKey: 'story-creation', global: true })
  const toast = useToast()

  activeScopes += 1
  const project = computed(() => projectStore.activeProject)
  const activeConversations = () => project.value ? conversations : creationConversations
  const canSend = computed(() => !busy.value && !pendingQuestion.value && Boolean(draft.value.trim()))
  const fallbackLanguage = tr('English') === 'English' ? 'English' : '中文'
  /** Encoded model ref shown in the composer; stored alongside other UI prefs. */
  const modelValue = computed({
    get: () => ui.vibeModelRef,
    set: value => { ui.vibeModelRef = value },
  })
  /** Auto-approve mode: proposals apply as soon as the agent makes them. */
  const yoloMode = computed({
    get: () => ui.agentYoloMode,
    set: value => { ui.agentYoloMode = value },
  })

  /** Clears the live run UI only; transcript artifacts stay on their messages. */
  function resetRunState() {
    clearCheckpointTimer()
    streaming.value = ''
    reasoning.value = ''
    pendingQuestion.value = null
    questionResolver = null
    for (const resolve of proposalResolvers.values()) {
      resolve({ accepted: false, error: 'The run stopped before the proposal was decided.' })
    }
    proposalResolvers.clear()
    activeAssistant = null
  }

  function findProposal(id: string): AgentProposalEntry | null {
    for (const message of messages.value) {
      const entry = message.proposals?.find(item => item.id === id)
      if (entry) return entry
    }
    return null
  }

  function toAgentMessage(message: StoredVibeChatMessage): AgentMessage {
    const content = message.content ?? ''
    const reasoning = message.reasoning
    return {
      id: message.id,
      role: message.role === 'assistant' ? 'assistant' : 'user',
      // Older transcripts may have the reasoning echoed into content by the
      // provider compat layer; never show that echo as the assistant's prose.
      content: reasoning && content.trim() === reasoning.trim() ? '' : content,
      reasoning,
      timestamp: message.timestamp,
      toolStatuses: message.toolStatuses?.length ? message.toolStatuses : undefined,
      workBlocks: message.workBlocks?.length
        ? message.workBlocks.map(fromStoredWorkBlock).filter((block): block is AgentWorkBlock => Boolean(block))
        : undefined,
      proposals: message.proposals?.length ? message.proposals.map(fromStoredProposal) : undefined,
      todoItems: message.todoItems?.length ? message.todoItems : undefined,
    }
  }

  function findCreatedProjectFromMessages(stored: StoredVibeChatMessage[]): StoryProject | null {
    const list = projectStore.projects ?? []
    if (!list.length) return null
    const completedCreation = stored.some(msg =>
      msg.toolStatuses?.some(tool => tool.name === 'create_story' && tool.status === 'success'),
    )
    if (!completedCreation) return null
    const assistantText = stored
      .filter(msg => msg.role === 'assistant')
      .flatMap(msg => [
        msg.content,
        ...(msg.workBlocks?.filter(block => block.type === 'content').map(block => block.text) ?? []),
      ])
      .join('\n')
    const matched = list.find(item =>
      item.name
      && (assistantText.includes(`《${item.name}》`)
        || assistantText.includes(`"${item.name}"`)
        || assistantText.includes(`「${item.name}」`)),
    )
    if (matched) return matched
    return list.length === 1 ? list[0] : null
  }

  async function migrateLegacyCreationSessions() {
    if (legacyCreationMigrated) return
    try {
      const legacyEntries = await creationConversations.listHistory()
      if (!legacyEntries.length) {
        legacyCreationMigrated = true
        return
      }
      if (!projectStore.projects?.length) return
      legacyCreationMigrated = true
      for (const entry of legacyEntries) {
        if (!entry.messageCount) continue
        const stored = await creationConversations.loadConversation(entry.storageKey)
        const target = findCreatedProjectFromMessages(stored)
        if (!target) continue
        await conversations.adoptSession(
          target.id,
          target.directoryPath,
          entry.topic || target.name,
          stored,
          entry.topicSource,
        )
        await creationConversations.deleteSession(entry.id).catch(() => false)
      }
    } catch {
      // Keep startup resilient if legacy migration cannot inspect storage.
    }
  }

  function syncActiveBucket() {
    if (project.value) {
      sessionsByProject.value = { ...sessionsByProject.value, [project.value.id]: sessions.value }
    } else {
      creationSessions.value = sessions.value
    }
  }

  async function loadAllProjectSessions() {
    const list = projectStore.projects ?? []
    const [creationList, ...projectLists] = await Promise.all([
      creationConversations.listHistory().catch(() => [] as VibeConversationHistoryEntry[]),
      ...list.map(item =>
        conversations.listHistoryFor(item.id, item.directoryPath).catch(() => [] as VibeConversationHistoryEntry[]),
      ),
    ])
    creationSessions.value = creationList
    const next: Record<string, VibeConversationHistoryEntry[]> = {}
    list.forEach((item, index) => {
      next[item.id] = projectLists[index] ?? []
    })
    sessionsByProject.value = next
  }

  async function loadSessions() {
    if (loadingSessions) return
    loadingSessions = true
    try {
      await migrateLegacyCreationSessions()
      const store = activeConversations()
      sessions.value = await store.listHistory()
      const preferred = pendingSelectSessionId
      pendingSelectSessionId = null
      const startDraft = pendingDraftSession
      pendingDraftSession = false
      if (startDraft) {
        activeSessionId.value = null
      } else if (!project.value) {
        if (preferred && sessions.value.some(item => item.id === preferred)) {
          activeSessionId.value = preferred
        } else {
          activeSessionId.value = null
        }
      } else {
        if (preferred && sessions.value.some(item => item.id === preferred)) {
          activeSessionId.value = preferred
        } else if (!activeSessionId.value || !sessions.value.some(item => item.id === activeSessionId.value)) {
          activeSessionId.value = sessions.value[0]?.id ?? null
        }
      }
      syncActiveBucket()
      await loadActiveConversation(activeSessionId.value)
      void loadAllProjectSessions()
    } finally {
      loadingSessions = false
    }
  }

  async function loadActiveConversation(id: string | null) {
    if (!id) {
      messages.value = []
      proposalLog.value = []
      return
    }
    const entry = sessions.value.find(item => item.id === id)
    if (!entry) {
      if (id === activeSessionId.value) {
        messages.value = []
        proposalLog.value = []
      }
      return
    }
    const stored = await activeConversations().loadConversation(entry.storageKey)
    if (id !== activeSessionId.value || busy.value) return
    messages.value = stored.map(toAgentMessage)
    proposalLog.value = messages.value.flatMap(message => (message.proposals ?? []).map(toLogEntry))
  }

  async function ensureSession() {
    if (activeSessionId.value && sessions.value.some(item => item.id === activeSessionId.value)) return
    const store = activeConversations()
    const created = await store.createSession()
    activeSessionId.value = created.id
    const list = await store.listHistory()
    sessions.value = list.some(item => item.id === created.id) ? list : [created, ...list]
    syncActiveBucket()
  }

  function hasPendingProgress(message: AgentMessage): boolean {
    return Boolean(
      message.toolStatuses?.length
      || message.workBlocks?.length
      || message.proposals?.length
      || message.todoItems?.length
      || message.reasoning?.trim()
      || (message === activeAssistant && (streaming.value.trim() || reasoning.value.trim())),
    )
  }

  function serializeMessages(options: { includePending?: boolean } = {}): StoredVibeChatMessage[] {
    return messages.value
      .filter(message => !message.pending || (Boolean(options.includePending) && hasPendingProgress(message)))
      .map(message => {
        const isLive = Boolean(message.pending && message === activeAssistant)
        const content = message.content || (isLive ? streaming.value.trim() : '')
        const reasoningText = message.reasoning || (isLive ? reasoning.value.trim() || undefined : undefined)
        return toStoredMessage(message.role, content, reasoningText, {
          id: message.id,
          timestamp: message.timestamp,
          toolStatuses: message.toolStatuses,
          workBlocks: message.workBlocks?.map(toStoredWorkBlock),
          proposals: (message.proposals ?? []).map(toStoredProposal),
          todoItems: message.todoItems,
        })
      })
  }

  function saveActive(options: { includePending?: boolean } = {}): Promise<void> {
    if (!messages.value.length) return Promise.resolve()
    const run = saveChain.catch(() => undefined).then(async () => {
      if (!messages.value.length) return
      await ensureSession()
      const store = activeConversations()
      const entry = sessions.value.find(item => item.id === activeSessionId.value)
      if (!entry) return
      const stored = serializeMessages(options)
      await store.saveConversation(entry.storageKey, stored)
      const shouldWriteFallback = !entry.topic || entry.topicSource === 'fallback'
      await store.renameSession(
        entry.id,
        shouldWriteFallback ? deriveTopic(messages.value) : undefined,
        stored.length,
        shouldWriteFallback ? 'fallback' : undefined,
      )
      sessions.value = await store.listHistory()
      syncActiveBucket()
    })
    saveChain = run
    return run
  }

  function scheduleCheckpoint(immediate = false) {
    if (!busy.value || !activeAssistant) return
    if (immediate) {
      clearCheckpointTimer()
      void saveActive({ includePending: true })
      return
    }
    if (checkpointTimer !== null) return
    checkpointTimer = setTimeout(() => {
      checkpointTimer = null
      if (busy.value && activeAssistant) void saveActive({ includePending: true })
    }, 1500)
  }

  function deriveTopic(list: AgentMessage[]): string {
    const first = list.find(message => message.role === 'user')
    return first ? deriveFallbackSessionTitle(first.content) : ''
  }

  function applyTopicToList(
    list: VibeConversationHistoryEntry[],
    sessionId: string,
    topic: string,
    topicSource: VibeConversationTopicSource,
  ): VibeConversationHistoryEntry[] {
    let changed = false
    const next = list.map(item => {
      if (item.id !== sessionId) return item
      if (item.topicSource && item.topicSource !== 'fallback') return item
      changed = true
      return { ...item, topic, topicSource }
    })
    return changed ? next : list
  }

  function applyGeneratedTopic(
    target: { isGlobal: boolean; projectId: string; sessionId: string },
    topic: string,
  ) {
    if (target.isGlobal) {
      creationSessions.value = applyTopicToList(creationSessions.value, target.sessionId, topic, 'auto')
      if (!project.value) sessions.value = applyTopicToList(sessions.value, target.sessionId, topic, 'auto')
      return
    }
    const existing = sessionsByProject.value[target.projectId]
    if (existing) {
      sessionsByProject.value = {
        ...sessionsByProject.value,
        [target.projectId]: applyTopicToList(existing, target.sessionId, topic, 'auto'),
      }
    }
    if (project.value?.id === target.projectId) {
      sessions.value = applyTopicToList(sessions.value, target.sessionId, topic, 'auto')
    }
  }

  function scheduleSessionTitleGeneration(params: {
    targetProject: StoryProject | null
    sessionId: string | null
    userPrompt: string
    assistantReply: string
    modelRefValue: string
  }) {
    const { targetProject, sessionId, userPrompt, assistantReply, modelRefValue } = params
    if (!sessionId || !userPrompt.trim()) return
    const reply = assistantReply.trim()
    if (!reply || reply === '(no response)') return
    const userTurns = messages.value.filter(message => message.role === 'user').length
    if (userTurns !== 1) return

    const isGlobal = !targetProject
    const projectId = targetProject?.id ?? ''
    const directoryPath = targetProject?.directoryPath
    const bucket = isGlobal
      ? creationSessions.value
      : (sessionsByProject.value[projectId] ?? (project.value?.id === projectId ? sessions.value : []))
    const entry = bucket.find(item => item.id === sessionId)
      ?? (activeSessionId.value === sessionId ? sessions.value.find(item => item.id === sessionId) : undefined)
    if (entry?.topic && entry.topicSource !== 'fallback') return

    const requestKey = `${isGlobal ? '__global__' : projectId}::${sessionId}`
    if (titleRequestsInFlight.has(requestKey)) return
    titleRequestsInFlight.add(requestKey)

    const targetStore = isGlobal ? creationConversations : conversations
    const targetUpdatedAt = entry?.updatedAt
    const language = targetProject?.language || fallbackLanguage
    const modelRef = decodeProviderModelRef(modelRefValue)

    void generateAgentSessionTitle({
      userPrompt,
      assistantReply: reply,
      projectName: targetProject?.name,
      language,
      modelRef,
    })
      .then(async title => {
        if (!title) return
        let updated = false
        if (targetStore.renameSessionFor) {
          updated = await targetStore.renameSessionFor(projectId, directoryPath, sessionId, title, {
            topicSource: 'auto',
            onlyIfSourceIn: ['fallback', undefined],
            updatedAt: targetUpdatedAt,
          })
        } else if (activeSessionId.value === sessionId && (project.value?.id ?? '') === projectId) {
          await targetStore.renameSession(sessionId, title, undefined, 'auto')
          updated = true
        }
        if (updated) {
          applyGeneratedTopic({ isGlobal, projectId, sessionId }, title)
        }
      })
      .catch(() => {
        // Keep the fallback title when background title generation fails.
      })
      .finally(() => {
        titleRequestsInFlight.delete(requestKey)
      })
  }

  async function selectSession(id: string) {
    if (busy.value || id === activeSessionId.value) return
    await saveActive()
    activeSessionId.value = id
    resetRunState()
    await loadActiveConversation(id)
  }

  async function newSession() {
    if (busy.value) return
    await saveActive()
    activeSessionId.value = null
    messages.value = []
    proposalLog.value = []
    resetRunState()
  }

  async function removeSession(id: string) {
    if (busy.value) return
    if (activeSessionId.value !== id) await saveActive()
    const store = activeConversations()
    await store.deleteSession(id)
    sessions.value = await store.listHistory()
    syncActiveBucket()
    if (activeSessionId.value === id) {
      activeSessionId.value = sessions.value[0]?.id ?? null
      proposalLog.value = []
      await loadActiveConversation(activeSessionId.value)
    }
  }

  async function selectProjectSession(targetProjectId: string | null, sessionId: string) {
    if (busy.value) return
    if (targetProjectId === (project.value?.id ?? null)) {
      await selectSession(sessionId)
      return
    }
    await saveActive()
    pendingSelectSessionId = sessionId
    projectStore.setActiveProject(targetProjectId)
  }

  async function newProjectSession(targetProjectId: string | null) {
    if (busy.value) return
    if (targetProjectId === (project.value?.id ?? null)) {
      await newSession()
      return
    }
    await saveActive()
    if (!targetProjectId) {
      pendingSelectSessionId = null
      pendingDraftSession = true
      projectStore.setActiveProject(null)
      return
    }
    const target = (projectStore.projects ?? []).find(item => item.id === targetProjectId)
    if (!target) return
    pendingSelectSessionId = null
    pendingDraftSession = true
    projectStore.setActiveProject(target.id)
  }

  async function removeProjectSession(targetProjectId: string | null, sessionId: string) {
    if (busy.value) return
    if (targetProjectId === (project.value?.id ?? null)) {
      await removeSession(sessionId)
      return
    }
    if (!targetProjectId) {
      await creationConversations.deleteSession(sessionId)
      creationSessions.value = await creationConversations.listHistory()
      return
    }
    const target = (projectStore.projects ?? []).find(item => item.id === targetProjectId)
    if (!target) return
    await conversations.deleteSessionFor(target.id, target.directoryPath, sessionId)
    const list = await conversations.listHistoryFor(target.id, target.directoryPath)
    sessionsByProject.value = { ...sessionsByProject.value, [target.id]: list }
  }

  function workBlocksOf(target: AgentMessage): AgentWorkBlock[] {
    return target.workBlocks ?? (target.workBlocks = [])
  }

  function openThinkingBlock(): AgentWorkBlock | null {
    const target = activeAssistant
    if (!target) return null
    closeContentBlock()
    const blocks = workBlocksOf(target)
    const last = blocks[blocks.length - 1]
    if (last?.type === 'thinking' && !last.endedAt) return last
    const block: AgentWorkBlock = {
      id: `thinking-${++toolCounter}`,
      type: 'thinking',
      text: '',
      startedAt: Date.now(),
    }
    blocks.push(block)
    return block
  }

  function closeThinkingBlock() {
    const blocks = activeAssistant?.workBlocks
    const last = blocks?.[blocks.length - 1]
    if (last?.type === 'thinking' && !last.endedAt) last.endedAt = Date.now()
  }

  function closeContentBlock() {
    const blocks = activeAssistant?.workBlocks
    const last = blocks?.[blocks.length - 1]
    if (last?.type === 'content' && !last.endedAt) last.endedAt = Date.now()
  }

  function appendContentToken(token: string) {
    closeThinkingBlock()
    const target = activeAssistant
    if (!target || !token) return
    const blocks = workBlocksOf(target)
    const last = blocks[blocks.length - 1]
    if (last?.type === 'content' && !last.endedAt) {
      last.text = (last.text ?? '') + token
      return
    }
    blocks.push({
      id: `content-${++toolCounter}`,
      type: 'content',
      text: token,
      startedAt: Date.now(),
    })
  }

  function appendTrailingResultContent(target: AgentMessage, finalContent: string) {
    const trimmed = finalContent.trim()
    const blocks = target.workBlocks
    if (!trimmed || !blocks?.some(block => block.type === 'content' && block.text?.trim())) return
    const last = [...blocks].reverse().find(block => block.type === 'content' && block.text?.trim())
    const lastIsContent = blocks[blocks.length - 1]?.type === 'content'
    if (lastIsContent && last?.text?.includes(trimmed)) return
    const now = Date.now()
    blocks.push({
      id: `content-${++toolCounter}`,
      type: 'content',
      text: trimmed,
      startedAt: now,
      endedAt: now,
    })
  }

  function onToolStatus(status: PiToolStatus) {
    const target = activeAssistant
    if (!target) return
    const list = target.toolStatuses ?? (target.toolStatuses = [])
    const id = status.callId || `tool-${++toolCounter}`
    const mapped: ToolCallStatusItem = {
      id,
      name: status.name,
      status: status.status,
      detail: status.detail,
    }
    const existing = list.find(item => item.id === id)
    if (existing) Object.assign(existing, mapped)
    else list.push(mapped)

    if (status.status === 'running') {
      closeThinkingBlock()
      closeContentBlock()
    }
    const blocks = workBlocksOf(target)
    const existingBlock = blocks.find(block => block.type === 'tool' && block.toolId === id)
    const now = Date.now()
    if (existingBlock) {
      existingBlock.name = status.name
      existingBlock.status = mapped.status
      existingBlock.detail = mapped.detail
      if (status.status !== 'running') existingBlock.endedAt = now
    } else {
      closeThinkingBlock()
      closeContentBlock()
      blocks.push({
        id: `work-${id}`,
        type: 'tool',
        toolId: id,
        name: status.name,
        status: mapped.status,
        detail: mapped.detail,
        startedAt: now,
        ...(status.status !== 'running' ? { endedAt: now } : {}),
      })
    }
    if (status.status !== 'running') scheduleCheckpoint(true)
  }

  function askQuestion(question: StudioAgentQuestion): Promise<string> {
    pendingQuestion.value = question
    return new Promise<string>(resolve => { questionResolver = resolve })
  }

  function syncProposalLog(entry: AgentProposalEntry) {
    proposalLog.value = proposalLog.value.map(item => item.id === entry.id ? toLogEntry(entry) : item)
  }

  function markProposalFailed(entry: AgentProposalEntry, error: string): StudioProposalDecision {
    entry.status = 'failed'
    entry.error = error
    syncProposalLog(entry)
    toast.error(error)
    return { accepted: false, error }
  }

  function proposeChange(proposal: StudioProposal, toolId?: string): Promise<StudioProposalDecision> {
    const id = `proposal-${++toolCounter}`
    const auto = yoloMode.value
    const entry = reactive<AgentProposalEntry>({
      id,
      ...(toolId ? { toolId } : {}),
      label: PROPOSAL_LABELS[proposal.kind],
      detail: proposalDetail(proposal),
      before: proposalBefore(proposal, project.value),
      status: 'pending',
      at: new Date().toISOString(),
      proposal,
    })
    const target = activeAssistant
    if (target) (target.proposals ?? (target.proposals = [])).push(entry)
    proposalLog.value = [...proposalLog.value, toLogEntry(entry)]
    if (auto) {
      const currentProject = project.value
      if (!currentProject) {
        const result = markProposalFailed(entry, 'No active project is loaded.')
        scheduleCheckpoint(true)
        return Promise.resolve(result)
      }
      return applyStudioProposal(currentProject, proposal)
        .then(() => {
          entry.status = 'accepted'
          syncProposalLog(entry)
          scheduleCheckpoint(true)
          return { accepted: true }
        })
        .catch((error: any) => {
          const result = markProposalFailed(entry, error?.message || 'Failed to apply change')
          scheduleCheckpoint(true)
          return result
        })
    }
    scheduleCheckpoint(true)
    return new Promise<StudioProposalDecision>(resolve => { proposalResolvers.set(id, resolve) })
  }

  function answerQuestion(answer: string) {
    questionResolver?.(answer.trim() || '(no answer)')
    questionResolver = null
    pendingQuestion.value = null
  }

  function skipQuestion() {
    answerQuestion('(skipped)')
  }

  async function decideProposal(id: string, accepted: boolean) {
    const entry = findProposal(id)
    if (!entry || entry.status !== 'pending' || applyingProposals.has(id)) return
    const resolver = proposalResolvers.get(id)
    proposalResolvers.delete(id)
    if (!accepted) {
      entry.status = 'declined'
      syncProposalLog(entry)
      void saveActive({ includePending: busy.value })
      resolver?.({ accepted: false, declined: true })
      return
    }
    const currentProject = project.value
    applyingProposals.add(id)
    try {
      if (!currentProject) {
        const result = markProposalFailed(entry, 'No active project is loaded.')
        void saveActive({ includePending: busy.value })
        resolver?.(result)
        return
      }
      await applyStudioProposal(currentProject, entry.proposal)
      entry.status = 'accepted'
      delete entry.error
      syncProposalLog(entry)
      void saveActive({ includePending: busy.value })
      resolver?.({ accepted: true })
      toast.success('Change applied')
    } catch (error: any) {
      const result = markProposalFailed(entry, error?.message || 'Failed to apply change')
      void saveActive({ includePending: busy.value })
      resolver?.(result)
    } finally {
      applyingProposals.delete(id)
    }
  }

  async function send(onCreated?: (projectId: string) => void) {
    const prompt = draft.value.trim()
    if (!prompt || busy.value || pendingQuestion.value) return
    draft.value = ''
    const currentProject = project.value
    const history = toChatMessages(messages.value.map(message => ({
      id: message.id,
      role: message.role,
      content: message.content,
      reasoning: message.reasoning,
      workBlocks: message.workBlocks?.map(toStoredWorkBlock),
      timestamp: message.timestamp,
    })))

    const now = Date.now()
    busy.value = true
    startedAt.value = now
    resetRunState()
    messages.value = [
      ...messages.value,
      {
        id: `agent-${now}-u`,
        role: 'user',
        content: prompt,
        timestamp: new Date().toISOString(),
      },
      {
        id: `agent-${now}-a`,
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString(),
        pending: true,
      },
    ]
    const assistant = messages.value[messages.value.length - 1]
    activeAssistant = assistant
    controller = new AbortController()
    await saveActive()

    let resultReasoning = ''
    let createdProject: StoryProject | null = null
    let turnSucceeded = false
    const modelRefValue = ui.vibeModelRef
    try {
      if (currentProject) {
        const result = await runStudioAgentTurn({
          prompt,
          history,
          project: currentProject,
          getProject: () => project.value,
          modelRef: decodeProviderModelRef(ui.vibeModelRef),
          autoApprove: yoloMode.value,
          signal: controller.signal,
          onToken: token => {
            streaming.value += token
            appendContentToken(token)
            scheduleCheckpoint()
          },
          onReasoningToken: token => {
            reasoning.value += token
            const block = openThinkingBlock()
            if (block) block.text = (block.text ?? '') + token
            scheduleCheckpoint()
          },
          onToolStatus,
          onTodoList: items => {
            assistant.todoItems = items
            scheduleCheckpoint(true)
          },
          onQuestion: askQuestion,
          onProposal: proposeChange,
        })
        if (result.todoItems?.length) assistant.todoItems = result.todoItems
        assistant.content = result.content.trim() || streaming.value.trim() || '(no response)'
        appendTrailingResultContent(assistant, result.content)
        resultReasoning = result.messages
          .filter(message => message.role === 'assistant')
          .map(message => message.reasoning_content ?? '')
          .filter(Boolean)
          .join('\n')
        turnSucceeded = true
      } else {
        const result = await runStoryCreationAgent({
          prompt,
          history,
          language: fallbackLanguage,
          format: 'plaintext',
          modelRef: decodeProviderModelRef(ui.vibeModelRef),
          signal: controller.signal,
          onToken: token => {
            streaming.value += token
            appendContentToken(token)
            scheduleCheckpoint()
          },
          onReasoningToken: token => {
            reasoning.value += token
            const block = openThinkingBlock()
            if (block) block.text = (block.text ?? '') + token
            scheduleCheckpoint()
          },
          onToolStatus,
          onQuestion: askQuestion,
        })
        assistant.content = result.content.trim() || streaming.value.trim() || tr('Your story is ready.')
        appendTrailingResultContent(assistant, result.content)
        createdProject = result.project
        turnSucceeded = true
      }
    } catch (error: any) {
      if (error?.name === 'AbortError' && assistant.todoItems?.some(item => item.status === 'in_progress')) {
        assistant.todoItems = assistant.todoItems.map(item =>
          item.status === 'in_progress' ? { ...item, status: 'blocked' } : item,
        )
      }
      if (error?.name !== 'AbortError') toast.error(error?.message || (currentProject ? 'Agent failed' : 'Creation failed'))
      assistant.content = streaming.value.trim()
        || (error?.name === 'AbortError'
          ? 'Stopped.'
          : (currentProject ? 'The agent could not finish this turn.' : 'The agent could not finish creating this story.'))
    } finally {
      closeThinkingBlock()
      closeContentBlock()
      const finalReasoning = (reasoning.value.trim() || resultReasoning).trim()
      if (finalReasoning && assistant.workBlocks?.length) {
        const emptyThinking = [...assistant.workBlocks].reverse().find(block => block.type === 'thinking' && !block.text?.trim())
        if (emptyThinking) emptyThinking.text = finalReasoning
      }
      assistant.reasoning = finalReasoning || undefined
      assistant.pending = false
      busy.value = false
      startedAt.value = null
      controller = null
      resetRunState()

      if (createdProject) {
        const existingCreationEntry = sessions.value.find(item => item.id === activeSessionId.value)
        const hasLockedCreationTitle = Boolean(existingCreationEntry?.topic && existingCreationEntry.topicSource !== 'fallback')
        const topic = hasLockedCreationTitle
          ? existingCreationEntry!.topic
          : (deriveTopic(messages.value) || createdProject.name)
        const topicSource: VibeConversationTopicSource = hasLockedCreationTitle
          ? (existingCreationEntry!.topicSource ?? 'auto')
          : 'fallback'
        let adoptedId: string | null = null
        try {
          const adopted = await conversations.adoptSession(
            createdProject.id,
            createdProject.directoryPath,
            topic,
            serializeMessages(),
            topicSource,
          )
          adoptedId = adopted.id
          if (activeSessionId.value) {
            await creationConversations.deleteSession(activeSessionId.value).catch(() => false)
          }
        } catch {
          // Even if adopting history fails, still switch into the newly created project.
        }
        handoffProjectId = createdProject.id
        if (adoptedId) activeSessionId.value = adoptedId
        projectStore.setActiveProject(createdProject.id)
        sessions.value = await conversations.listHistory().catch(() => [])
        syncActiveBucket()
        void loadAllProjectSessions()
        if (turnSucceeded && adoptedId && !hasLockedCreationTitle) {
          scheduleSessionTitleGeneration({
            targetProject: createdProject,
            sessionId: adoptedId,
            userPrompt: prompt,
            assistantReply: assistant.content,
            modelRefValue,
          })
        }
        toast.success(tr('Story created'))
        onCreated?.(createdProject.id)
      } else {
        await saveActive()
        if (turnSucceeded) {
          scheduleSessionTitleGeneration({
            targetProject: currentProject,
            sessionId: activeSessionId.value,
            userPrompt: prompt,
            assistantReply: assistant.content,
            modelRefValue,
          })
        }
      }
    }
  }

  function stop() {
    controller?.abort()
  }

  if (!projectWatcherBound) {
    projectWatcherBound = true
    watch(() => projectStore.projects?.length, len => {
      if (len && !legacyCreationMigrated) void migrateLegacyCreationSessions()
      if (len) void loadAllProjectSessions()
    })
    watch(() => project.value?.id, id => {
      if (id && id === handoffProjectId) {
        handoffProjectId = null
        return
      }
      if (busy.value) controller?.abort()
      activeSessionId.value = null
      messages.value = []
      proposalLog.value = []
      void loadSessions()
    }, { immediate: true })
  }

  onScopeDispose(() => {
    activeScopes = Math.max(0, activeScopes - 1)
    if (activeScopes === 0) {
      projectWatcherBound = false
      controller?.abort()
      void saveActive()
    }
  })

  return {
    sessions,
    sessionsByProject,
    creationSessions,
    activeSessionId,
    messages,
    draft,
    busy,
    startedAt,
    streaming,
    reasoning,
    pendingQuestion,
    proposalLog,
    canSend,
    modelValue,
    yoloMode,
    loadSessions,
    loadAllProjectSessions,
    selectSession,
    newSession,
    removeSession,
    selectProjectSession,
    newProjectSession,
    removeProjectSession,
    answerQuestion,
    skipQuestion,
    decideProposal,
    send,
    stop,
    saveActive,
  }
}
