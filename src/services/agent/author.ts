import { BaseAgent } from './base'
import type { AgentType } from '@/types/agent'
import type { ToolDefinition, ToolCall, ToolResult } from '@/services/provider/tools'
import { getRelationshipQueryTools, handleRelationshipQueryTool } from '@/services/relationship/tools'
import { CREATE_ELEMENT_TOOL_NAME, getCreateElementTool, handleCreateElementToolCall } from './elementTool'
import { stepInstructionBlock, workflowPositionBlock } from './promptBlocks'
import { auditChapterSource, isChineseLanguage, parseChapterSource, renderChapterSource } from '@/services/chapterSource'
import { chapterSourceSpec } from '@/services/chapterSource/spec'

const MAX_SOURCE_REJECTIONS = 2
const STYLE_NOTES_LIMIT = 1500

/** Source pipeline, first stage: decides what the chapter does and records it as chapter source. */
export class AuthorExpert extends BaseAgent {
  type: AgentType = 'author'
  name = 'Chapter Author'

  protected getTools(): ToolDefinition[] {
    return [
      getCreateElementTool(),
      ...getRelationshipQueryTools(),
      {
        name: 'submit_chapter_source',
        description: 'Submit the complete chapter source: every scene and beat of the chapter in the chapter source format.',
        parameters: {
          type: 'object',
          properties: {
            source: { type: 'string', description: 'The full chapter source. Not prose.' },
            summary: { type: 'string', description: 'One or two sentences on what the chapter does in the story' },
          },
          required: ['source'],
        },
      },
    ]
  }

  protected async handleToolCall(toolCall: ToolCall, context: Record<string, any>): Promise<ToolResult> {
    const relationshipResult = context.project
      ? await handleRelationshipQueryTool(toolCall, context.project)
      : null
    if (relationshipResult) return relationshipResult

    if (toolCall.name === CREATE_ELEMENT_TOOL_NAME) {
      return handleCreateElementToolCall(toolCall, context.project?.id ?? '', context.chapterIndex ?? 0)
    }

    if (toolCall.name !== 'submit_chapter_source') {
      return {
        tool_call_id: toolCall.id,
        content: JSON.stringify({ error: `Unknown tool: ${toolCall.name}` }),
      }
    }

    const source = typeof toolCall.arguments.source === 'string' ? toolCall.arguments.source.trim() : ''
    const chinese = isChineseLanguage(context.language)
    const { beats, issues } = auditChapterSource(source, { minBeats: Number(context.sourceMinBeats) || undefined })
    if (issues.length && Number(context._sourceRejections ?? 0) < MAX_SOURCE_REJECTIONS) {
      context._sourceRejections = Number(context._sourceRejections ?? 0) + 1
      return {
        tool_call_id: toolCall.id,
        content: JSON.stringify({
          accepted: false,
          error: 'invalid_chapter_source',
          message: chinese
            ? '这份章节源码没有通过检查，什么都没有被采用。按下面列出的问题修改后，用 submit_chapter_source 重新提交完整源码。'
            : 'This chapter source failed its checks and nothing was kept. Fix the problems below, then submit the complete source again through submit_chapter_source.',
          issues,
        }),
      }
    }

    context._chapterSource = beats ? renderChapterSource(parseChapterSource(source)) : source
    context._chapterSourceBeats = beats
    const summary = typeof toolCall.arguments.summary === 'string' ? toolCall.arguments.summary.trim() : ''
    if (summary) context._chapterSummary = summary

    return {
      tool_call_id: toolCall.id,
      content: JSON.stringify({ accepted: true, beats, message: `Chapter source accepted: ${beats} beats.` }),
    }
  }

  protected shouldStopAfterToolCallRound(context: Record<string, any>): boolean {
    return typeof context._chapterSource === 'string' && context._chapterSource.trim().length > 0
  }

  /** Source is not chapter prose; streaming it would read as the chapter being written. */
  protected shouldStreamToolProgress(_context: Record<string, any>): boolean {
    return false
  }

  protected getToolResultContent(context: Record<string, any>): string | null {
    return typeof context._chapterSource === 'string' ? context._chapterSource : null
  }

