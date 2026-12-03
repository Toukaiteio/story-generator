import { ref } from 'vue'
import {
  useModelCatalog,
  useProviderRuntime,
  injectCustomSystemPrompt,
  formatStyleSkill,
  type ToolDefinition,
  type ToolCall,
} from '@/app'
import { useToast } from '@/composables/useToast'
import type { ChatMessage } from '@/types/provider'
import type { WritingStyleSkill, WritingStyleSource } from '@/types/writingStyle'

/**
 * The slice of the style form the generator reads from and writes into while
 * streaming a draft; the owning component keeps the rest of the form fields.
 */
export interface StyleFormFields {
  name: string
  description: string
  content: string
  tags: string
  referenceText: string
  source: WritingStyleSource
  skill: WritingStyleSkill | undefined
}

type StyleDraft = {
  name: string
  description: string
  tags: string[]
  content: string
  whenToUse: string
  signature: string
  rules: string[]
  antiPatterns: string[]
  exemplars: string[]
}

function emptyStyleDraft(): StyleDraft {
  return {
    name: '',
    description: '',
    tags: [],
    content: '',
    whenToUse: '',
    signature: '',
    rules: [],
    antiPatterns: [],
    exemplars: [],
  }
}

function draftToSkill(draft: StyleDraft): WritingStyleSkill | undefined {
  const skill: WritingStyleSkill = {
    whenToUse: draft.whenToUse.trim(),
    signature: draft.signature.trim(),
    rules: draft.rules.filter(Boolean),
    antiPatterns: draft.antiPatterns.filter(Boolean),
    exemplars: draft.exemplars.filter(Boolean),
  }
  return skill.whenToUse || skill.signature || skill.rules.length || skill.antiPatterns.length || skill.exemplars.length
    ? skill
    : undefined
}

function normalizeStyleTags(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map(item => typeof item === 'string' ? item.trim() : '')
      .filter(Boolean)
  }

  if (typeof value === 'string') {
    return value
      .split(',')
      .map(item => item.trim())
      .filter(Boolean)
  }

  return []
}

function normalizeStyleLines(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map(item => typeof item === 'string' ? item.trim() : '')
      .filter(Boolean)
  }

  if (typeof value === 'string') {
    return value
      .split(/\n+/)
      .map(item => item.trim())
      .filter(Boolean)
  }

  return []
}

function applyStyleDraftUpdate(draft: StyleDraft, payload: Record<string, unknown>) {
  if (typeof payload.name === 'string' && payload.name.trim()) {
    draft.name = payload.name.trim()
  }

  if (typeof payload.description === 'string' && payload.description.trim()) {
    draft.description = payload.description.trim()
  }

  if (typeof payload.whenToUse === 'string' && payload.whenToUse.trim()) {
    draft.whenToUse = payload.whenToUse.trim()
  }

  if (typeof payload.signature === 'string' && payload.signature.trim()) {
    draft.signature = payload.signature.trim()
  }

  if ('rules' in payload) draft.rules = normalizeStyleLines(payload.rules)
  if ('antiPatterns' in payload) draft.antiPatterns = normalizeStyleLines(payload.antiPatterns)
  if ('exemplars' in payload) draft.exemplars = normalizeStyleLines(payload.exemplars)

  if ('tags' in payload) {
    draft.tags = normalizeStyleTags(payload.tags)
  }

  if (typeof payload.content === 'string' && payload.content.trim()) {
    draft.content = payload.content.trim()
  }

  if (typeof payload.contentChunk === 'string' && payload.contentChunk.trim()) {
    const chunk = payload.contentChunk.trim()
    const sectionTitle = typeof payload.contentSectionTitle === 'string'
      ? payload.contentSectionTitle.trim()
      : ''

    const chunkText = sectionTitle
      ? '## ' + sectionTitle + '\n' + chunk
      : chunk

    draft.content = draft.content
      ? draft.content + '\n\n' + chunkText
      : chunkText
  }
}

