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

const EMPTY_USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
}

import {
  textFromContent,
  proseFromContent,
  parseToolArguments,
  chatMessagesToPi,
  piMessagesToChat,
  providerApi,
  thinkingLevel,
  createPiModel,
  makeAssistantMessage,
  getFinalToolNames,
  getAssistantToolCalls,
  isFinalToolBatch,
  toolResultReportsError,
} from './piMessages'
import { createProviderStream } from './piStream'

function createPiTool(
  definition: ToolDefinition,
  executeTool: (toolCall: ToolCall, signal?: AbortSignal) => Promise<ToolResult>
): AgentTool<any> {
  return {
    name: definition.name,
    label: definition.name,
    description: definition.description,
    parameters: definition.parameters as any,
    execute: async (toolCallId, params, signal) => {
      const result = await executeTool({
        id: toolCallId,
        name: definition.name,
        arguments: (params ?? {}) as Record<string, any>,
      }, signal)
      return {
        content: [{ type: 'text', text: result.content }],
        details: result,
      }
    },
  }
}

function streamAssistantText(options: PiAgentRunOptions): boolean {
  return typeof options.streamAssistantText === 'function'
    ? options.streamAssistantText()
    : options.streamAssistantText ?? true
}

export async function runPiAgent(options: PiAgentRunOptions): Promise<PiAgentRunResult> {
  const transcript = chatMessagesToPi(options.messages)
  const modelConfig = providerManager.getModelConfigForRef(options.modelRef)
  const model = createPiModel(options.modelRef, options.maxTokens)
  const contextTransformer = createPiContextTransformer({
    contextTokens: options.contextTokens ?? modelConfig?.model.contextTokens,
    maxOutputTokens: options.maxTokens,
    toolCount: options.tools?.length ?? 0,
    preserveRecentGroups: options.preserveRecentGroups,
  })
  const executeTool = options.executeTool ?? (async (toolCall) => ({
    tool_call_id: toolCall.id,
    content: JSON.stringify({ error: `Unsupported tool: ${toolCall.name}` }),
  }))
  const tools = (options.tools ?? []).map(tool => createPiTool(tool, executeTool))

  let forcedFinalTool: string | null = null
  let forcedToolChoiceDisabled = false
  let degradedToText = false
  let agent: Agent
  let totalRounds = 0
  let consecutiveNoToolRounds = 0
  let softLimitReached = false
  let workflowError: Error | null = null
  let latestAssistant: AssistantMessage | null = null
  const allToolCalls: ToolCall[] = []
  const maxRounds = Math.max(1, options.maxRounds ?? 16)
  const hardRoundLimit = Math.max(maxRounds * 4, maxRounds + 24)
  const finalToolWasCalled = (message: AgentMessage) => isFinalToolBatch(message, getFinalToolNames(options))

  agent = new Agent({
    initialState: {
      systemPrompt: options.messages.find(message => message.role === 'system')?.content ?? transcript.systemPrompt,
      model,
      thinkingLevel: thinkingLevel(modelConfig?.model ?? {}),
      tools,
      messages: transcript.messages,
    },
    toolExecution: 'sequential',
    streamFn: (streamModel, streamContext, streamOptions) => createProviderStream(
      options.modelRef,
      streamModel,
      () => forcedToolChoiceDisabled ? null : (options.forceToolName?.() ?? forcedFinalTool),
      options,
      streamContext,
      streamOptions,
      forcedToolName => {
        // The relay accepts the forced name but returns no arguments; stop
        // forcing so the model can populate arguments in an unforced call.
        forcedToolChoiceDisabled = true
        forcedFinalTool = null
        console.warn('[PiRuntime] forced tool_choice dropped arguments; disabling forced calls', { tool: forcedToolName, workflow: options.workflowName })
      }
    ),
    transformContext: contextTransformer.transform,
    afterToolCall: async ({ assistantMessage, toolCall, result, isError }) => {
      const details = result?.details as ToolResult | undefined
      if (details?.cancelled) return { terminate: true }
      const finalNames = getFinalToolNames(options)
      const batchHasFinalTool = finalNames.length > 0 && assistantMessage.content
        .filter((block): block is AgentToolCall => block.type === 'toolCall')
        .some(block => finalNames.includes(block.name))
      const toolFailed = isError || toolResultReportsError(result)
      // A repeatable final tool such as write_chapter is called once per section;
      // the agent's stop predicate decides when the workflow is actually finished.
      const workflowDone = options.stopAfterToolCallRound
        ? await options.stopAfterToolCallRound()
        : batchHasFinalTool
      const shouldTerminate = !toolFailed && workflowDone
      if (shouldTerminate) {
        return { terminate: true }
      }
      if (toolFailed) return { isError: true }
      return undefined
    },
  })

  agent.subscribe(async (event: AgentEvent) => {
    if (event.type === 'message_update') {
      if (event.assistantMessageEvent.type === 'text_delta' && streamAssistantText(options)) {
        options.onToken?.(event.assistantMessageEvent.delta)
      }
      if (event.assistantMessageEvent.type === 'thinking_delta') {
        options.onReasoningToken?.(event.assistantMessageEvent.delta)
      }
      return
    }

    if (event.type === 'tool_execution_start') {
      options.onToolStatus?.({
        callId: event.toolCallId,
        name: event.toolName,
        args: event.args,
        status: 'running',
      })
      return
    }

    if (event.type === 'tool_execution_end') {
      const details = event.result?.details as ToolResult | undefined
      const resultText = Array.isArray(event.result?.content)
        ? event.result.content
          .map((item: any) => typeof item?.text === 'string' ? item.text : '')
          .filter(Boolean)
          .join('\n')
        : ''
      options.onToolStatus?.({
        callId: event.toolCallId,
        name: event.toolName,
        status: details?.cancelled ? 'cancelled' : event.isError ? 'error' : 'success',
        // Calls rejected before execution (invalid arguments, unknown tool) carry details: {}.
        result: typeof details?.content === 'string' ? details : undefined,
        detail: details?.content || resultText,
      })
      return
    }

    if (event.type !== 'turn_end') return

    totalRounds += 1
    latestAssistant = event.message.role === 'assistant' ? event.message : latestAssistant
    const turnToolCalls = getAssistantToolCalls(event.message)
    allToolCalls.push(...turnToolCalls)

    if (turnToolCalls.length > 0) {
      consecutiveNoToolRounds = 0
      if (getFinalToolNames(options).length && finalToolWasCalled(event.message)) {
        const action = await options.onTurnEnd?.({ message: event.message, toolCalls: turnToolCalls, round: totalRounds })
        if (action?.steer) agent.steer({ role: 'user', content: action.steer, timestamp: Date.now() })
        if (action?.followUp) agent.followUp({ role: 'user', content: action.followUp, timestamp: Date.now() })
        return
      }

      if (!softLimitReached && totalRounds >= maxRounds) {
        softLimitReached = true
        agent.steer({
          role: 'user',
          content: `Checkpoint: this tool workflow has used ${totalRounds} rounds. Continue only if the next tool call materially advances the task. If enough information is available, call one of these final tools now: ${getFinalToolNames(options).join(', ') || 'the required final tool'}.`,
          timestamp: Date.now(),
        })
      }

      if (totalRounds >= hardRoundLimit) {
        const shouldContinue = await options.requestContinuation?.({
          workflow: options.workflowName ?? 'Pi Agent workflow',
          rounds: totalRounds,
          finalToolNames: getFinalToolNames(options),
        })
        if (!shouldContinue) {
          workflowError = new Error(`${options.workflowName ?? 'Pi Agent'} tool workflow stopped after ${totalRounds} rounds.`)
          agent.abort()
          return
        }
        totalRounds = 0
        softLimitReached = false
        agent.steer({
          role: 'user',
          content: 'Continue the tool workflow. The round counter has been reset; complete the task as soon as possible.',
          timestamp: Date.now(),
        })
      }
      const action = await options.onTurnEnd?.({ message: event.message, toolCalls: turnToolCalls, round: totalRounds })
      if (action?.steer) agent.steer({ role: 'user', content: action.steer, timestamp: Date.now() })
      if (action?.followUp) agent.followUp({ role: 'user', content: action.followUp, timestamp: Date.now() })
      return
    }

    consecutiveNoToolRounds += 1
    const finalNames = getFinalToolNames(options)
    if (!finalNames.length) {
      const action = await options.onTurnEnd?.({ message: event.message, toolCalls: [], round: totalRounds })
      if (action?.steer) agent.steer({ role: 'user', content: action.steer, timestamp: Date.now() })
      if (action?.followUp) agent.followUp({ role: 'user', content: action.followUp, timestamp: Date.now() })
      return
    }

    if (consecutiveNoToolRounds >= 2) forcedFinalTool = finalNames[0]
    if (consecutiveNoToolRounds >= 6) {
      // Reasoning models sometimes keep answering in prose. Degrade to their
      // text output instead of failing the whole workflow; the agent's parser
      // and validation decide whether the text is usable.
      degradedToText = true
      agent.abort()
      return
    }

    const action = await options.onTurnEnd?.({ message: event.message, toolCalls: [], round: totalRounds })
    const followUp = action?.followUp ?? (consecutiveNoToolRounds >= 2
      ? `Your previous response still did not call a required final tool. Call ${finalNames[0]} now and put the result in its arguments.`
      : `Do not answer in plain text. Call one of these final tools now: ${finalNames.join(', ')}. Fill its required arguments with your current findings or a short summary; never send empty arguments.`)
    if (action?.steer) agent.steer({ role: 'user', content: action.steer, timestamp: Date.now() })
    agent.followUp({
      role: 'user',
      content: followUp,
      timestamp: Date.now(),
    })
  })

  const removeAbortListener = () => options.signal?.removeEventListener('abort', abortAgent)
  const abortAgent = () => agent.abort()
  options.signal?.addEventListener('abort', abortAgent, { once: true })

  try {
    const lastMessage = transcript.messages[transcript.messages.length - 1]
    if (lastMessage && (lastMessage.role === 'user' || lastMessage.role === 'toolResult')) {
      await agent.continue()
    } else {
      await agent.prompt('Continue the task using the available tools and return the requested result.')
    }
  } finally {
    removeAbortListener()
  }

  if (workflowError) throw workflowError
  if (options.signal?.aborted) {
    const error = new Error('Pi Agent run aborted')
    error.name = 'AbortError'
    throw error
  }
  if (agent.state.errorMessage && !degradedToText) {
    throw new Error(agent.state.errorMessage)
  }

  const finalPiMessages = agent.state.messages
  const finalAssistantMessage = degradedToText
    ? latestAssistant
    : [...finalPiMessages].reverse().find(message => message.role === 'assistant') as AssistantMessage | undefined
  const finalContent = options.getToolResultContent?.()
    ?? (finalAssistantMessage ? proseFromContent(finalAssistantMessage.content) : '')

  return {
    content: finalContent,
    toolCalls: allToolCalls,
    messages: piMessagesToChat(finalPiMessages, agent.state.systemPrompt),
    compression: contextTransformer.getReport(),
    assistantMessage: latestAssistant ?? finalAssistantMessage ?? null,
  }
}
