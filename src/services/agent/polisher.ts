import { BaseAgent } from './base'
import type { AgentType } from '@/types/agent'
import type { ToolDefinition, ToolCall, ToolResult } from '@/services/provider/tools'
import { countWords } from './validation'
import { getRelationshipQueryTools, handleRelationshipQueryTool } from '@/services/relationship/tools'
import { buildWritingFormatInstruction, sanitizeGeneratedChapterContent } from '@/services/writingFormat'
import { CREATE_ELEMENT_TOOL_NAME, getCreateElementTool, handleCreateElementToolCall } from './elementTool'
import { stepInstructionBlock, workflowPositionBlock } from './promptBlocks'

export class PolisherExpert extends BaseAgent {
  type: AgentType = 'polisher'
  name = 'Polishing Expert'

  protected getTools(): ToolDefinition[] {
    return [
      getCreateElementTool(),
      ...getRelationshipQueryTools(),
      {
        name: 'fix_section',
        description: 'Fix a specific section of the chapter. Use this for targeted fixes instead of polishing the entire chapter.',
        parameters: {
          type: 'object',
          properties: {
            sectionStart: {
              type: 'number',
              description: 'Start word index of the section to fix',
            },
            sectionEnd: {
              type: 'number',
              description: 'End word index of the section to fix',
            },
            fixedText: {
              type: 'string',
              description: 'The polished/fixed text for this section',
            },
            reason: {
              type: 'string',
              description: 'Brief reason for the fix (e.g., "improved prose rhythm", "fixed consistency issue")',
            },
          },
          required: ['sectionStart', 'sectionEnd', 'fixedText', 'reason'],
        },
      },
      {
        name: 'polish_complete',
        description: 'Mark polishing as complete when all issues are fixed',
        parameters: {
          type: 'object',
          properties: {
            finalContent: {
              type: 'string',
              description: 'The final polished text for the current chapter or current segment.',
            },
            issueResults: {
              type: 'array',
              description: 'Repair status for issues relevant to this polishing pass.',
              items: {
                type: 'object',
                properties: {
                  issueId: { type: 'string', description: 'The issue id being reported.' },
                  status: { type: 'string', enum: ['fixed', 'ignored', 'failed'], description: 'Issue repair status.' },
                  result: { type: 'string', description: 'Brief explanation of what changed or why it was not changed.' },
                },
                required: ['issueId', 'status', 'result'],
              },
            },
          },
          required: ['finalContent'],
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

    if (toolCall.name === 'fix_section') {
      // Record the section fix
      if (!context._fixes) context._fixes = []
      context._fixes.push({
        start: toolCall.arguments.sectionStart,
        end: toolCall.arguments.sectionEnd,
        text: toolCall.arguments.fixedText,
        reason: toolCall.arguments.reason,
      })
      return {
        tool_call_id: toolCall.id,
        content: JSON.stringify({ success: true, message: 'Section fixed', wordCount: countWords(toolCall.arguments.fixedText) }),
      }
    }

    if (toolCall.name === 'polish_complete') {
      // Store the final polished content
      context._polishedContent = sanitizeGeneratedChapterContent(String(toolCall.arguments.finalContent ?? ''), {
        writingFormat: context.writingFormat,
        writingStyle: context.style,
        chapterTitle: context.chapterTitle,
        chapterNumber: context.chapterNumber,
      })
      context._issueResults = Array.isArray(toolCall.arguments.issueResults)
        ? toolCall.arguments.issueResults.map((item: any) => ({
          issueId: String(item?.issueId ?? '').trim(),
          status: item?.status === 'fixed' || item?.status === 'ignored' || item?.status === 'failed' ? item.status : 'fixed',
          result: String(item?.result ?? '').trim(),
        })).filter((item: any) => item.issueId)
        : []
      return {
        tool_call_id: toolCall.id,
        content: JSON.stringify({ success: true, message: 'Polishing complete', wordCount: countWords(context._polishedContent), issueResults: context._issueResults }),
      }
    }

    return {
      tool_call_id: toolCall.id,
      content: JSON.stringify({ error: `Unknown tool: ${toolCall.name}` }),
    }
  }

  protected getSystemPrompt(): string {
    return `You are an expert prose editor for fiction. Your job is to polish chapters and fix issues.

For each issue found by Proofreading or Polish review:
1. Use fix_section to improve prose in that specific location
2. Provide brief reason for each fix
3. When all issues for the current pass are addressed, use polish_complete with finalContent and issueResults

Rules:
- Use fix_section for targeted improvements (word choice, rhythm, clarity)
- Fix prose issues section by section, not the entire chapter at once
- Preserve story meaning, plot, and character voices
- Include all original content for the current input segment or chapter, just enhanced
- When fixing, provide exact word indices and replacement text
- When specific issues are supplied, make the minimal necessary edits for those issues only
- Do not perform broad rewrites, scene expansion, paragraph reordering, or unrelated style changes
- Do not output polished prose in assistant text. Put final prose only in polish_complete.finalContent.

Tools available:
- fix_section: Polish a specific section of text
- polish_complete: Submit final polished text for the current pass and issue repair statuses
- create_story_element: Only when your rewritten text names an important NEW concept the tracked element list lacks; never recreate tracked elements
- get_character_profile: Query a specific character only when voice or behavior details are needed
- relationship query tools: Query specific relationship facts only when preserving character dynamics requires it`
  }

  protected buildPrompt(context: Record<string, any>): string {
    const { content, chapterTitle, chapterNumber, characters, canvasContext, stepInstruction, language, style, writingFormat, proofreadingIssues, humanizerFindings, range } = context

    const isChunked = !!range
    const rangeInfo = range ? `\nProcessing segment: part ${range.index + 1}/${range.total}, estimated tokens ${range.tokenStart}-${range.tokenEnd} of ${range.tokenTotal}.` : ''

    let issuesSection = ''
    if (proofreadingIssues && proofreadingIssues.length > 0) {
      issuesSection = `\nProofreading Issues to Address:\n${proofreadingIssues.map((issue: any, i: number) =>
        `${i + 1}. [${issue.id}] ${issue.title} (${issue.severity})\n   Problem: ${issue.explanation}\n   Suggested fix: ${issue.suggestedFix}${issue.adjustment ? `\n   User adjustment: ${issue.adjustment}` : ''}${issue.excerpt ? `\n   Excerpt: ${issue.excerpt}` : ''}`
      ).join('\n\n')}\n`
    }

    const chinese = /^(zh|cn|chinese|中文|汉语)/i.test(String(language ?? ''))
    const humanizerSection = humanizerFindings
      ? chinese
        ? `\n需要去掉的 AI 写作痕迹：\n${humanizerFindings}\n只改写被标记的句子，让它像人写的。保留所有事实、情节和人物声音。\n`
        : `\nHumanizer tells to remove:\n${humanizerFindings}\nRewrite the flagged prose so it reads like a person wrote it. Sentence-level rewriting is allowed for these tells. Keep every fact, story beat, and character voice.\n`
      : ''

    if (isChunked) {
      return `Polish this chapter segment for prose quality and address any issues:

Chapter: ${chapterNumber ? `${chapterNumber}. ` : ''}${chapterTitle}${rangeInfo}
Language: ${language || 'English'}
Format: ${writingFormat || 'plaintext'}
${issuesSection}${humanizerSection}${issuesSection || humanizerSection ? '' : '\nNo issue was assigned to this segment. Return the segment unchanged through polish_complete.\n'}
Compact Character Directory:
${characters || 'No characters'}

${workflowPositionBlock(canvasContext)}${stepInstructionBlock(stepInstruction)}Text segment:
${content}

Use get_character_profile or relationship query tools only for specific character facts needed in this segment.

Only change text needed to fix the listed issues or the explicit user adjustment. Do not reorder paragraphs or add or remove scene content.
Use fix_section only for targeted fixes. When done with this segment, call polish_complete with only the polished segment text in finalContent. Do not output polished prose outside tool arguments.
For every issue listed above, include an item in issueResults using that issue id and status fixed, ignored, or failed.`
    }

    return `Polish this chapter for prose quality and address the following issues:

Chapter: ${chapterNumber ? `${chapterNumber}. ` : ''}${chapterTitle}
Primary Language: ${language || 'English'}
${style ? `Target Style Guide:\n${style}` : ''}

${buildWritingFormatInstruction(writingFormat, style)}
${issuesSection}${humanizerSection}
Compact Character Directory:
${characters || 'No characters'}

${workflowPositionBlock(canvasContext)}${stepInstructionBlock(stepInstruction)}Content to polish (${countWords(content)} words):
${content}

Use get_character_profile for character details only when needed. Use relationship query tools for specific relationship checks, preferably with character IDs from the compact directory.

Use fix_section for each area that needs improvement. When all issues are fixed, call polish_complete with the final polished chapter and issueResults. Do not output polished prose outside tool arguments.`
  }

  parseResponse(response: string, context?: Record<string, any>): any {
    return {
      content: context?._polishedContent || response.trim(),
      fixes: context?._fixes || [],
      issueResults: context?._issueResults || [],
    }
  }

  protected shouldStopAfterToolCallRound(context: Record<string, any>): boolean {
    return typeof context._polishedContent === 'string' && context._polishedContent.trim().length > 0
  }

  protected getToolResultContent(context: Record<string, any>): string | null {
    return typeof context._polishedContent === 'string' ? context._polishedContent : null
  }

  protected getFinalToolNames(_context: Record<string, any>): string[] {
    return ['polish_complete']
  }

  protected getStructuredResult(context: Record<string, any>): any {
    return {
      fixes: context._fixes || [],
      issueResults: context._issueResults || [],
    }
  }

  protected validateOutput(response: string, parsed: any, context: Record<string, any>): string[] {
    const issues: string[] = []

    if (typeof context._polishedContent === 'string' && context._polishedContent.trim()) {
      return issues
    }

    // Check if tools were used
    if (response.includes('fix_section') || response.includes('polish_complete')) {
      // Tool-based approach is valid
      if (!context._polishedContent && !context._fixes) {
        issues.push('Polish tools were called but no content was generated')
      }
      return issues
    }

    // Fallback validation for non-tool responses
    const text = response.trim()
    if (!text) {
      issues.push('Polish output is empty')
    } else if (response.length > 500 && !response.includes('fix_section')) {
      issues.push('Must use fix_section tool for targeted prose improvements, not free-form output')
    }

    return issues
  }

  protected buildRepairPrompt(context: Record<string, any>, previousResponse: string, issues: string[]): string {
    const { content, chapterTitle, chapterNumber, language, proofreadingIssues, stepInstruction } = context

    return `You failed to use the fix_section or polish_complete tools correctly.

Issues to fix:
${issues.map(issue => `- ${issue}`).join('\n')}

Task: Polish chapter "${chapterTitle}" and fix these issues:
${proofreadingIssues && proofreadingIssues.length > 0 ? proofreadingIssues.map((issue: any) => `- ${issue.title}: ${issue.suggestedFix}`).join('\n') : 'General prose polish'}

Chapter content (${countWords(content)} words):
${content}

CRITICAL: You MUST use fix_section for each area needing improvement, then call polish_complete when done. Do NOT output free-form text or duplicate polished prose outside tool arguments.`
  }
}
