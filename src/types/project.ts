import type { ID, Timestamps } from './common'
import type { CanvasState } from './canvas'
import type { Chapter } from './chapter'
import type { Character } from './character'
import type { StoryElement } from './element'
import type { StyleReferenceSample, WritingStyleSkill } from './writingStyle'
import type { CharacterRelationshipEvent } from './relationship'

export type StoryLength = 'short' | 'medium' | 'long'
export type StoryStatus = 'draft' | 'generating' | 'completed' | 'error'
export type WritingFormat = 'plaintext' | 'markdown'

export type GenerationStage =
  | 'idle'
  | 'planning'
  | 'chapter-outline'
  | 'writing'
  | 'proofreading'
  | 'polishing'
  | 'done'

export interface ChapterConfig {
  maxChapters: number
}

export interface ProjectWritingStyleSnapshot {
  id: ID
  name: string
  description?: string
  content: string
  tags?: string[]
  skill?: WritingStyleSkill
  reference?: string
  samples?: StyleReferenceSample[]
  capturedAt: string
}

export interface StoryProject extends Timestamps {
  id: ID
  name: string
  directoryPath: string
  theme: string
  genre: string
  targetReader: string
  language: string
  style: string
  styleId: string
  writingStyleSnapshot?: ProjectWritingStyleSnapshot | null
  writingFormat: WritingFormat
  chapterCount: number
  chapterConfig: ChapterConfig
  length?: StoryLength
  constraints: {
    required: string[]
    forbidden: string[]
  }
  customRequirements: string
  chapters: Chapter[]
  characters: Character[]
  elements?: StoryElement[]
  relationshipEvents: CharacterRelationshipEvent[]
  knowledgeBaseIds: ID[]
  status: StoryStatus
  generationStage: GenerationStage
  outline: string
  summary: string
  /** Workflow canvas; optional so pre-canvas projects load unchanged. */
  canvas?: CanvasState
  /** Set once the default pipeline template has been seeded, so clearing the canvas stays cleared. */
  canvasSeeded?: boolean
}