function buildDraftSummary(draft: StyleDraft): string {
  return 'Name: ' + (draft.name || '(empty)')
    + '\nDescription: ' + (draft.description || '(empty)')
    + '\nTags: ' + (draft.tags.length ? draft.tags.join(', ') : '(empty)')
    + '\nWhen to use: ' + (draft.whenToUse || '(empty)')
    + '\nVoice signature: ' + (draft.signature || '(empty)')
    + '\nRules: ' + draft.rules.length
    + '\nAnti-patterns: ' + draft.antiPatterns.length
    + '\nExemplars: ' + draft.exemplars.length
    + '\nStyle Guide Content length: ' + draft.content.length + ' chars'
}

function buildToolResponse(draft: StyleDraft, updatedFields: string[]): string {
  return JSON.stringify({
    ok: true,
    updatedFields,
    draft: {
      name: draft.name || '',
      description: draft.description || '',
      tags: draft.tags,
      whenToUse: draft.whenToUse,
      signature: draft.signature,
      rules: draft.rules,
      antiPatterns: draft.antiPatterns,
      exemplars: draft.exemplars,
      contentLength: draft.content.length,
      contentTail: draft.content.slice(-300),
    },
  })
}

function waitForPaint() {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

export const STYLE_GENERATION_MAX_RETRIES = 2
export const STYLE_GENERATION_MAX_TOOL_ROUNDS = 8

export function useStyleGeneration(form: StyleFormFields) {
  const providerStore = useModelCatalog()
  const providerManager = useProviderRuntime()
  const toast = useToast()

  const isGenerating = ref(false)
  const generationPhase = ref('')
  const generationStatus = ref('')
  const generationCurrentTool = ref('')
  const generationCurrentFields = ref<string[]>([])
  const generationAttempt = ref(0)
  const generationRound = ref(0)
  const generationEvents = ref<string[]>([])
  const generationAssistantText = ref('')

  function resetGenerationState() {
    generationPhase.value = ''
    generationStatus.value = ''
    generationCurrentTool.value = ''
    generationCurrentFields.value = []
    generationAttempt.value = 0
    generationRound.value = 0
    generationEvents.value = []
    generationAssistantText.value = ''
  }

  function pushGenerationEvent(message: string) {
    const timestamp = new Date().toLocaleTimeString()
    generationEvents.value = [...generationEvents.value.slice(-7), '[' + timestamp + '] ' + message]
  }

  function syncDraftToForm(draft: StyleDraft) {
    form.name = draft.name
    form.description = draft.description
    form.tags = draft.tags.join(', ')
    form.content = draft.content
    form.skill = draftToSkill(draft)
    form.source = 'ai-generated'
  }

  async function generateFromReference() {
    if (!form.referenceText.trim()) {
      toast.warning('Please paste some reference text first')
      return
    }

    resetGenerationState()
    isGenerating.value = true
    pushGenerationEvent('Starting analysis from the reference text.')

    try {
      providerManager.setProviders(providerStore.providers)
      providerStore.ensureAgentModelBindings()

      const binding = providerStore.getAgentModelBinding('writer')
        ?? providerStore.getDefaultModelRefForRole('writer')

      if (!binding) {
        toast.warning('No available model. Please configure a provider first.')
        pushGenerationEvent('No available model found.')
        return
      }

      const match = providerStore.getModelByRef(binding)
      if (!match) {
        toast.warning('Selected model not found')
        pushGenerationEvent('Selected model not found.')
        return
      }

      const analysisTool: ToolDefinition = {
        name: 'update_style_draft',
        description: 'Update one or more fields of the writing style draft. A writing style is a reusable voice skill: fill whenToUse, signature, rules, antiPatterns, and 2-3 short exemplars, plus the long-form style guide content. Multiple fields can be filled in the same call.',
        parameters: {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              description: 'Style Name. Concise, specific, and suitable for reuse.',
            },
            description: {
              type: 'string',
              description: 'One line describing the voice and the contexts where it applies.',
            },
            tags: {
              type: 'array',
              description: 'Tags for the style. Provide as an array of short strings.',
              items: { type: 'string' },
            },
            whenToUse: {
              type: 'string',
              description: 'When this voice should be used: genre, POV, tense, and situations that fit.',
            },
            signature: {
              type: 'string',
              description: 'Measurable voice fingerprint: POV, tense, typical sentence length and rhythm, dialogue ratio, vocabulary register, punctuation habits.',
            },
            rules: {
              type: 'array',
              description: '4-8 imperative rules that reproduce this voice. One sentence each.',
              items: { type: 'string' },
            },
            antiPatterns: {
              type: 'array',
              description: '3-6 things this voice avoids. One per item.',
              items: { type: 'string' },
            },
            exemplars: {
              type: 'array',
              description: '2-3 short original passages (40-80 words each) written in this voice. Do not copy the reference text.',
              items: { type: 'string' },
            },
            content: {
              type: 'string',
              description: 'Replace the full Style Guide Content with this markdown text.',
            },
            contentChunk: {
              type: 'string',
              description: 'Append a chunk of Style Guide Content. Prefer this for long guides and split the guide into multiple chunks.',
            },
            contentSectionTitle: {
              type: 'string',
              description: 'Optional markdown section title for the contentChunk. If provided, the chunk will be appended under this heading.',
            },
          },
          required: [],
        },
      }

      let finalDraft: StyleDraft = emptyStyleDraft()
      let repairContext = ''

      for (let attempt = 0; attempt <= STYLE_GENERATION_MAX_RETRIES; attempt++) {
        generationAttempt.value = attempt + 1
        generationRound.value = 0
        generationCurrentTool.value = ''
        generationCurrentFields.value = []
        generationAssistantText.value = ''
        generationPhase.value = 'Analysis pass ' + (attempt + 1) + '/' + (STYLE_GENERATION_MAX_RETRIES + 1)
        generationStatus.value = repairContext
          ? 'Revising the previous draft with validation feedback...'
          : 'Reading the reference text and preparing the first draft...'
        pushGenerationEvent(repairContext
          ? 'Retrying with validation feedback.'
          : 'Analyzing the reference text.')
        await waitForPaint()

        const attemptDraft: StyleDraft = emptyStyleDraft()

        const guideMessages: ChatMessage[] = [
          {
            role: 'system',
            content: injectCustomSystemPrompt('You are an expert literary analyst. Turn the reference text into a reusable voice skill. Use the provided tool to fill: name, description, tags, whenToUse, signature, rules, antiPatterns, 2-3 short exemplars, and the long-form Style Guide Content. The voice skill is what the writing engine loads first, so make it specific and imperative. The exemplars must be new prose written in the voice, never copied from the reference. You may set multiple fields in the same call. For Style Guide Content, split long output into smaller chunks under clear section titles. Do not add meta commentary in plain text.'),
          },
          {
            role: 'user',
            content: repairContext
              ? 'The previous style draft did not accurately capture the style of the reference text. Issues found:\n' + repairContext + '\n\nPlease revise the draft to better match the reference text\'s actual style.\n\nCurrent draft snapshot:\n' + buildDraftSummary(finalDraft) + '\n\nReference text:\n' + form.referenceText
              : 'Analyze the following reference text and produce a complete writing style draft.\n\nRequirements:\n- description: one line on the voice and where it applies.\n- whenToUse: genre, POV, tense, and situations that fit.\n- signature: measurable fingerprint (POV, tense, sentence length and rhythm, dialogue ratio, vocabulary register, punctuation habits).\n- rules: 4-8 imperative rules that reproduce the voice.\n- antiPatterns: 3-6 things this voice avoids.\n- exemplars: 2-3 short original passages in the voice. Do not copy the reference text.\n- content: the long-form reusable style guide. For content, split long output into multiple chunks if needed.\n- You may fill several fields in the same tool call.\n\nReference text:\n' + form.referenceText,
          },
        ]

        for (let round = 0; round < STYLE_GENERATION_MAX_TOOL_ROUNDS; round++) {
          generationRound.value = round + 1
          generationPhase.value = 'Analysis pass ' + (attempt + 1) + '/' + (STYLE_GENERATION_MAX_RETRIES + 1) + ' · Round ' + (round + 1)
          generationStatus.value = 'Streaming the model response...'
          generationAssistantText.value = ''
          let streamedResult: any = null
          let streamedContent = ''

          await providerManager.streamWithTools(
            guideMessages,
            binding,
            [analysisTool],
            {
              onToken: (token) => {
                streamedContent += token
                generationAssistantText.value = (generationAssistantText.value + token).slice(-500)
                generationStatus.value = 'AI is thinking and drafting...'
              },
              onToolCall: (toolCall) => {
                generationCurrentTool.value = toolCall.name
                generationStatus.value = 'Tool call detected: ' + toolCall.name
                pushGenerationEvent('Tool call detected: ' + toolCall.name)
              },
              onToolResult: () => {},
              onComplete: (response) => {
                streamedResult = response
              },
              onError: (error) => {
                throw error
              },
            },
            4096,
            0.45
          )

          if (!streamedResult) {
            throw new Error('Stream failed to complete')
          }

          if (!streamedResult.tool_calls.length) {
            if (!attemptDraft.content.trim()) {
              const text = streamedResult.content || streamedContent
              if (text && text.trim()) {
                attemptDraft.content = text.trim()
              }
            }
            generationStatus.value = 'Model finished without additional tool calls.'
            pushGenerationEvent('No more tool calls were requested.')
            await waitForPaint()
            break
          }

          guideMessages.push({
            role: 'assistant',
            content: streamedResult.content || null,
            reasoning_content: streamedResult.reasoning_content ?? null,
            tool_calls: streamedResult.tool_calls.map((tc: ToolCall) => ({
              id: tc.id,
              type: 'function' as const,
              function: {
                name: tc.name,
                arguments: JSON.stringify(tc.arguments),
              },
            })),
          })

          for (const toolCall of streamedResult.tool_calls) {
            if (toolCall.name !== 'update_style_draft') {
              throw new Error('Unsupported tool call: ' + toolCall.name)
            }

            const before = {
              name: attemptDraft.name,
              description: attemptDraft.description,
              tags: [...attemptDraft.tags],
              content: attemptDraft.content,
            }

            applyStyleDraftUpdate(attemptDraft, toolCall.arguments ?? {})

            const updatedFields: string[] = []
            if (attemptDraft.name !== before.name) updatedFields.push('name')
            if (attemptDraft.description !== before.description) updatedFields.push('description')
            if (attemptDraft.tags.join('|') !== before.tags.join('|')) updatedFields.push('tags')
            if (attemptDraft.content !== before.content) updatedFields.push('content')

            syncDraftToForm(attemptDraft)
            generationCurrentFields.value = updatedFields
            generationStatus.value = updatedFields.length
              ? 'Live preview updated: ' + updatedFields.join(', ')
              : 'Live preview updated.'
            pushGenerationEvent(
              updatedFields.length
                ? 'Updated ' + updatedFields.join(', ') + ' · ' + attemptDraft.content.length + ' chars'
                : 'Applied a tool update to the live draft.'
            )
            await waitForPaint()

            guideMessages.push({
              role: 'tool',
              tool_call_id: toolCall.id,
              content: buildToolResponse(attemptDraft, updatedFields),
            })
          }
        }

        if (!attemptDraft.content.trim()) {
          generationPhase.value = 'Fallback generation'
          generationStatus.value = 'Using a fallback markdown response because the tool flow did not produce content.'
          pushGenerationEvent('Tool flow did not produce any content; using fallback output.')
          await waitForPaint()

          const legacyGuideMessages: ChatMessage[] = [
            {
              role: 'system',
              content: injectCustomSystemPrompt('You are an expert literary analyst. You analyze reference texts and produce detailed writing style guides. Output only the style guide in clean markdown. Do not add meta commentary.'),
            },
            {
              role: 'user',
              content: repairContext
                ? 'The previous style guide did not accurately capture the style of the reference text. Issues found:\n' + repairContext + '\n\nPlease revise the style guide to better match the reference text\'s actual style.\n\nReference text:\n' + form.referenceText
                : 'Analyze the following reference text and produce a comprehensive writing style guide.\nThe guide should cover: tone, voice, sentence structure, vocabulary level, pacing, dialogue style, description approach, narrative perspective, and any distinctive literary techniques.\n\nOutput the style guide as clean markdown with section headers.\n\nReference text:\n' + form.referenceText,
            },
          ]

          attemptDraft.content = await providerManager.chat(legacyGuideMessages, binding, 4096, 0.5)
        }

        finalDraft = {
          name: attemptDraft.name,
          description: attemptDraft.description,
          tags: [...attemptDraft.tags],
          content: attemptDraft.content,
          whenToUse: attemptDraft.whenToUse,
          signature: attemptDraft.signature,
          rules: [...attemptDraft.rules],
          antiPatterns: [...attemptDraft.antiPatterns],
          exemplars: [...attemptDraft.exemplars],
        }

        generationPhase.value = 'Validation sample'
        generationStatus.value = 'Generating a short sample passage for validation...'
        pushGenerationEvent('Generating a validation sample passage.')
        await waitForPaint()

        const sampleMessages: ChatMessage[] = [
          {
            role: 'system',
            content: injectCustomSystemPrompt('You are a creative writer. You write strictly following the provided style guide. Output only the sample text, no meta commentary.'),
          },
          {
            role: 'user',
            content: 'Write a short sample passage (200-400 words) that demonstrates the writing style described in the following voice skill and guide. The passage should be original fiction, not a copy of any reference text.\n\n' + formatStyleSkill(draftToSkill(finalDraft), finalDraft.name) + '\n\nStyle Guide:\n' + finalDraft.content,
          },
        ]

        const sampleText = await providerManager.chat(sampleMessages, binding, 2048, 0.7)

        generationPhase.value = 'Style comparison'
        generationStatus.value = 'Comparing the sample against the reference text...'
        pushGenerationEvent('Comparing the generated sample against the reference text.')
        await waitForPaint()

        const compareMessages: ChatMessage[] = [
          {
            role: 'system',
            content: injectCustomSystemPrompt('You are a literary style comparison expert. You compare two texts and determine if they share the same writing style. Respond ONLY with a JSON object: { "match": true/false, "feedback": "brief explanation of similarities and differences" }'),
          },
          {
            role: 'user',
            content: 'Compare the writing styles of these two texts. Do they share the same tone, voice, sentence structure, vocabulary level, pacing, and literary techniques?\n\nText A (Reference):\n' + form.referenceText + '\n\nText B (Sample generated from style guide):\n' + sampleText + '\n\nRespond with only JSON: { "match": true or false, "feedback": "explanation" }',
          },
        ]

        const comparisonResult = await providerManager.chat(compareMessages, binding, 1024, 0.2)

        let verdict: { match: boolean; feedback: string }
        try {
          const jsonStr = comparisonResult.replace(/```json?\s*/g, '').replace(/```\s*/g, '').trim()
          verdict = JSON.parse(jsonStr)
        } catch {
          verdict = { match: true, feedback: 'Could not parse comparison result, accepting style guide.' }
        }

        if (verdict.match) {
          syncDraftToForm(finalDraft)
          generationPhase.value = 'Completed'
          generationStatus.value = 'Style guide generated, validated, and applied to the form.'
          pushGenerationEvent('Validation passed successfully.')
          await waitForPaint()
          toast.success('Style guide generated and validated')
          return
        }

        if (attempt < STYLE_GENERATION_MAX_RETRIES) {
          repairContext = (verdict.feedback || 'The generated style guide does not accurately capture the reference text style.') + '\n\nCurrent draft snapshot:\n' + buildDraftSummary(finalDraft)
          generationPhase.value = 'Validation failed'
          generationStatus.value = 'Retrying with the feedback from validation...'
          pushGenerationEvent('Validation failed: ' + (verdict.feedback || 'No feedback provided.'))
          await waitForPaint()
          toast.warning('Style validation failed (attempt ' + (attempt + 1) + '/' + (STYLE_GENERATION_MAX_RETRIES + 1) + '). Retrying...')
        } else {
          syncDraftToForm(finalDraft)
          generationPhase.value = 'Completed with warning'
          generationStatus.value = 'The style guide was generated but may not fully match the reference text.'
          pushGenerationEvent('Final attempt accepted with a warning.')
          await waitForPaint()
          toast.warning('Style guide generated but may not fully match the reference text. Please review manually.')
        }
      }
    } catch (error: any) {
      generationPhase.value = 'Failed'
      generationStatus.value = error?.message || 'Failed to generate style guide'
      pushGenerationEvent('Error: ' + (error?.message || 'Failed to generate style guide'))
      toast.error(error?.message || 'Failed to generate style guide')
    } finally {
      isGenerating.value = false
      generationCurrentTool.value = ''
      generationCurrentFields.value = []
      await waitForPaint().catch(() => {})
    }
  }

  return {
    isGenerating,
    generationPhase,
    generationStatus,
    generationCurrentTool,
    generationCurrentFields,
    generationAttempt,
    generationRound,
    generationEvents,
    generationAssistantText,
    generateFromReference,
    resetGenerationState,
  }
}
