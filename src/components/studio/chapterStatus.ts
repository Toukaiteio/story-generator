import type { Chapter, ChapterStatus } from '@/types/chapter'
import { translatePhrase } from '@/i18n'

const STATUS_LABELS: Record<ChapterStatus, string> = {
  outline: 'Idea',
  writing: 'Writing',
  draft: 'Draft',
  proofreading: 'Proofread',
  proofread: 'Proofread',
  polishing: 'Polish',
  polished: 'Final',
}

export function chapterStatusLabel(status: Chapter['status']): string {
  return translatePhrase(STATUS_LABELS[status])
}

/** Working stages every chapter passes through, in story order. */
export const CHAPTER_STATUS_GROUPS: Array<{
  key: string
  label: string
  match: (chapter: Chapter) => boolean
}> = [
  { key: 'idea', label: 'Ideas', match: chapter => chapter.status === 'outline' },
  { key: 'draft', label: 'Drafting', match: chapter => ['writing', 'draft'].includes(chapter.status) },
  {
    key: 'revision',
    label: 'Revision',
    match: chapter => ['proofreading', 'proofread', 'polishing'].includes(chapter.status),
  },
  { key: 'final', label: 'Final', match: chapter => chapter.status === 'polished' },
]

export function chapterStatusVariant(status: Chapter['status']): 'success' | 'warning' | 'accent' | 'default' {
  if (status === 'polished') return 'success'
  if (status === 'proofreading' || status === 'proofread' || status === 'polishing') return 'warning'
  if (status === 'writing' || status === 'draft') return 'accent'
  return 'default'
}
