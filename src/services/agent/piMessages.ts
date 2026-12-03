import { Agent } from '@mariozechner/pi-agent-core'
import type {
  AgentEvent,
  AgentMessage,
  AgentTool,
  AgentToolCall,
} from '@mariozechner/pi-agent-core'
import {
  createAssistantMessageEventStream,
} from '@mariozechner/pi-ai'
import type {
  AssistantMessage,
  AssistantMessageEventStream,
  Context as PiContext,
  Message as PiMessage,
  Model,
  SimpleStreamOptions,
  ToolCall as PiToolCall,
} from '@mariozechner/pi-ai'
import type { ProviderModelRef, ChatMessage } from '@/types/provider'
import type { ToolCall, ToolDefinition, ToolResult } from '@/services/provider/tools'
import type { FunctionCallingResponse } from '@/services/provider/types'
import { providerManager } from '@/services/provider'
import { createPiContextTransformer, type PiContextTransformReport } from './piContext'

export interface PiToolStatus {
  callId: string
  name: string
  args?: Record<string, any>
  status: 'running' | 'success' | 'error' | 'cancelled'
  detail?: string
  result?: ToolResult
}

export interface PiAgentRunOptions {
  modelRef: ProviderModelRef
  messages: ChatMessage[]
  tools?: ToolDefinition[]
  maxTokens: number
  temperature: number
  contextTokens?: number | null
  signal?: AbortSignal
  executeTool?: (toolCall: ToolCall, signal?: AbortSignal) => Promise<ToolResult>
  onToken?: (token: string) => void
  onReasoningToken?: (token: string) => void
  onToolStatus?: (status: PiToolStatus) => void
  streamAssistantText?: boolean | (() => boolean)
  forceToolName?: () => string | null
  finalToolNames?: string[] | (() => string[])
  stopAfterToolCallRound?: () => boolean | Promise<boolean>
  getToolResultContent?: () => string | null
  workflowName?: string
  maxRounds?: number
  requestContinuation?: (request: {
    workflow: string
    rounds: number
    finalToolNames: string[]
  }) => Promise<boolean>
  onTurnEnd?: (turn: {
    message: AgentMessage
    toolCalls: ToolCall[]
    round: number
  }) => Promise<{ steer?: string; followUp?: string } | void> | { steer?: string; followUp?: string } | void
  preserveRecentGroups?: number
}

export interface PiAgentRunResult {
  content: string
  toolCalls: ToolCall[]
  messages: ChatMessage[]
  compression: PiContextTransformReport
  assistantMessage: AssistantMessage | null
}

export const EMPTY_USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
}


export function textFromContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((block: any) => {
    if (block?.type === 'text') return String(block.text ?? '')
    if (block?.type === 'thinking') return String(block.thinking ?? '')
    if (block?.type === 'image') return '[Image attachment]'
    return ''
  }).filter(Boolean).join('')
}

/** Assistant display text only - never folds thinking blocks into prose. */
export function proseFromContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((block: any) => block?.type === 'text')
    .map((block: any) => String(block.text ?? ''))
    .join('')
}

export function parseToolArguments(raw: string | null | undefined): Record<string, any> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export function chatMessagesToPi(messages: ChatMessage[]): { systemPrompt: string; messages: PiMessage[] } {
  const systemMessages = messages.filter(message => message.role === 'system')
  const systemPrompt = systemMessages.map(message => message.content ?? '').filter(Boolean).join('\n\n')
  const toolNames = new Map<string, string>()
  let timestamp = Date.now() - messages.length

  const converted: PiMessage[] = []
  for (const message of messages) {
    const messageTimestamp = timestamp++
    if (message.role === 'system') continue

    if (message.role === 'user') {
      converted.push({
        role: 'user',
        content: message.content ?? '',
        timestamp: messageTimestamp,
      })
      continue
    }

    if (message.role === 'assistant') {
      const content: any[] = []
      if (message.reasoning_content?.trim()) {
        content.push({ type: 'thinking', thinking: message.reasoning_content })
      }
      if (message.content?.trim()) {
        content.push({ type: 'text', text: message.content })
      }
      for (const toolCall of message.tool_calls ?? []) {
        const id = toolCall.id || `tool-call-${messageTimestamp}-${content.length}`
        const name = toolCall.function?.name || 'unknown'
        toolNames.set(id, name)
        content.push({
          type: 'toolCall',
          id,
          name,
          arguments: parseToolArguments(toolCall.function?.arguments),
        })
      }
      converted.push({
        role: 'assistant',
        content,
        api: 'openai-completions',
        provider: 'story-generator',
        model: 'transcript',
        usage: EMPTY_USAGE,
        stopReason: message.tool_calls?.length ? 'toolUse' : 'stop',
        timestamp: messageTimestamp,
      })
      continue
    }

    converted.push({
      role: 'toolResult',
      toolCallId: message.tool_call_id || `tool-call-${messageTimestamp}`,
      toolName: toolNames.get(message.tool_call_id || '') || 'unknown',
      content: [{ type: 'text', text: message.content ?? '' }],
      isError: false,
      timestamp: messageTimestamp,
    })
  }

  return { systemPrompt, messages: converted }
}

