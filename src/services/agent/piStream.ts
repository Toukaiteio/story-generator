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

import {
  piMessagesToChat,
  makeAssistantMessage,
} from './piMessages'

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

const EMPTY_USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
}


export function createProviderStream(
  modelRef: ProviderModelRef,
  model: Model<any>,
  forcedToolName: () => string | null,
  options: PiAgentRunOptions,
  streamContext: PiContext,
  streamOptions?: SimpleStreamOptions,
  onForcedCallWithoutArgs?: (forcedToolName: string) => void
): AssistantMessageEventStream {
  const stream = createAssistantMessageEventStream()

  void (async () => {
    let text = ''
    let reasoning = ''
    const toolCalls: ToolCall[] = []
    let textStarted = false
    let thinkingStarted = false
    const partialContent: any[] = []
    const partial = () => makeAssistantMessage(model, [...partialContent], 'stop')
    const pushText = (token: string) => {
      if (!token) return
      if (!textStarted) {
        textStarted = true
        partialContent.push({ type: 'text', text: '' })
        stream.push({ type: 'text_start', contentIndex: partialContent.length - 1, partial: partial() })
      }
      text += token
      const textBlock = partialContent.find((block: any) => block.type === 'text')
      if (textBlock) textBlock.text = text
      stream.push({
        type: 'text_delta',
        contentIndex: partialContent.findIndex((block: any) => block.type === 'text'),
        delta: token,
        partial: partial(),
      })
    }
    const pushReasoning = (token: string) => {
      if (!token) return
      if (!thinkingStarted) {
        thinkingStarted = true
        partialContent.push({ type: 'thinking', thinking: '' })
        stream.push({ type: 'thinking_start', contentIndex: partialContent.length - 1, partial: partial() })
      }
      reasoning += token
      const thinkingBlock = partialContent.find((block: any) => block.type === 'thinking')
      if (thinkingBlock) thinkingBlock.thinking = reasoning
      stream.push({
        type: 'thinking_delta',
        contentIndex: partialContent.findIndex((block: any) => block.type === 'thinking'),
        delta: token,
        partial: partial(),
      })
    }

    stream.push({ type: 'start', partial: partial() })
    try {
      const providerMessages = piMessagesToChat(streamContext.messages, streamContext.systemPrompt ?? '')
      const providerTools: ToolDefinition[] = (streamContext.tools ?? []).map(tool => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters as ToolDefinition['parameters'],
      }))
      const signal = streamOptions?.signal
      let response: FunctionCallingResponse | null = null
      let streamError: Error | null = null
      const onToolCall = (toolCall: ToolCall) => {
        const existingIndex = toolCalls.findIndex(existing =>
          toolCall.id && existing.id
            ? existing.id === toolCall.id
            : !toolCall.id && !existing.id && existing.name === toolCall.name
        )
        const incomingArguments = toolCall.arguments ?? {}
        const hasIncomingArguments = Object.keys(incomingArguments).length > 0

        // DSML recovery and OpenAI-compatible relays can report the same
        // function once with an id and once without one. If either copy has no
        // arguments, merge it into the other copy instead of executing a second
        // empty call.
        const mergeEmptyArgumentDuplicate = existingIndex < 0 && toolCall.name
          ? toolCalls.findIndex(existing =>
            existing.name === toolCall.name
            && (!hasIncomingArguments || Object.keys(existing.arguments ?? {}).length === 0)
          )
          : -1
        const resolvedIndex = existingIndex >= 0 ? existingIndex : mergeEmptyArgumentDuplicate

        if (resolvedIndex >= 0) {
          const existing = toolCalls[resolvedIndex]
          const mergedToolCall = hasIncomingArguments
            ? { ...existing, ...toolCall, arguments: incomingArguments }
            : { ...existing, id: toolCall.id || existing.id, name: toolCall.name || existing.name }
          toolCalls[resolvedIndex] = mergedToolCall

          const partialIndex = partialContent.findIndex((block: any) =>
            block.type === 'toolCall'
            && (toolCall.id ? block.id === toolCall.id : block.name === toolCall.name)
          )
          if (partialIndex >= 0) {
            partialContent[partialIndex] = {
              type: 'toolCall' as const,
              id: mergedToolCall.id,
              name: mergedToolCall.name,
              arguments: mergedToolCall.arguments ?? {},
            }
          }
          return
        }

        toolCalls.push(toolCall)
        const piToolCall = {
          type: 'toolCall' as const,
          id: toolCall.id,
          name: toolCall.name,
          arguments: incomingArguments,
        }
        partialContent.push(piToolCall)
        stream.push({ type: 'toolcall_start', contentIndex: partialContent.length - 1, partial: partial() })
        stream.push({ type: 'toolcall_end', contentIndex: partialContent.length - 1, toolCall: piToolCall, partial: partial() })
      }

      if (providerTools.length > 0) {
        await providerManager.streamWithTools(
          providerMessages,
          modelRef,
          providerTools,
          {
            onToken: pushText,
            onReasoningToken: pushReasoning,
            onToolCall,
            onToolResult: () => {},
            onComplete: value => { response = value },
            onError: error => { streamError = error },
          },
          options.maxTokens,
          streamOptions?.temperature ?? options.temperature,
          forcedToolName()
            ? { toolChoice: { type: 'function', function: { name: forcedToolName()! } } }
            : undefined,
          signal
        )
      } else {
        await providerManager.stream(
          providerMessages,
          modelRef,
          {
            onToken: pushText,
            onReasoningToken: pushReasoning,
            onComplete: value => {
              response = { content: value, tool_calls: [], finish_reason: 'stop' }
            },
            onError: error => { streamError = error },
          },
          options.maxTokens,
          streamOptions?.temperature ?? options.temperature,
          signal
        )
      }

      if (streamError) throw streamError
      const completedResponse = response as FunctionCallingResponse | null
      if (!completedResponse) throw new Error('Pi provider stream completed without a response')
      if (completedResponse.reasoning_content && completedResponse.reasoning_content.length > reasoning.length) {
        pushReasoning(completedResponse.reasoning_content.slice(reasoning.length))
      }
      // A relay may echo reasoning as final content. Never show that echo as prose.
      const finalText = completedResponse.content
      const echoesReasoning = !!finalText
        && !!completedResponse.reasoning_content
        && finalText.trim() === completedResponse.reasoning_content.trim()
      if (finalText && !echoesReasoning && finalText.length > text.length) {
        pushText(finalText.slice(text.length))
      }
      for (const toolCall of completedResponse.tool_calls) onToolCall(toolCall)

      // Some OpenAI-compatible relays honor a forced tool_choice but drop the
      // arguments entirely. Detect that once (only for tools whose schema
      // actually requires arguments) and let the caller disable forcing so
      // later rounds ask for the tool through the turn prompt instead.
      const requestedForcedTool = forcedToolName()
      if (requestedForcedTool && onForcedCallWithoutArgs) {
        const forcedCalls = completedResponse.tool_calls.filter(toolCall => toolCall.name === requestedForcedTool)
        const forcedDefinition = options.tools?.find(tool => tool.name === requestedForcedTool)
        const forcedToolRequiresArgs = !!forcedDefinition && (forcedDefinition.parameters.required?.length ?? 0) > 0
        if (
          forcedToolRequiresArgs
          && forcedCalls.length > 0
          && forcedCalls.every(toolCall => !toolCall.arguments || Object.keys(toolCall.arguments).length === 0)
        ) {
          onForcedCallWithoutArgs(requestedForcedTool)
        }
      }

      if (textStarted) {
        stream.push({
          type: 'text_end',
          contentIndex: partialContent.findIndex((block: any) => block.type === 'text'),
          content: text,
          partial: partial(),
        })
      }
      if (thinkingStarted) {
        stream.push({
          type: 'thinking_end',
          contentIndex: partialContent.findIndex((block: any) => block.type === 'thinking'),
          content: reasoning,
          partial: partial(),
        })
      }

      const finalContent = [
        ...(reasoning ? [{ type: 'thinking', thinking: reasoning }] : []),
        ...(text ? [{ type: 'text', text }] : []),
        ...toolCalls.map(toolCall => ({
          type: 'toolCall' as const,
          id: toolCall.id,
          name: toolCall.name,
          arguments: toolCall.arguments ?? {},
        })),
      ]
      const finalMessage = makeAssistantMessage(
        model,
        finalContent,
        completedResponse.finish_reason === 'length' ? 'length' : toolCalls.length ? 'toolUse' : 'stop'
      )
      stream.push({
        type: 'done',
        reason: finalMessage.stopReason === 'length' ? 'length' : toolCalls.length ? 'toolUse' : 'stop',
        message: finalMessage,
      })
    } catch (error: any) {
      const message = error instanceof Error ? error.message : String(error)
      const aborted = streamOptions?.signal?.aborted
      const finalMessage = makeAssistantMessage(
        model,
        [
          ...(reasoning ? [{ type: 'thinking', thinking: reasoning }] : []),
          ...(text ? [{ type: 'text', text }] : []),
        ],
        aborted ? 'aborted' : 'error',
        message
      )
      stream.push({
        type: 'error',
        reason: aborted ? 'aborted' : 'error',
        error: finalMessage,
      })
    }
  })()

  return stream
}

