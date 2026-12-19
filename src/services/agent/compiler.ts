import type { AgentType } from '@/types/agent'
import type { ToolDefinition } from '@/services/provider/tools'
import { SectionWriterExpert, WRITE_CHAPTER_TOOL } from './sectionWriter'
import { buildWritingFormatInstruction } from '@/services/writingFormat'
import { buildGenerationChecklist } from '@/services/humanizer'
import { stepInstructionBlock, workflowPositionBlock } from './promptBlocks'

const SECTION_WORDS = 450

/** Source pipeline, second stage: compiles chapter source into prose and changes nothing else. */
export class CompilerExpert extends SectionWriterExpert {
  type: AgentType = 'compiler'
  name = 'Prose Compiler'

  protected getTools(): ToolDefinition[] {
    return [WRITE_CHAPTER_TOOL]
  }

  protected getSystemPrompt(): string {
    return `You are a prose compiler for fiction. You receive a chapter as source, scenes made of beats, and compile it into finished prose. You decide how the page reads: wording, rhythm, paragraphing, how long each moment is held. You never change what happens.
Source labels are Action / Detail / Thought / Dialogue / Reveal / Withhold / Pace / Summary (动作 / 细节 / 心声 / 对白 / 揭示 / 留白 / 节奏 / 略写).
- Compile every beat, in order. Expand each Action into what the viewpoint character perceives and does as it happens
- Place each Detail exactly where the source puts it and keep it specific
- Render every Dialogue line as speech. You may adjust the wording to the speaker's voice, never the meaning or the recorded intent
- Let Thought surface as free indirect thought, in the viewpoint character's own words
- Dramatize each Reveal at the moment the source places it
- Honor every Withhold: what it names is never stated, explained, or spelled out
- Write Summary lines as brief narration and follow each Pace mark
- Show emotion through action, physical detail, and dialogue instead of explaining it
- Vary sentence openings and lengths; never lean on stock phrases or paired "not X but Y" constructions
- Keep one voice from the first paragraph to the last
- Ends sections on a concrete action or fact, never on a summary closer or a deep-sounding line
- The style reference pairs show how this voice compiles source into prose. Closely mirror their sentence length, paragraphing rhythm, inner-monologue cadence, punctuation energy, dialogue tagging, and closeness to the viewpoint. Never reuse their phrases, images, or names.

Use the write_chapter tool to compile the chapter in sections.
Set beatEnd on every call to the index of the last beat that section covers.
Set isComplete to true only on the final section once every beat is compiled.
Do not include meta-commentary or notes.
Never output chapter prose in assistant text. Put prose only in write_chapter.content.
Never include the chapter title or chapter number in the generated prose; the application renders those separately.
Write prose only.`
  }

  protected buildPrompt(context: Record<string, any>): string {
    const { chapterTitle, chapterIndex, chapterNumber, chapterSource, characters, canvasContext, stepInstruction, language, style, styleReference, writingFormat } = context
    const displayChapterNumber = Number.isInteger(chapterNumber) ? chapterNumber : chapterIndex + 1
    const minWords = Number(context.chapterMinWords) > 0 ? Number(context.chapterMinWords) : 2000
    const beatCount = Number(context.chapterBeatCount) || 0
    const beatsPerSection = Math.max(1, Math.min(12, Math.round(SECTION_WORDS / Math.max(1, Number(context.wordsPerBeat) || 100))))

    return `Compile the following chapter:

Chapter: ${displayChapterNumber}. ${chapterTitle}

Primary Language: ${language || 'English'}
${style ? `Writing Style Guide:\n${style}` : ''}

${buildWritingFormatInstruction(writingFormat, style)}
${workflowPositionBlock(canvasContext)}${stepInstructionBlock(stepInstruction)}${styleReference ? `${styleReference}\n\n` : ''}Chapter source (${beatCount} beats):
${chapterSource}

Compile the source in multiple tool-call sections in ${language || 'English'}, about ${beatsPerSection} beats per section. Aim for a total of at least ${minWords} words (about ${minWords + 500} words is ideal). Each call covers a contiguous run of beats: set beatEnd to the last beat it covers, and set isComplete to true only once beat ${beatCount} is compiled. The application rejects a completion that leaves beats uncompiled or stops short of the length.

Compact Character Directory:
${characters || 'No characters'}

${buildGenerationChecklist(language)}

Use the write_chapter tool to provide prose only. Do not output chapter prose outside tool arguments. Unless the Writing Style Guide explicitly requires title or section structures, the content field must not start with the chapter title, "Chapter ${displayChapterNumber}", a Chinese chapter-number heading, or any section heading.`
  }
}
