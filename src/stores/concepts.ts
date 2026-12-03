import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useProjectStore } from './project'
import { readJsonStorage, writeJsonStorage } from '@/lib/storage'
import type { ElementStateProposal, StoryElement } from '@/types/element'

const CONCEPTS_STORAGE_KEY = 'story-generator.concepts.v1'

interface PersistedConcepts {
  byProject: Record<string, ElementStateProposal[]>
  dismissed: Record<string, string[]>
}

function keyOf(proposal: Pick<ElementStateProposal, 'kind' | 'name'>) {
  return `${proposal.kind}:${proposal.name.trim().toLowerCase()}`
}

function nameKey(name: string) {
  return name.trim().toLowerCase()
}

function knownElementNames(elements: StoryElement[] | undefined): Set<string> {
  const names = new Set<string>()
  for (const element of elements ?? []) {
    names.add(nameKey(element.name))
    for (const alias of element.aliases ?? []) names.add(nameKey(alias))
  }
  return names
}

/**
 * Pending new-concept candidates found by background scans, persisted per
 * project so reloading never drops candidates whose chapter span was already
 * marked as scanned.
 */
export const useConceptStore = defineStore('concepts', () => {
  const projectStore = useProjectStore()
  const persisted = readJsonStorage<PersistedConcepts>(CONCEPTS_STORAGE_KEY, {
    byProject: {},
    dismissed: {},
  })

  const proposalsByProject = ref<Record<string, ElementStateProposal[]>>(
    persisted.byProject && typeof persisted.byProject === 'object' ? persisted.byProject : {},
  )
  const dismissedByProject = ref<Record<string, string[]>>(
    persisted.dismissed && typeof persisted.dismissed === 'object' ? persisted.dismissed : {},
  )

  const activeId = computed(() => projectStore.activeProjectId ?? '')

  const proposals = computed<ElementStateProposal[]>(() => {
    const id = activeId.value
    if (!id) return []
    const list = proposalsByProject.value[id] ?? []
    const known = knownElementNames(projectStore.activeProject?.elements)
    return list.filter(item => item.name && !known.has(nameKey(item.name)))
  })

  const dismissedNames = computed<string[]>(() => {
    const id = activeId.value
    return id ? (dismissedByProject.value[id] ?? []) : []
  })

  function persist() {
    writeJsonStorage(CONCEPTS_STORAGE_KEY, {
      byProject: proposalsByProject.value,
      dismissed: dismissedByProject.value,
    })
  }

  function addFound(items: ElementStateProposal[]): number {
    const id = activeId.value
    if (!id || !items.length) return 0
    const current = proposals.value
    const existingKeys = new Set(current.map(keyOf))
    const dismissed = new Set(dismissedNames.value)
    const known = knownElementNames(projectStore.activeProject?.elements)
    const next = items.filter(item => {
      const normalized = nameKey(item.name)
      return Boolean(normalized)
        && !known.has(normalized)
        && !dismissed.has(normalized)
        && !existingKeys.has(keyOf(item))
    })
    if (!next.length) return 0
    proposalsByProject.value = {
      ...proposalsByProject.value,
      [id]: [...current, ...next],
    }
    persist()
    return next.length
  }

  function removeProposals(items: ElementStateProposal[]) {
    const id = activeId.value
    if (!id || !items.length) return
    const removed = new Set(items.map(keyOf))
    const remaining = (proposalsByProject.value[id] ?? []).filter(item => !removed.has(keyOf(item)))
    proposalsByProject.value = { ...proposalsByProject.value, [id]: remaining }
    persist()
  }

  function dismissAll() {
    const id = activeId.value
    if (!id) return
    const names = new Set(dismissedNames.value)
    for (const item of proposals.value) names.add(nameKey(item.name))
    dismissedByProject.value = { ...dismissedByProject.value, [id]: [...names].slice(-200) }
    proposalsByProject.value = { ...proposalsByProject.value, [id]: [] }
    persist()
  }

  function clear() {
    const id = activeId.value
    if (!id) return
    proposalsByProject.value = { ...proposalsByProject.value, [id]: [] }
    persist()
  }

  watch(
    () => projectStore.activeProject?.elements,
    elements => {
      const id = activeId.value
      if (!id) return
      const stored = proposalsByProject.value[id]
      if (!stored?.length) return
      const known = knownElementNames(elements)
      const filtered = stored.filter(item => !known.has(nameKey(item.name)))
      if (filtered.length !== stored.length) {
        proposalsByProject.value = { ...proposalsByProject.value, [id]: filtered }
        persist()
      }
    },
    { deep: false },
  )

  return {
    proposals,
    dismissedNames,
    addFound,
    removeProposals,
    dismissAll,
    clear,
  }
})
