import { BaseAgent } from './base'
import type { ToolDefinition, ToolCall, ToolResult } from '@/services/provider/tools'
import { containsMetaCommentary, countParagraphs, countWords } from './validation'
import { sanitizeGeneratedChapterContent } from '@/services/writingFormat'
import { auditHumanText, formatAuditForPrompt } from '@/services/humanizer'
import { getRelationshipQueryTools, handleRelationshipQueryTool } from '@/services/relationship/tools'
import { CREATE_ELEMENT_TOOL_NAME, getCreateElementTool, handleCreateElementToolCall } from './elementTool'
import { findReferenceOverlap } from '@/services/writingStyle/reference'
import { isChineseLanguage } from '@/services/chapterSource'

const MAX_GATE_REJECTIONS = 2

interface CompiledSection {
  /** Index of the last source beat this section covers; 0 when the brief has no beats. */
  to: number
  content: string
}

export const WRITE_CHAPTER_TOOL: ToolDefinition = {
  name: 'write_chapter',
  description: 'Write the chapter prose in sections, appending each section until the chapter is complete. Follow the requested output format exactly.',
  parameters: {
    type: 'object',
    properties: {
      content: {
        type: 'string',
        description: 'The next section of chapter prose to append. Do not include chapter title, chapter number, table of contents, notes, labels, or Markdown headings unless Markdown format was explicitly requested.',
      },
      summary: {
        type: 'string',
        description: 'A brief summary of the current section or the chapter so far',
      },
      beatEnd: {
        type: 'number',
        description: 'When the brief has numbered beats, the index of the last beat this section covers. Omit otherwise.',
      },
      fromBeat: {
        type: 'number',
        description: 'Recompile from this beat: replaces every section already compiled for this beat and the beats after it. Use only when the application asks for a recompile.',
      },
      isComplete: {
        type: 'boolean',
        description: 'Whether this section completes the chapter',
      },
    },
    required: ['content', 'isComplete'],
  },
}

/** Shared write_chapter loop: every agent that turns a brief into chapter prose section by section. */
export abstract class SectionWriterExpert extends BaseAgent {
  protected getTools(): ToolDefinition[] {
    return [getCreateElementTool(), ...getRelationshipQueryTools(), WRITE_CHAPTER_TOOL]
  }

  protected async handleToolCall(toolCall: ToolCall, context: Record<string, any>): Promise<ToolResult> {
    const relationshipResult = context.project
      ? await handleRelationshipQueryTool(toolCall, context.project)
      : null
    if (relationshipResult) return relationshipResult

    if (toolCall.name === CREATE_ELEMENT_TOOL_NAME) {
      return handleCreateElementToolCall(toolCall, context.project?.id ?? '', context.chapterIndex ?? 0)
    }

    if (toolCall.name === 'write_chapter') return this.writeSection(toolCall, context)

    return {
      tool_call_id: toolCall.id,
      content: JSON.stringify({ error: `Unknown tool: ${toolCall.name}` }),
    }
  }

  /** Rejects the call but keeps any section text already appended; the model retries with the feedback. */
  private reject(
    toolCall: ToolCall,
    context: Record<string, any>,
    counter: string,
    code: string,
    message: string,
    extra: Record<string, unknown> = {},
  ): ToolResult {
    context[counter] = Number(context[counter] ?? 0) + 1
    return {
      tool_call_id: toolCall.id,
      content: JSON.stringify({ accepted: false, error: code, message, ...extra }),
    }
  }

  private compiledSections(context: Record<string, any>): CompiledSection[] {
    if (!Array.isArray(context._compiledSections)) context._compiledSections = []
    return context._compiledSections
  }

  private rebuildChapter(context: Record<string, any>, sections: CompiledSection[]): void {
    context._compiledSections = sections
    context._chapterDraftChunks = sections.map(section => section.content)
    context._chapterContent = sections.map(section => section.content).join('\n\n')
    context._compiledThrough = sections.length ? sections[sections.length - 1].to : 0
  }

