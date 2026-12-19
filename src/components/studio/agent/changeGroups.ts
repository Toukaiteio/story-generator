import { buildTextDiff, type TextDiff } from '@/app'
import type { ProposalLogEntry, ProposalStatus } from '@/composables/useStudioAgent'
import { formatChapterLabel, translatePhrase } from '@/i18n'

export type ChangeGroupKey = 'bible' | 'chapters' | 'characters' | 'elements'
export type ChangeViewTarget = 'story' | 'write' | 'elements'

export interface ChangeRevision extends ProposalLogEntry {
  diff: TextDiff
}

export interface MergedChangeItem {
  key: string
  group: ChangeGroupKey
  title: string
  subtitle: string
  status: ProposalStatus
  pendingId: string | null
  addedChars: number
  removedChars: number
  diff: TextDiff
  revisions: ChangeRevision[]
  error?: string
}

export interface ChangeGroup {
  key: ChangeGroupKey
  label: string
  view: ChangeViewTarget
  items: MergedChangeItem[]
}

const GROUP_META: Record<ChangeGroupKey, { label: string; view: ChangeViewTarget }> = {
  bible: { label: 'Story bible', view: 'story' },
  chapters: { label: 'Chapters', view: 'write' },
  characters: { label: 'Characters', view: 'elements' },
  elements: { label: 'Elements', view: 'elements' },
}

const GROUP_ORDER: ChangeGroupKey[] = ['bible', 'chapters', 'characters', 'elements']
const FULL_REPLACE_KINDS = new Set(['replace_outline', 'set_chapter_content', 'set_chapter_source', 'update_chapter_plan'])

interface TargetDescriptor {
  key: string
  group: ChangeGroupKey
  title: string
  subtitle: string
  sortOrder: number
}

function describeEntry(entry: ProposalLogEntry, order: number): TargetDescriptor {
  const p = entry.proposal
  if (!p) {
    return {
      key: `other:${entry.id}`,
      group: 'bible',
      title: translatePhrase(entry.label),
      subtitle: '',
      sortOrder: order,
    }
  }
  switch (p.kind) {
    case 'set_bible': {
      const fields = (['name', 'theme', 'genre', 'targetReader', 'summary', 'style', 'writingFormat', 'customRequirements'] as const)
        .filter(field => Boolean(p[field]))
        .join(' · ')
      return {
        key: 'bible:settings',
        group: 'bible',
        title: translatePhrase('Story bible'),
        subtitle: fields,
        sortOrder: 0,
      }
    }
    case 'replace_outline':
      return {
        key: 'bible:outline',
        group: 'bible',
        title: translatePhrase('Outline'),
        subtitle: '',
        sortOrder: 1,
      }
    case 'save_writing_style':
      return {
        key: 'bible:writing-style',
        group: 'bible',
        title: translatePhrase('Writing style'),
        subtitle: p.name,
        sortOrder: 2,
      }
    case 'update_chapter_plan':
      return {
        key: `chapter:${p.chapterIndex}:plan`,
        group: 'chapters',
        title: p.title ? `${formatChapterLabel(p.chapterIndex - 1)} · ${p.title}` : formatChapterLabel(p.chapterIndex - 1),
        subtitle: translatePhrase('Chapter plan'),
        sortOrder: p.chapterIndex * 10,
      }
    case 'set_chapter_source':
      return {
        key: `chapter:${p.chapterIndex}:source`,
        group: 'chapters',
        title: formatChapterLabel(p.chapterIndex - 1),
        subtitle: translatePhrase('Chapter source'),
        sortOrder: p.chapterIndex * 10 + 2,
      }
    case 'set_chapter_content':
    case 'edit_chapter_content':
      return {
        key: `chapter:${p.chapterIndex}:content`,
        group: 'chapters',
        title: formatChapterLabel(p.chapterIndex - 1),
        subtitle: translatePhrase(p.kind === 'edit_chapter_content' ? 'Edit chapter prose' : 'Chapter text'),
        sortOrder: p.chapterIndex * 10 + 1,
      }
    case 'create_chapter':
      return {
        key: `chapter:new:${p.title}`,
        group: 'chapters',
        title: p.title,
        subtitle: translatePhrase('New chapter'),
        sortOrder: 100_000 + order,
      }
    case 'delete_chapter':
      return {
        key: `chapter:${p.chapterIndex}:delete`,
        group: 'chapters',
        title: formatChapterLabel(p.chapterIndex - 1),
        subtitle: translatePhrase('Delete chapter'),
        sortOrder: p.chapterIndex * 10 + 9,
      }
    case 'create_character':
      return {
        key: `character:${p.name}`,
        group: 'characters',
        title: p.name,
        subtitle: p.role ? translatePhrase(p.role) : '',
        sortOrder: order,
      }
    case 'update_character':
      return {
        key: `character:${p.characterId ?? p.name}`,
        group: 'characters',
        title: p.newName ? `${p.name} → ${p.newName}` : p.name,
        subtitle: p.role ? translatePhrase(p.role) : translatePhrase('Update character'),
        sortOrder: order,
      }
    case 'delete_character':
      return {
        key: `character:${p.characterId ?? p.name}`,
        group: 'characters',
        title: p.name,
        subtitle: translatePhrase('Delete character'),
        sortOrder: order,
      }
    case 'create_element':
      return {
        key: `element:${p.name}`,
        group: 'elements',
        title: p.name,
        subtitle: p.elementKind ? translatePhrase(p.elementKind) : '',
        sortOrder: order,
      }
    case 'update_element':
      return {
        key: `element:${p.elementId ?? p.name}`,
        group: 'elements',
        title: p.newName ? `${p.name} → ${p.newName}` : p.name,
        subtitle: p.elementKind ? translatePhrase(p.elementKind) : translatePhrase('Update story element'),
        sortOrder: order,
      }
    case 'delete_element':
      return {
        key: `element:${p.elementId ?? p.name}`,
        group: 'elements',
        title: p.name,
        subtitle: translatePhrase('Delete story element'),
        sortOrder: order,
      }
  }
}

