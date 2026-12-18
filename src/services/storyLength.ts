import type { StoryProject } from '@/types/project'

type LengthFields = Pick<StoryProject, 'chapterCount' | 'chapterConfig'>

/** A planned count of 0 means the story has no fixed length: chapters are added until it resolves. */
export function plannedChapterCount(project: LengthFields): number {
  const configured = Number(project.chapterConfig?.maxChapters ?? project.chapterCount)
  return Number.isFinite(configured) && configured > 0 ? Math.trunc(configured) : 0
}

export function isOpenEndedLength(project: LengthFields): boolean {
  return plannedChapterCount(project) === 0
}