  private async writeSection(toolCall: ToolCall, context: Record<string, any>): Promise<ToolResult> {
    const rawContent = typeof toolCall.arguments.content === 'string' ? toolCall.arguments.content.trim() : ''
    const content = sanitizeGeneratedChapterContent(rawContent, {
      writingFormat: context.writingFormat,
      writingStyle: context.style,
      chapterTitle: context.chapterTitle,
      chapterNumber: context.chapterNumber,
    })
    const summary = typeof toolCall.arguments.summary === 'string' ? toolCall.arguments.summary.trim() : ''
    const isComplete = Boolean(toolCall.arguments.isComplete)
    const chinese = isChineseLanguage(context.language)

    if (!content) {
      return {
        tool_call_id: toolCall.id,
        content: JSON.stringify({ error: 'Chapter content is required' }),
      }
    }

    // Reject AI-sounding sections before they enter the chapter. The model
    // rewrites the flagged section instead of polishing the finished book.
    const sectionAudit = auditHumanText(content)
    if ((sectionAudit.blocking || sectionAudit.score < 70) && Number(context._humanizerRejections ?? 0) < MAX_GATE_REJECTIONS) {
      return this.reject(toolCall, context, '_humanizerRejections', 'ai_writing_tells', chinese
        ? '这一节包含明显的 AI 写作痕迹，本节内容没有被加入章节。请改写被标记的句子，再把改写后的整节重新提交到 write_chapter.content。'
        : 'This section contains AI writing tells that must be fixed before it enters the chapter. Nothing from this section was added. Rewrite the flagged sentences and call write_chapter again with the corrected section.', {
        findings: formatAuditForPrompt(sectionAudit),
      })
    }
    context._humanizerRejections = 0

    const reference: string[] = Array.isArray(context.referenceSamples) ? context.referenceSamples.map(String) : []
    const copied = reference.length ? findReferenceOverlap(content, reference) : null
    if (copied && Number(context._copyRejections ?? 0) < MAX_GATE_REJECTIONS) {
      return this.reject(toolCall, context, '_copyRejections', 'copied_reference', chinese
        ? `这一节从参考文本里原样照搬了一段：「${copied}」。本节内容没有被加入章节。参考文本只用来对齐写法，不要复用它的词句，重写这一节。`
        : `This section copies a passage from the style reference verbatim ("${copied}"). Nothing from this section was added. The reference shows how to write, not what to write: rewrite it without reusing its wording.`)
    }
    context._copyRejections = 0

    const beatCount = Number(context.chapterBeatCount) || 0
    const beatEnd = Number(toolCall.arguments.beatEnd)
    const fromBeat = Number(toolCall.arguments.fromBeat)
    const sections = this.compiledSections(context)
    if (beatCount > 0 && Number.isInteger(fromBeat) && fromBeat > 0) {
      this.rebuildChapter(context, sections.filter(section => section.to < fromBeat))
    }
    const compiledBefore = Number(context._compiledThrough) || 0
    const reportsBeats = beatCount > 0 && Number.isInteger(beatEnd) && beatEnd > compiledBefore
    const compiledThrough = reportsBeats ? Math.min(beatCount, beatEnd) : compiledBefore
    if (reportsBeats) context._beatRangeReported = true

    // A recompile replaces text that was already saved, so the chapter is rebuilt from the kept sections.
    this.rebuildChapter(context, [...this.compiledSections(context), { to: compiledThrough, content }])
    if (reportsBeats) context._compiledThrough = compiledThrough

    if (isComplete && beatCount > 0 && context._beatRangeReported && compiledThrough < beatCount) {
      return this.reject(toolCall, context, '_coverageRejections', 'beats_missing', chinese
        ? `这一节已保留，但章节不能在这里结束：源码第 ${compiledThrough + 1} 到 ${beatCount} 个节拍还没有编译。从第 ${compiledThrough + 1} 个节拍继续，每次用 beatEnd 报告这一节编译到第几个节拍，写完第 ${beatCount} 个节拍才能把 isComplete 设为 true。`
        : `This section was kept, but the chapter cannot end here: beats ${compiledThrough + 1}-${beatCount} of the source have not been compiled yet. Continue with beat ${compiledThrough + 1}, report the last beat each section covers in beatEnd, and set isComplete only when beat ${beatCount} is written.`)
    }

    const minWords = Number(context.chapterMinWords) > 0 ? Number(context.chapterMinWords) : 0
    const totalWords = countWords(context._chapterContent)
    if (isComplete && minWords > 0 && totalWords < minWords) {
      // Reject the completion so the loop keeps writing toward the target.
      return this.reject(toolCall, context, '_lengthRejections', 'chapter_too_short',
        this.tooShortMessage(totalWords, minWords, compiledThrough, beatCount, chinese))
    }

    context._chapterComplete = isComplete
    context._chapterSummary = summary || (isComplete
      ? `${context._chapterContent.substring(0, 200)}...`
      : `${content.substring(0, 200)}...`)

    if (typeof context._onChapterDraftUpdate === 'function') {
      await context._onChapterDraftUpdate({
        content: context._chapterContent,
        summary: context._chapterSummary,
        isComplete,
      })
    }

    return {
      tool_call_id: toolCall.id,
      content: JSON.stringify({
        success: true,
        message: isComplete ? 'Chapter section written and chapter completed successfully' : 'Chapter section written successfully',
        wordCount: countWords(content),
        isComplete,
        ...(beatCount ? { beatEnd: compiledThrough, beatCount } : {}),
      }),
    }
  }

