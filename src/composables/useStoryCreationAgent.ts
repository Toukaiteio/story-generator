import { computed, onScopeDispose, ref } from 'vue'
import type { ToolCallStatusItem } from '@/components/ui/ToolCallStatus.vue'
import type { PiToolStatus } from '@/services/agent/piRuntime'
import type { ChatMessage } from '@/types/provider'
import type { StoryProject } from '@/types/project'
import type { StoredVibeChatMessage, VibeConversationHistoryEntry } from '@/app'
import {
  decodeProviderModelRef,
  runStoryCreationAgent,
  toStoredMessage,
  useAgentConversations,
  type CreationQuestion,
} from '@/app'
import { useWorkspaceUi, useWritingStyleLibrary } from '@/app'
import { useToast } from '@/composables/useToast'
import { translatePhrase } from '@/i18n'

export interface CreationMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: string
  pending?: boolean
  toolStatuses?: ToolCallStatusItem[]
}

export interface CreationPendingQuestion extends CreationQuestion {}

const CREATION_SCOPE = 'story-creation'

export function useStoryCreationAgent() {
  const tr = translatePhrase
  const ui = useWorkspaceUi()
  const styles = useWritingStyleLibrary()
  const toast = useToast()
  const conversations = useAgentConversations({ scopeKey: CREATION_SCOPE, global: true })

  const sessions = ref<VibeConversationHistoryEntry[]>([])
  const activeSessionId = ref<string | null>(null)
  const messages = ref<CreationMessage[]>([])
  const draft = ref('')
  const busy = ref(false)
  const startedAt = ref<number | null>(null)
  const streaming = ref('')
  const pendingQuestion = ref<CreationPendingQuestion | null>(null)
  const answer = ref('')
  let controller: AbortController | null = null
  let questionResolver: ((value: string) => void) | null = null
  let activeAssistant: CreationMessage | null = null
  let toolCounter = 0
  let loading = false

  const language = ref(tr('English') === 'English' ? 'English' : '中文')
  const chapterCount = ref(12)
  const format = ref<'plaintext' | 'markdown'>('plaintext')
  const styleId = ref('default')

  const canSend = computed(() => !busy.value && !pendingQuestion.value && Boolean(draft.value.trim()))
  const modelValue = computed({
    get: () => ui.vibeModelRef,
    set: value => { ui.vibeModelRef = value },
  })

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
  }

  function askQuestion(question: CreationQuestion): Promise<string> {
    pendingQuestion.value = question
    answer.value = question.choices[0] ?? ''
    return new Promise<string>(resolve => { questionResolver = resolve })
  }

  function submitAnswer(value: string) {
    questionResolver?.(value.trim() || '(skipped)')
    questionResolver = null
    pendingQuestion.value = null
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

  async function loadSessions() {
    if (loading) return
    loading = true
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
      loading = false
    }
  }

  async function loadActiveConversation(id: string | null) {
    if (!id) {
      messages.value = []
      return
    }
    const entry = sessions.value.find(item => item.id === id)
    if (!entry) {
      if (id === activeSessionId.value) messages.value = []
      return
    }
    const stored = await conversations.loadConversation(entry.storageKey)
    if (id !== activeSessionId.value || busy.value) return
    messages.value = stored.map((message: StoredVibeChatMessage) => ({
      id: message.id,
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: message.content ?? '',
      timestamp: message.timestamp,
      toolStatuses: message.toolStatuses?.length ? message.toolStatuses : undefined,
    }))
  }

  function deriveTopic(list: CreationMessage[]): string {
    const first = list.find(message => message.role === 'user')
    return first ? first.content.replace(/\s+/g, ' ').slice(0, 72) : ''
  }

  async function saveActive() {
    if (!messages.value.length) return
    await ensureSession()
    const entry = sessions.value.find(item => item.id === activeSessionId.value)
    if (!entry) return
    const stored: StoredVibeChatMessage[] = messages.value
      .filter(message => !message.pending)
      .map(message => toStoredMessage(message.role, message.content, '', {
        toolStatuses: message.toolStatuses,
      }))
    await conversations.saveConversation(entry.storageKey, stored)
    await conversations.renameSession(entry.id, deriveTopic(messages.value), messages.value.length)
  }

  async function selectSession(id: string) {
    if (busy.value || id === activeSessionId.value) return
    await saveActive()
    activeSessionId.value = id
    streaming.value = ''
    pendingQuestion.value = null
    await loadActiveConversation(id)
  }

  async function newSession() {
    if (busy.value) return
    await saveActive()
    const created = await conversations.createSession()
    activeSessionId.value = created.id
    sessions.value = await conversations.listHistory()
    messages.value = []
    streaming.value = ''
    pendingQuestion.value = null
  }

  async function removeSession(id: string) {
    if (busy.value) return
    if (activeSessionId.value !== id) await saveActive()
    await conversations.deleteSession(id)
    sessions.value = await conversations.listHistory()
    if (activeSessionId.value === id) {
      activeSessionId.value = sessions.value[0]?.id ?? null
      await loadActiveConversation(activeSessionId.value)
    }
  }

  async function run(prompt: string, onCreated?: (projectId: string) => void) {
    if (!prompt || busy.value) return
    const history: ChatMessage[] = messages.value.map(message => ({
      role: message.role,
      content: message.content,
    }))

    const now = Date.now()
    busy.value = true
    startedAt.value = now
    streaming.value = ''
    pendingQuestion.value = null
    messages.value = [
      ...messages.value,
      {
        id: `creation-${now}-u`,
        role: 'user',
        content: prompt,
        timestamp: new Date().toISOString(),
      },
      {
        id: `creation-${now}-a`,
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString(),
        pending: true,
      },
    ]
    const assistant = messages.value[messages.value.length - 1]
    activeAssistant = assistant
    controller = new AbortController()

    let createdId: string | null = null
    try {
      const result = await runStoryCreationAgent({
        prompt,
        history,
        language: language.value,
        chapterCount: chapterCount.value,
        format: format.value,
        styleId: styleId.value,
        modelRef: decodeProviderModelRef(ui.vibeModelRef),
        signal: controller.signal,
        onToken: token => { streaming.value += token },
        onToolStatus,
        onQuestion: askQuestion,
      })
      assistant.content = result.content || streaming.value.trim() || tr('Your story is ready.')
      createdId = result.project?.id ?? null
    } catch (error: any) {
      if (error?.name !== 'AbortError') toast.error(error?.message || 'Creation failed')
      assistant.content = streaming.value.trim()
        || (error?.name === 'AbortError' ? 'Stopped.' : 'The agent could not finish creating this story.')
    } finally {
      assistant.pending = false
      busy.value = false
      startedAt.value = null
      controller = null
      activeAssistant = null
      streaming.value = ''
      pendingQuestion.value = null
      questionResolver = null
      await saveActive()
      if (createdId) {
        toast.success('Story created')
        onCreated?.(createdId)
      }
    }
  }

  function send(onCreated?: (projectId: string) => void) {
    const value = draft.value.trim()
    if (!value || busy.value || pendingQuestion.value) return
    draft.value = ''
    void run(value, onCreated)
  }

  function stop() {
    controller?.abort()
  }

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
    pendingQuestion,
    answer,
    language,
    chapterCount,
    format,
    styleId,
    canSend,
    modelValue,
    styleOptions: computed(() => [
      { label: tr('Default'), value: 'default' },
      ...styles.styles.map(style => ({ label: style.name, value: style.id })),
    ]),
    loadSessions,
    selectSession,
    newSession,
    removeSession,
    saveActive,
    send,
    stop,
    submitAnswer,
  }
}
