import { computed, onScopeDispose, ref, watch } from 'vue'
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
  runStudioAgentTurn,
  toChatMessages,
  toStoredMessage,
  useAgentConversations,
  type StudioAgentQuestion,
  type StudioProposalDecision,
} from '@/app'
import { useStoryProject, useWorkspaceUi } from '@/app'
import { useToast } from '@/composables/useToast'

export type ProposalStatus = 'pending' | 'accepted' | 'declined' | 'failed'

/** A reviewable change, carried by the assistant message that proposed it. */
export interface AgentProposalEntry {
  id: string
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
  type: 'thinking' | 'tool'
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
  error?: string
}

const PROPOSAL_LABELS: Record<StudioProposal['kind'], string> = {
  replace_outline: 'Replace story outline',
  set_bible: 'Update story bible',
  create_chapter: 'Add chapter',
  update_chapter_plan: 'Update chapter plan',
  set_chapter_content: 'Write chapter draft',
  create_element: 'Add story element',
  create_character: 'Add character',
}

function proposalDetail(proposal: StudioProposal): string {
  switch (proposal.kind) {
    case 'replace_outline': return proposal.outline
    case 'set_bible': return Object.entries(proposal).filter(([key]) => key !== 'kind').map(([key, value]) => `${key}: ${value}`).join('\n')
    case 'create_chapter': return `${proposal.title}\n${proposal.objective}`
    case 'update_chapter_plan': return `Chapter ${proposal.chapterIndex}\n${[proposal.title, proposal.objective, proposal.conflict, proposal.endingHook].filter(Boolean).join('\n')}`
    case 'set_chapter_content': return proposal.content
    case 'create_element': return `${proposal.name} (${proposal.elementKind})\n${proposal.summary}`
    case 'create_character': return `${proposal.name} (${proposal.role})\n${[proposal.motivation, proposal.goals].filter(Boolean).join('\n')}`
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
    ...(entry.error ? { error: entry.error } : {}),
  }
}

function toStoredProposal(entry: AgentProposalEntry): StoredAgentProposal {
  return {
    id: entry.id,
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
    type: block.type === 'tool' ? 'tool' : 'reasoning',
    text: block.text ?? '',
    toolId: block.toolId ?? '',
    ...(block.name ? { name: block.name } : {}),
    ...(block.status ? { status: block.status } : {}),
    ...(block.detail ? { detail: block.detail } : {}),
    ...(block.startedAt ? { startedAt: block.startedAt } : {}),
    ...(block.endedAt ? { endedAt: block.endedAt } : {}),
  }
}