  protected getFinalToolNames(_context: Record<string, any>): string[] {
    return ['submit_chapter_source']
  }

  protected getStructuredResult(context: Record<string, any>): any {
    return { beats: context._chapterSourceBeats ?? 0 }
  }

  parseResponse(response: string): any {
    return { content: response }
  }

  protected validateOutput(response: string, _parsed: any, context: Record<string, any>): string[] {
    if (typeof context._chapterSource === 'string' && context._chapterSource.trim()) return []
    // A reasoning model may answer in text instead of calling the tool; accept that text when it parses.
    if (auditChapterSource(response).beats) {
      context._chapterSource = renderChapterSource(parseChapterSource(response))
      return []
    }
    return ['Chapter source is missing: call submit_chapter_source with the complete source']
  }

  protected getSystemPrompt(): string {
    return `You are the author of this novel. You decide what happens in a chapter and why, and you record those decisions as chapter source. You do not write prose.
- Make every event in the outline happen, in an order that shows each cause before its effect
- Every character acts from what they want in the scene, not from what the plot needs
- Choose details a person would notice: specific, slightly off-center, never a summary adjective
- Dialogue is negotiation. People deflect, answer a different question, and mean something other than what they say. Record the intent in parentheses
- Decide what the reader is not told. A chapter that explains every feeling reads as machine-written; Withhold is where the reader does the work
- Keep to the facts in State of the World
When your source introduces an important NEW named character, place, object, faction, or ongoing thread that the State of the World does not list, call create_story_element for it once with a one-line summary. Never recreate a tracked element; skip minor or unnamed figures.
Never output chapter prose. Put the source only in submit_chapter_source.source.`
  }

  protected buildPrompt(context: Record<string, any>): string {
    const { chapterOutline, chapterTitle, chapterIndex, chapterNumber, characters, relationships, previousSummary, elements, canvasContext, stepInstruction, language, targetBeats, minBeats, wordsPerBeat, sourceExample, style } = context
    const displayChapterNumber = Number.isInteger(chapterNumber) ? chapterNumber : chapterIndex + 1
    const hint = isChineseLanguage(language)
      ? `展开成正文后每个节拍大约 ${wordsPerBeat} 字；全章写 ${targetBeats} 个节拍左右，不少于 ${minBeats} 个。`
      : `Each beat expands to about ${wordsPerBeat} words of prose; write about ${targetBeats} beats for the chapter, and no fewer than ${minBeats}.`
    const styleNotes = typeof style === 'string' ? style.trim().slice(0, STYLE_NOTES_LIMIT) : ''

    return `Write the chapter source for the following chapter:

Chapter: ${displayChapterNumber}. ${chapterTitle}

Primary Language: ${language || 'English'}
${styleNotes ? `\nAuthor's style notes (follow these only for point of view, tense, and person; do not write prose):\n${styleNotes}\n` : ''}
Chapter Outline:
${typeof chapterOutline === 'string' ? chapterOutline : JSON.stringify(chapterOutline, null, 2)}

Characters:
${characters}

${relationships ? `Relationship Guidance:\n${relationships}\n` : 'Relationship details are not inlined. Use relationship query tools only for specific character dynamics needed for this chapter.\n'}
${previousSummary ? `Previous Story Summary:\n${previousSummary}` : 'This is the first chapter.'}

${elements ? `State of the World (current facts to obey):\n${elements}\n` : ''}${workflowPositionBlock(canvasContext)}${stepInstructionBlock(stepInstruction)}${chapterSourceSpec(language, hint)}
${sourceExample ? `\n\nExample of the format, decompiled from the style reference (match its resolution, never its content):\n${sourceExample}\n` : ''}
Call submit_chapter_source once with the complete source in source. Do not write prose, and do not print the source as assistant text.`
  }

  protected buildRepairPrompt(context: Record<string, any>, previousResponse: string, issues: string[]): string {
    return `The chapter source you submitted did not meet the requirements.

Issues:
${issues.map(issue => `- ${issue}`).join('\n')}

Original task:
${this.buildPrompt(context)}

Previous submission:
${previousResponse}

Call submit_chapter_source again with the corrected complete source. Keep the story decisions intact.`
  }
}