export function piMessagesToChat(messages: PiMessage[], systemPrompt: string): ChatMessage[] {
  const result: ChatMessage[] = []
  if (systemPrompt.trim()) result.push({ role: 'system', content: systemPrompt })

  for (const message of messages) {
    if (message.role === 'user') {
      result.push({ role: 'user', content: textFromContent(message.content) })
      continue
    }
    if (message.role === 'assistant') {
      const text = message.content
        .filter((block: any) => block.type === 'text')
        .map((block: any) => String(block.text ?? ''))
        .join('')
      const reasoning = message.content
        .filter((block: any) => block.type === 'thinking')
        .map((block: any) => String(block.thinking ?? ''))
        .join('')
      const toolCalls = message.content
        .filter((block): block is PiToolCall => block.type === 'toolCall')
        .map(toolCall => ({
          id: toolCall.id,
          type: 'function' as const,
          function: {
            name: toolCall.name,
            arguments: JSON.stringify(toolCall.arguments ?? {}),
          },
        }))
      result.push({
        role: 'assistant',
        content: text || null,
        reasoning_content: reasoning || null,
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      })
      continue
    }
    result.push({
      role: 'tool',
      tool_call_id: message.toolCallId,
      content: textFromContent(message.content),
    })
  }
  return result
}

export function providerApi(type: string): string {
  if (type === 'anthropic') return 'anthropic-messages'
  if (type === 'google') return 'google-generative-ai'
  if (type === 'openai-responses') return 'openai-responses'
  return 'openai-completions'
}

export function thinkingLevel(model: { reasoning?: { enabled?: boolean; effort?: string } }): 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' {
  if (!model.reasoning?.enabled) return 'off'
  if (model.reasoning.effort === 'max' || model.reasoning.effort === 'xhigh') return 'xhigh'
  if (model.reasoning.effort === 'minimal') return 'minimal'
  if (model.reasoning.effort === 'low') return 'low'
  if (model.reasoning.effort === 'medium') return 'medium'
  return 'high'
}

export function createPiModel(modelRef: ProviderModelRef, maxTokens: number): Model<any> {
  const match = providerManager.getModelConfigForRef(modelRef)
  if (!match) {
    throw new Error(`No active provider found for model: ${modelRef.providerId}/${modelRef.modelId}`)
  }

  return {
    id: match.model.id,
    name: match.model.name,
    api: providerApi(match.provider.type),
    provider: match.provider.id,
    baseUrl: match.provider.baseUrl,
    reasoning: match.model.reasoning.enabled,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: match.model.contextTokens && match.model.contextTokens > 0 ? match.model.contextTokens : 128_000,
    maxTokens: maxTokens || match.model.maxTokens,
  } as Model<any>
}

export function makeAssistantMessage(model: Model<any>, content: any[], stopReason: AssistantMessage['stopReason'], errorMessage?: string): AssistantMessage {
  return {
    role: 'assistant',
    content,
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: EMPTY_USAGE,
    stopReason,
    ...(errorMessage ? { errorMessage } : {}),
    timestamp: Date.now(),
  }
}

export function getFinalToolNames(options: PiAgentRunOptions): string[] {
  const names = typeof options.finalToolNames === 'function'
    ? options.finalToolNames()
    : options.finalToolNames ?? []
  return names.filter(Boolean)
}

export function getAssistantToolCalls(message: AgentMessage): ToolCall[] {
  if (message.role !== 'assistant') return []
  return message.content
    .filter((block): block is AgentToolCall => block.type === 'toolCall')
    .map(block => ({ id: block.id, name: block.name, arguments: block.arguments ?? {} }))
}

export function isFinalToolBatch(message: AgentMessage, finalToolNames: string[]): boolean {
  return getAssistantToolCalls(message).some(toolCall => finalToolNames.includes(toolCall.name))
}

export function toolResultReportsError(result: any): boolean {
  if (result?.isError) return true
  const details = result?.details
  const rawContent = typeof details?.content === 'string'
    ? details.content
    : typeof result?.content?.[0]?.text === 'string'
      ? result.content[0].text
      : ''
  if (!rawContent.trim()) return false
  try {
    const parsed = JSON.parse(rawContent)
    return parsed?.ok === false || typeof parsed?.error === 'string'
  } catch {
    return false
  }
}
