import { OutlineExpert } from './outline'
import { DetailerExpert } from './detailer'
import { CharacterExpert } from './character'
import { StoryPlannerExpert } from './storyPlanner'
import { ChapterTitlePlannerExpert } from './chapterTitlePlanner'
import { ChapterPlannerExpert } from './chapterPlanner'
import { WriterExpert } from './writer'
import { AuthorExpert } from './author'
import { CompilerExpert } from './compiler'
import { ProofreaderExpert } from './proofreader'
import { PolisherExpert } from './polisher'
import { RelationshipTrackerExpert } from './relationshipTracker'
import type { AgentType } from '@/types/agent'

type RuntimeAgentType = Exclude<AgentType, 'skillAgent' | 'studioAgent'>

export { BaseAgent } from './base'
export type { AgentResult } from './base'
export { runPiAgent } from './piRuntime'
export type { PiAgentRunOptions, PiAgentRunResult, PiToolStatus } from './piRuntime'
export { createPiContextTransformer } from './piContext'
export type { PiContextTransformOptions, PiContextTransformReport } from './piContext'
export { decompileReference } from './styleDecompiler'
export type { StyleDecompilerOptions } from './styleDecompiler'

export const agents = {
  outline: new OutlineExpert(),
  detailer: new DetailerExpert(),
  character: new CharacterExpert(),
  storyPlanner: new StoryPlannerExpert(),
  chapterTitlePlanner: new ChapterTitlePlannerExpert(),
  chapterPlanner: new ChapterPlannerExpert(),
  writer: new WriterExpert(),
  author: new AuthorExpert(),
  compiler: new CompilerExpert(),
  editingAI: new DetailerExpert('editingAI', 'Editing AI'),
  proofreader: new ProofreaderExpert(),
  polisher: new PolisherExpert(),
  relationshipTracker: new RelationshipTrackerExpert(),
}

export function getAgent(type: RuntimeAgentType) {
  return agents[type]
}

export type { ToolDefinition, ToolCall, ToolResult } from '@/services/provider/tools'