function fromStoredWorkBlock(block: StoredVibeChatMessageBlock): AgentWorkBlock | null {
  if (block.type === 'content') return null
  return {
    id: block.id,
    type: block.type === 'tool' ? 'tool' : 'thinking',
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

/** Test hook: clears the shared transcript state between cases. */
export function resetStudioAgentState() {
  controller?.abort()
  controller = null
  sessions.value = []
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
}

export function useStudioAgent() {
  const projectStore = useStoryProject()
  const ui = useWorkspaceUi()
  const conversations = useAgentConversations()
  const toast = useToast()

  const project = computed(() => projectStore.activeProject)
  const canSend = computed(() => !busy.value && Boolean(draft.value.trim()) && Boolean(project.value))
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
    }
  }

  async function loadSessions() {
    if (!project.value || loadingSessions) return
    loadingSessions = true
    try {
      sessions.value = await conversations.listHistory()
      if (!sessions.value.length) {
        await conversations.createSession()
        sessions.value = await conversations.listHistory()
      }
      if (!activeSessionId.value || !sessions.value.some(item => item.id === activeSessionId.value)) {
        activeSessionId.value = sessions.value[0]?.id ?? null
      }
      await loadActiveConversation(activeSessionId.value)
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
    const stored = await conversations.loadConversation(entry.storageKey)
    if (id !== activeSessionId.value || busy.value) return
    messages.value = stored.map(toAgentMessage)
    proposalLog.value = messages.value.flatMap(message => (message.proposals ?? []).map(toLogEntry))
  }

  async function ensureSession() {
    if (activeSessionId.value && sessions.value.some(item => item.id === activeSessionId.value)) return
    sessions.value = await conversations.listHistory()
    if (!sessions.value.length) await conversations.createSession()
    sessions.value = await conversations.listHistory()
    if (!activeSessionId.value || !sessions.value.some(item => item.id === activeSessionId.value)) {
      activeSessionId.value = sessions.value[0]?.id ?? null
    }
  }

  async function saveActive() {
    if (!messages.value.length) return
    await ensureSession()
    const entry = sessions.value.find(item => item.id === activeSessionId.value)
    if (!entry) return
    const stored: StoredVibeChatMessage[] = messages.value
      .filter(message => !message.pending)
      .map(message => toStoredMessage(message.role, message.content, message.reasoning, {
        toolStatuses: message.toolStatuses,
        workBlocks: message.workBlocks?.map(toStoredWorkBlock),
        proposals: (message.proposals ?? []).map(toStoredProposal),
      }))
    await conversations.saveConversation(entry.storageKey, stored)
    await conversations.renameSession(entry.id, deriveTopic(messages.value), messages.value.length)
  }

  function deriveTopic(list: AgentMessage[]): string {
    const first = list.find(message => message.role === 'user')
    return first ? first.content.replace(/\s+/g, ' ').slice(0, 72) : ''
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
    const created = await conversations.createSession()
    activeSessionId.value = created.id
    sessions.value = await conversations.listHistory()
    messages.value = []
    proposalLog.value = []
    resetRunState()
  }

  async function removeSession(id: string) {
    if (busy.value) return
    if (activeSessionId.value !== id) await saveActive()
    await conversations.deleteSession(id)
    sessions.value = await conversations.listHistory()
    if (activeSessionId.value === id) {
      activeSessionId.value = sessions.value[0]?.id ?? null
      proposalLog.value = []
      await loadActiveConversation(activeSessionId.value)
    }
  }

  function workBlocksOf(target: AgentMessage): AgentWorkBlock[] {
    return target.workBlocks ?? (target.workBlocks = [])
  }

  function openThinkingBlock(): AgentWorkBlock | null {
    const target = activeAssistant
    if (!target) return null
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

    if (status.status === 'running') closeThinkingBlock()
    const blocks = workBlocksOf(target)
    const existingBlock = blocks.find(block => block.type === 'tool' && block.toolId === id)
    const now = Date.now()
    if (existingBlock) {
      existingBlock.name = status.name
      existingBlock.status = mapped.status
      existingBlock.detail = mapped.detail
      if (status.status !== 'running') existingBlock.endedAt = now
    } else {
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

  function proposeChange(proposal: StudioProposal): Promise<StudioProposalDecision> {
    const id = `proposal-${++toolCounter}`
    const auto = yoloMode.value
    const entry: AgentProposalEntry = {
      id,
      label: PROPOSAL_LABELS[proposal.kind],
      detail: proposalDetail(proposal),
      before: proposalBefore(proposal, project.value),
      status: 'pending',
      at: new Date().toISOString(),
      proposal,
    }
    const target = activeAssistant
    if (target) (target.proposals ?? (target.proposals = [])).push(entry)
    proposalLog.value = [...proposalLog.value, toLogEntry(entry)]
    if (auto) {
      const currentProject = project.value
      if (!currentProject) return Promise.resolve(markProposalFailed(entry, 'No active project is loaded.'))
      return applyStudioProposal(currentProject, proposal)
        .then(() => {
          entry.status = 'accepted'
          syncProposalLog(entry)
          return { accepted: true }
        })
        .catch((error: any) => markProposalFailed(entry, error?.message || 'Failed to apply change'))
    }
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
      resolver?.({ accepted: false, declined: true })
      return
    }
    const currentProject = project.value
    applyingProposals.add(id)
    try {
      if (!currentProject) {
        resolver?.(markProposalFailed(entry, 'No active project is loaded.'))
        return
      }
      await applyStudioProposal(currentProject, entry.proposal)
      entry.status = 'accepted'
      delete entry.error
      syncProposalLog(entry)
      resolver?.({ accepted: true })
      toast.success('Change applied')
    } catch (error: any) {
      resolver?.(markProposalFailed(entry, error?.message || 'Failed to apply change'))
    } finally {
      applyingProposals.delete(id)
    }
  }

  async function send() {
    const prompt = draft.value.trim()
    if (!prompt || !project.value || busy.value) return
    draft.value = ''
    const currentProject = project.value
    const history = toChatMessages(messages.value.map(message => ({
      id: message.id,
      role: message.role,
      content: message.content,
      reasoning: message.reasoning,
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

    let resultReasoning = ''
    try {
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
          closeThinkingBlock()
        },
        onReasoningToken: token => {
          reasoning.value += token
          const block = openThinkingBlock()
          if (block) block.text = (block.text ?? '') + token
        },
        onToolStatus,
        onQuestion: askQuestion,
        onProposal: proposeChange,
      })
      assistant.content = result.content.trim() || streaming.value.trim() || '(no response)'
      resultReasoning = result.messages
        .filter(message => message.role === 'assistant')
        .map(message => message.reasoning_content ?? '')
        .filter(Boolean)
        .join('\n')
    } catch (error: any) {
      if (error?.name !== 'AbortError') toast.error(error?.message || 'Agent failed')
      assistant.content = streaming.value.trim()
        || (error?.name === 'AbortError' ? 'Stopped.' : 'The agent could not finish this turn.')
    } finally {
      closeThinkingBlock()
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
      await saveActive()
    }
  }

  function stop() {
    controller?.abort()
  }

  watch(() => project.value?.id, () => {
    if (busy.value) controller?.abort()
    activeSessionId.value = null
    messages.value = []
    proposalLog.value = []
    void loadSessions()
  }, { immediate: true })

  onScopeDispose(() => {
    controller?.abort()
    void saveActive()
  })

  return {
    sessions,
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
    selectSession,
    newSession,
    removeSession,
    answerQuestion,
    skipQuestion,
    decideProposal,
    send,
    stop,
    saveActive,
  }
}
