import type { AgentType } from '@/types/agent'
import { SectionWriterExpert } from './sectionWriter'
import { buildWritingFormatInstruction } from '@/services/writingFormat'
import { buildGenerationChecklist } from '@/services/humanizer'
import { stepInstructionBlock, workflowPositionBlock } from './promptBlocks'

/** Direct pipeline: turns the chapter plan into prose in one pass. */
export class WriterExpert extends SectionWriterExpert {
  type: AgentType = 'writer'
  name = 'Writing Expert'

  protected getSystemPrompt(): string {
    return `You are an expert fiction writer. Your job is to write compelling chapter content that:
- Maintains consistent voice and style throughout
- Shows emotion through action, physical detail, and dialogue instead of explaining it
- Creates concrete scenes with specific, observable details rather than generic sensory adjectives
- Varies sentence openings and lengths; never leans on stock phrases or paired "not X but Y" constructions
- Advances the plot naturally through character actions
- Balances dialogue, description, and internal monologue
- Controls pacing and tension effectively
- Stays faithful to character personalities and the established outline
- Ends sections on a concrete action or fact, never on a summary closer or a deep-sounding line

Use the write_chapter tool to write the chapter in multiple sections.
Each tool call should provide the next section of prose, typically 300-600 words.
Set isComplete to true only on the final section once the full chapter is done.
When your prose introduces an important NEW named character, place, object, faction, or ongoing thread that the State of the World does not list, call create_story_element for it once with a one-line summary. Never recreate a tracked element; skip minor or unnamed figures.
Do not include meta-commentary or notes.
Never output chapter prose in assistant text. Put prose only in write_chapter.content.
Never include the chapter title or chapter number in the generated prose; the application renders those separately.
Write prose only.`
  }

  protected buildPrompt(context: Record<string, any>): string {
    const { chapterOutline, chapterTitle, chapterIndex, chapterNumber, characters, relationships, previousSummary, elements, canvasContext, stepInstruction, language, style, writingFormat } = context
    const displayChapterNumber = Number.isInteger(chapterNumber) ? chapterNumber : chapterIndex + 1
    const minWords = Number(context.chapterMinWords) > 0 ? Number(context.chapterMinWords) : 2000

    return `Write the following chapter:

Chapter to write: ${displayChapterNumber}. ${chapterTitle}

Primary Language: ${language || 'English'}
${style ? `Writing Style Guide:\n${style}` : 'Writing Style: Use a writing style appropriate for the genre and target reader.'}

${buildWritingFormatInstruction(writingFormat, style)}

Chapter Outline:
${typeof chapterOutline === 'string' ? chapterOutline : JSON.stringify(chapterOutline, null, 2)}

Characters:
${characters}

${relationships ? `Relationship Guidance:\n${relationships}\n` : 'Relationship details are not inlined. Use relationship query tools only for specific character dynamics needed for this chapter.\n'}
${previousSummary ? `Previous Story Summary:\n${previousSummary}` : 'This is the first chapter.'}

${elements ? `State of the World (current facts to obey):\n${elements}\n` : ''}${workflowPositionBlock(canvasContext)}${stepInstructionBlock(stepInstruction)}
Write the chapter in multiple tool-call sections in ${language || 'English'}. Aim for a total of at least ${minWords} words across all sections (about ${minWords + 500} words is ideal). Each section should stay focused and substantial, but do not try to fit the whole chapter into one tool call. Include natural dialogue and concrete, specific descriptions; advance the plot according to the outline. Show emotion through action and detail instead of explaining it. Do not use stock phrases, paired "not X but Y" constructions, or summary closers. Only set isComplete to true once the chapter is genuinely finished at that length; the application rejects premature completions.

${buildGenerationChecklist(language)}

Use the write_chapter tool to provide prose content only. Do not output chapter prose outside tool arguments. Unless the Writing Style Guide explicitly requires title or section structures, the content field must not start with the chapter title, "Chapter ${displayChapterNumber}", a Chinese chapter-number heading, or any section heading.`
  }
}
