import type { GenerationStage } from '@/types/project'

export interface GenerationError {
  id: string
  stage: string
  message: string
  timestamp: string
}

export interface ToolContinuationRequest {
  id: string
  workflow: string
  rounds: number
  finalToolNames: string[]
  continue: () => void
  stop: () => void
}

export interface ManualTaskState {
  stage: GenerationStage
  message: string
  chapterIndex?: number | null
}