export function groupChangesByEntity(entries: ProposalLogEntry[]): {
  groups: ChangeGroup[]
  pendingIds: string[]
  totalItems: number
  totalAdded: number
  totalRemoved: number
} {
  const buckets = new Map<string, { meta: TargetDescriptor; revisions: ChangeRevision[] }>()

  entries.forEach((entry, index) => {
    const meta = describeEntry(entry, index)
    const revision: ChangeRevision = {
      ...entry,
      diff: buildTextDiff(entry.before, entry.after),
    }
    const existing = buckets.get(meta.key)
    if (existing) {
      existing.meta = { ...meta, sortOrder: Math.min(existing.meta.sortOrder, meta.sortOrder) }
      existing.revisions.push(revision)
    } else {
      buckets.set(meta.key, { meta, revisions: [revision] })
    }
  })

  const grouped = new Map<ChangeGroupKey, Array<{ sortOrder: number; item: MergedChangeItem }>>()
  const pendingIds: string[] = []
  let totalItems = 0
  let totalAdded = 0
  let totalRemoved = 0

  for (const { meta, revisions } of buckets.values()) {
    const latest = revisions[revisions.length - 1]
    const kind = latest.proposal?.kind ?? ''
    const baseRevision = FULL_REPLACE_KINDS.has(kind)
      ? (revisions.find(rev => rev.status !== 'declined') ?? latest)
      : latest
    const netDiff = baseRevision === latest
      ? latest.diff
      : buildTextDiff(baseRevision.before, latest.after)

    for (const rev of revisions) {
      if (rev.status === 'pending') pendingIds.push(rev.id)
    }

    const item: MergedChangeItem = {
      key: meta.key,
      group: meta.group,
      title: meta.title,
      subtitle: meta.subtitle,
      status: latest.status,
      pendingId: latest.status === 'pending' ? latest.id : null,
      addedChars: netDiff.addedChars,
      removedChars: netDiff.removedChars,
      diff: netDiff,
      revisions,
      ...(latest.error ? { error: latest.error } : {}),
    }

    totalItems += 1
    totalAdded += item.addedChars
    totalRemoved += item.removedChars

    const list = grouped.get(meta.group) ?? []
    list.push({ sortOrder: meta.sortOrder, item })
    grouped.set(meta.group, list)
  }

  const groups: ChangeGroup[] = GROUP_ORDER.flatMap(key => {
    const list = grouped.get(key)
    if (!list?.length) return []
    list.sort((a, b) => a.sortOrder - b.sortOrder)
    return [{
      key,
      label: translatePhrase(GROUP_META[key].label),
      view: GROUP_META[key].view,
      items: list.map(entry => entry.item),
    }]
  })

  return { groups, pendingIds, totalItems, totalAdded, totalRemoved }
}
