import type { ID, Timestamps } from './common'
import type { ChapterAuditIssue } from '@/services/generation/types'

export type ChapterStatus =
  | 'outline'
  | 'writing'
  | 'draft'
  | 'proofreading'
  | 'proofread'
  | 'polishing'
  | 'polished'

export interface ChapterOutline {
  objective: string
  conflict: string
  keyEvents: string[]
  characterActions: string[]
  infoReveals: string[]
  endingHook: string
}

export interface ChapterContentVersion {
  id: ID
  label: string
  content: string
  proofreadingIssues?: ChapterAuditIssue[]
  createdAt: string
}

export interface ChapterAnnotation {
  id: ID
  excerpt: string
  note: string
  author?: 'agent' | 'user'
  createdAt: string
}

export interface Chapter extends Timestamps {
  id: ID
  index: number
  title: string
  outline: ChapterOutline
  content: string
  proofreadingIssues: ChapterAuditIssue[]
  proofreadingIssuesStale?: boolean
  annotations?: ChapterAnnotation[]
  contentVersions: ChapterContentVersion[]
  polishedContent: string
  status: ChapterStatus
  summary: string
  /** Chapter source the prose was compiled from; see services/chapterSource. */
  source?: string
  characterStateUpdates: Record<ID, string>
  /** Concept-scan bookkeeping: content length already analyzed and when. */
  conceptScanChars?: number
  conceptScanAt?: string
}
