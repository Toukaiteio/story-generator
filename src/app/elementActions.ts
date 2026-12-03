import { extractElementProposals } from '@/services/elements/extract'
import { extractNewConcepts, resolveConceptScanWindow } from '@/services/elements/concepts'
import {
  applyElementProposals as mergeElementProposals,
  createElement,
  latestElementState,
  normalizeElementAliases,
} from '@/services/elements'
import { useStoryProject } from './data'
import { resolveModel } from './modelResolver'
import type { ElementKind, ElementState, ElementStateProposal } from '@/types/element'
import type { StoryProject } from '@/types/project'

export interface ElementDraft {
  kind: ElementKind
  name: string
  aliases?: string[]
  characterId?: string
}

/** All element-bible mutations and the chapter concept scan, behind one port. */
export function createElementActions(requireProject: (projectId?: string) => StoryProject) {
  const projectStore = useStoryProject()

  async function proposeElementStates(chapterId: string, signal?: AbortSignal): Promise<ElementStateProposal[]> {
    const project = requireProject()
    const chapterIndex = project.chapters.findIndex(item => item.id === chapterId)
    const chapter = project.chapters[chapterIndex]
    if (!chapter || !chapter.content.trim()) throw new Error('Chapter has no content to analyze.')
    const { modelRef } = resolveModel('relationshipTracker')
    return extractElementProposals(project, chapter.content, chapterIndex, modelRef, signal)
  }

  async function applyElementProposals(proposals: ElementStateProposal[]): Promise<void> {
    const project = requireProject()
    const elements = mergeElementProposals(project.elements ?? [], proposals)
    await projectStore.updateProject(project.id, { elements })
  }

  /**
   * Cheap new-concept scan over the text added since the last scan. Below the
   * size or interval gate it returns [] without touching the model, so typing
   * and autosave never burn tokens.
   */
  async function scanChapterConcepts(
    chapterId: string,
    options: { dismissedNames?: string[]; force?: boolean } = {},
  ): Promise<ElementStateProposal[]> {
    const project = requireProject()
    const chapterIndex = project.chapters.findIndex(item => item.id === chapterId)
    const chapter = project.chapters[chapterIndex]
    if (!chapter) throw new Error('Chapter not found.')
    const content = chapter.content
    const decision = resolveConceptScanWindow({
      contentLength: content.length,
      scannedChars: chapter.conceptScanChars ?? 0,
      scannedAt: Date.parse(chapter.conceptScanAt ?? '') || 0,
      now: Date.now(),
      force: options.force,
    })

    if (decision.action === 'skip') return []
    if (decision.action === 'rebaseline') {
      const chapters = project.chapters.map(item => item.id === chapterId
        ? { ...item, conceptScanChars: content.length }
        : item)
      await projectStore.updateProject(project.id, { chapters })
      return []
    }

    const { modelRef } = resolveModel('relationshipTracker')
    const proposals = await extractNewConcepts({
      text: content.slice(decision.from),
      chapterIndex,
      existing: project.elements ?? [],
      dismissedNames: options.dismissedNames,
      modelRef,
    })
    const latest = requireProject()
    const chapters = latest.chapters.map(item => item.id === chapterId
      ? { ...item, conceptScanChars: content.length, conceptScanAt: new Date().toISOString() }
      : item)
    await projectStore.updateProject(latest.id, { chapters })
    return proposals
  }

  async function addElement(draft: ElementDraft): Promise<void> {
    const project = requireProject()
    const element = createElement({ kind: draft.kind, name: draft.name, aliases: draft.aliases, characterId: draft.characterId })
    await projectStore.updateProject(project.id, {
      elements: [...(project.elements ?? []), element],
    })
  }

  async function removeElement(elementId: string): Promise<void> {
    const project = requireProject()
    await projectStore.updateProject(project.id, {
      elements: (project.elements ?? []).filter(item => item.id !== elementId),
    })
  }

  async function setElementAliases(elementId: string, aliases: string[]): Promise<void> {
    const project = requireProject()
    const elements = (project.elements ?? []).map(element =>
      element.id === elementId
        ? { ...element, aliases: normalizeElementAliases(aliases, element.name), updatedAt: new Date().toISOString() }
        : element
    )
    await projectStore.updateProject(project.id, { elements })
  }

  async function linkElementCharacter(elementId: string, characterId: string | null): Promise<void> {
    const project = requireProject()
    const elements = (project.elements ?? []).map(element =>
      element.id === elementId
        ? { ...element, characterId: characterId?.trim() || undefined, updatedAt: new Date().toISOString() }
        : element
    )
    await projectStore.updateProject(project.id, { elements })
  }

  async function updateElementStates(elementId: string, states: ElementState[]): Promise<void> {
    const project = requireProject()
    await projectStore.updateProject(project.id, {
      elements: (project.elements ?? []).map(element =>
        element.id === elementId
          ? { ...element, states: [...states].sort((a, b) => a.chapterIndex - b.chapterIndex), updatedAt: new Date().toISOString() }
          : element
      ),
    })
  }

  async function setElementStatus(elementId: string, status: ElementState['status']): Promise<void> {
    const project = requireProject()
    const elements = (project.elements ?? []).map(element =>
      element.id === elementId && latestElementState(element)
        ? {
            ...element,
            states: element.states.map((state, index) =>
              index === element.states.length - 1 ? { ...state, status } : state),
          }
        : element
    )
    await projectStore.updateProject(project.id, { elements })
  }

  return {
    proposeElementStates,
    applyElementProposals,
    scanChapterConcepts,
    addElement,
    removeElement,
    setElementAliases,
    linkElementCharacter,
    updateElementStates,
    setElementStatus,
  }
}