  private tooShortMessage(total: number, min: number, compiledThrough: number, beatCount: number, chinese: boolean): string {
    if (!beatCount || compiledThrough < beatCount) {
      const next = chinese
        ? `全章目前 ${total} 字，目标至少 ${min} 字。先不要结束：把接下来的节拍写足，每个节拍都要在页面上停留，然后继续提交下一节。`
        : `The chapter is ${total} words so far; the target is at least ${min}. Do not set isComplete yet. Hold each remaining beat on the page longer and write the next section toward the target length.`
      return beatCount ? next : (chinese
        ? `全章目前 ${total} 字，目标至少 ${min} 字。先不要结束，继续写下一节。`
        : `The chapter is ${total} words so far; the target is at least ${min}. Do not set isComplete yet. Write the next section to continue the story toward the target length.`)
    }
    const from = Math.max(1, Math.ceil(beatCount / 3))
    return chinese
      ? `全部 ${beatCount} 个节拍都已编译，但全章只有 ${total} 字，目标至少 ${min} 字。用 fromBeat: ${from} 重新编译：从第 ${from} 个节拍起替换已写的部分，让每个节拍在页面上停留得更久（更具体的动作、更完整的对白、更贴近视角的心声），不要新增事件，然后把 isComplete 设为 true。`
      : `All ${beatCount} beats are compiled, but the chapter is only ${total} words; the target is at least ${min}. Recompile with fromBeat: ${from}: replace everything from beat ${from} on, holding each beat on the page longer (more concrete action, fuller dialogue, closer interiority) without adding events, then set isComplete to true.`
  }

  protected shouldStopAfterToolCallRound(context: Record<string, any>): boolean {
    return context._chapterComplete === true && typeof context._chapterContent === 'string' && context._chapterContent.trim().length > 0
  }

  protected shouldStreamToolProgress(_context: Record<string, any>): boolean {
    return true
  }

  protected getToolResultContent(context: Record<string, any>): string | null {
    return typeof context._chapterContent === 'string' ? context._chapterContent : null
  }

  protected getToolProgressKey(context: Record<string, any>): string | null {
    if (!Array.isArray(context._chapterDraftChunks)) return null
    return `chapter-draft:${context._chapterDraftChunks.length}:${context._chapterComplete ? 'done' : 'pending'}`
  }

  protected getFinalToolNames(_context: Record<string, any>): string[] {
    return ['write_chapter']
  }

  parseResponse(response: string): any {
    return { content: response }
  }

  protected validateOutput(response: string, _parsed: any, context: Record<string, any>): string[] {
    const issues: string[] = []
    const text = (typeof context._chapterContent === 'string' && context._chapterContent.trim())
      ? context._chapterContent.trim()
      : response.trim()
    const targetWords = Number(context.chapterMinWords) > 0
      ? Number(context.chapterMinWords)
      : (typeof context.chapterOutline === 'string' ? 1200 : 1000)

    if (!text) issues.push('Written chapter is empty')
    if (containsMetaCommentary(text)) issues.push('Written chapter contains meta commentary or code fences')
    const toolWritten = typeof context._chapterContent === 'string' && context._chapterContent.trim().length > 0
    if (toolWritten && context._chapterComplete !== true) {
      issues.push('The chapter is not complete: keep calling write_chapter until every section is written, then set isComplete to true.')
    } else if (toolWritten && Number(context.chapterBeatCount) > 0 && (Number(context._compiledThrough) || 0) < Number(context.chapterBeatCount)) {
      issues.push(`Only ${Number(context._compiledThrough) || 0} of ${Number(context.chapterBeatCount)} source beats are compiled.`)
    }

    // When using tools, validation is handled by the tool execution.
    // Only validate if we have raw output (fallback mode).
    if (_parsed && _parsed.content && !_parsed.content.includes('{')) {
      return issues
    }

    if (countWords(text) < targetWords) issues.push(`Written chapter is too short; target at least ${targetWords} words`)
    if (countParagraphs(text) < 3) issues.push('Written chapter should contain multiple paragraphs')

    return issues
  }

  protected buildRepairPrompt(context: Record<string, any>, previousResponse: string, issues: string[]): string {
    return `The previous chapter draft did not meet the writing requirements.

Issues:
${issues.map(issue => `- ${issue}`).join('\n')}

Original task:
${this.buildPrompt(context)}

Previous chapter draft:
${previousResponse}

Use the write_chapter tool to continue or rewrite the chapter in sections. Preserve the plot, style, and character intent, but make the chapter substantially more complete and coherent. Set isComplete to true only when the full chapter is finished. Do not output prose outside write_chapter.content.`
  }
}
