import type { StoryProject } from '@/types/project'
import type { Chapter } from '@/types/chapter'
import type { Character, CharacterRelation } from '@/types/character'
import type { StoryElement } from '@/types/element'
import { applyChapterEdits, type StudioProposal } from '@/services/agent/studioAgentTools'
import { appendElementState, normalizeElementAliases } from '@/services/elements'
import { generateId } from '@/lib/id'
import { useStoryProject, useWritingStyleLibrary } from './data'
import { buildWritingStyleSnapshot } from './writingStyles'

/**
 * Applies an accepted proposal to the project store. Throws when the target
 * does not exist or the store rolls the change back, so callers never report
 * a failed write as accepted.
 */
export async function applyStudioProposal(project: StoryProject, proposal: StudioProposal): Promise<void> {
  const store = useStoryProject()
  const now = new Date().toISOString()

  const commit = async (what: string, updates: Partial<StoryProject>) => {
    const saved = await store.updateProject(project.id, updates)
    if (!saved) {
      throw new Error(`Saving the ${what} failed: the project file could not be written, so the change was rolled back.`)
    }
    return saved
  }

  const chapterAt = (chapterIndex: number) => {
    const chapter = project.chapters.find(item => item.index === chapterIndex - 1)
    if (!chapter) {
      throw new Error(`Chapter ${chapterIndex} does not exist; the story has ${project.chapters.length} chapters.`)
    }
    return chapter
  }

  const findCharacter = (id: string | undefined, name: string) => {
    const match = (id ? project.characters.find(item => item.id === id) : undefined)
      ?? project.characters.find(item => item.name === name)
    if (!match) {
      throw new Error(`Character "${name}" does not exist. Call read_characters first.`)
    }
    return match
  }

  const findElement = (id: string | undefined, name: string) => {
    const elements = project.elements ?? []
    const match = (id ? elements.find(item => item.id === id) : undefined)
      ?? elements.find(item => item.name === name)
    if (!match) {
      throw new Error(`Story element "${name}" does not exist. Call read_elements first.`)
    }
    return match
  }

  switch (proposal.kind) {
    case 'replace_outline':
      await commit('story outline', {
        outline: proposal.outline,
        ...(proposal.summary ? { summary: proposal.summary } : {}),
      })
      return

    case 'set_bible': {
      const patch: Record<string, any> = {}
      for (const field of ['name', 'theme', 'genre', 'targetReader', 'summary', 'style', 'customRequirements'] as const) {
        const value = (proposal as Record<string, any>)[field]
        if (typeof value === 'string' && (value || field === 'style' || field === 'customRequirements')) {
          patch[field] = value
        }
      }
      if (proposal.writingFormat) patch.writingFormat = proposal.writingFormat
      if (proposal.requiredConstraints !== undefined || proposal.forbiddenConstraints !== undefined) {
        patch.constraints = {
          required: proposal.requiredConstraints ?? project.constraints.required,
          forbidden: proposal.forbiddenConstraints ?? project.constraints.forbidden,
        }
      }
      if (!Object.keys(patch).length) throw new Error('The story bible proposal contained no fields to change.')
      await commit('story bible', patch)
      return
    }

    case 'create_chapter': {
      const nextIndex = project.chapters.length
      const chapter: Chapter = {
        id: generateId(),
        index: nextIndex,
        title: proposal.title,
        outline: {
          objective: proposal.objective,
          conflict: '',
          keyEvents: [],
          characterActions: [],
          infoReveals: [],
          endingHook: '',
        },
        content: '',
        proofreadingIssues: [],
        contentVersions: [],
        polishedContent: '',
        status: 'draft',
        summary: '',
        characterStateUpdates: {},
        createdAt: now,
        updatedAt: now,
      }
      await commit(`new chapter "${proposal.title}"`, {
        chapters: [...project.chapters, chapter],
        chapterCount: Math.max(project.chapterCount, nextIndex + 1),
      })
      return
    }

    case 'delete_chapter': {
      const target = chapterAt(proposal.chapterIndex)
      const remaining = project.chapters
        .filter(item => item.id !== target.id)
        .sort((a, b) => a.index - b.index)
        .map((item, idx) => ({ ...item, index: idx, updatedAt: now }))
      await commit(`delete chapter ${proposal.chapterIndex}`, {
        chapters: remaining,
      })
      return
    }

    case 'update_chapter_plan': {
      chapterAt(proposal.chapterIndex)
      const chapters = project.chapters.map(chapter => {
        if (chapter.index !== proposal.chapterIndex - 1) return chapter
        const outline = { ...chapter.outline }
        if (proposal.objective) outline.objective = proposal.objective
        if (proposal.conflict) outline.conflict = proposal.conflict
        if (proposal.keyEvents) outline.keyEvents = proposal.keyEvents
        if (proposal.endingHook) outline.endingHook = proposal.endingHook
        return {
          ...chapter,
          title: proposal.title ?? chapter.title,
          outline,
          updatedAt: now,
        }
      })
      await commit(`plan for chapter ${proposal.chapterIndex}`, { chapters })
      return
    }

    case 'set_chapter_content': {
      chapterAt(proposal.chapterIndex)
      if (!proposal.content.trim()) {
        throw new Error(`Chapter ${proposal.chapterIndex} draft is empty; nothing was saved.`)
      }
      const chapters = project.chapters.map(chapter =>
        chapter.index === proposal.chapterIndex - 1
          ? { ...chapter, content: proposal.content, ...(proposal.source?.trim() ? { source: proposal.source } : {}), status: 'draft' as const, updatedAt: now }
          : chapter,
      )
      const saved = await commit(`content for chapter ${proposal.chapterIndex}`, { chapters })
      const savedChapter = saved.chapters.find(chapter => chapter.index === proposal.chapterIndex - 1)
      if (!savedChapter || savedChapter.content !== proposal.content) {
        throw new Error(`Chapter ${proposal.chapterIndex} was saved but the stored prose does not match the generated draft.`)
      }
      return
    }

    case 'set_chapter_source': {
      chapterAt(proposal.chapterIndex)
      const chapters = project.chapters.map(chapter =>
        chapter.index === proposal.chapterIndex - 1
          ? { ...chapter, source: proposal.source, updatedAt: now }
          : chapter,
      )
      await commit(`source for chapter ${proposal.chapterIndex}`, { chapters })
      return
    }

    case 'edit_chapter_content': {
      const target = chapterAt(proposal.chapterIndex)
      let nextContent = proposal.content
      if (proposal.edits.length) {
        const applied = applyChapterEdits(target.content, proposal.edits, proposal.chapterIndex)
        if (!applied.ok) throw new Error(applied.message)
        nextContent = applied.content
      }
      const chapters = project.chapters.map(chapter =>
        chapter.index === proposal.chapterIndex - 1
          ? { ...chapter, content: nextContent, status: 'draft' as const, updatedAt: now }
          : chapter,
      )
      const saved = await commit(`edits for chapter ${proposal.chapterIndex}`, { chapters })
      const savedChapter = saved.chapters.find(chapter => chapter.index === proposal.chapterIndex - 1)
      if (!savedChapter || savedChapter.content !== nextContent) {
        throw new Error(`Chapter ${proposal.chapterIndex} was saved but the stored prose does not match the edited draft.`)
      }
      return
    }

    case 'create_element': {
      const element: StoryElement = {
        id: generateId(),
        kind: proposal.elementKind,
        name: proposal.name,
        aliases: proposal.aliases,
        states: [{
          id: generateId(),
          chapterIndex: -1,
          summary: proposal.summary,
          status: proposal.status,
          createdAt: now,
        }],
        createdAt: now,
        updatedAt: now,
      }
      await commit(`story element "${proposal.name}"`, { elements: [...(project.elements ?? []), element] })
      return
    }

    case 'update_element': {
      const target = findElement(proposal.elementId, proposal.name)
      const elements = (project.elements ?? []).map(element => {
        if (element.id !== target.id) return element
        const nextName = proposal.newName ?? element.name
        const rawAliases = proposal.aliases ?? element.aliases ?? []
        let updated: StoryElement = {
          ...element,
          name: nextName,
          kind: proposal.elementKind ?? element.kind,
          aliases: normalizeElementAliases(rawAliases, nextName),
          updatedAt: now,
        }
        if (proposal.state) {
          updated = appendElementState(updated, proposal.state)
        }
        return updated
      })
      await commit(`story element "${proposal.newName ?? target.name}"`, { elements })
      return
    }

    case 'delete_element': {
      const target = findElement(proposal.elementId, proposal.name)
      const elements = (project.elements ?? []).filter(element => element.id !== target.id)
      await commit(`deletion of story element "${target.name}"`, { elements })
      return
    }

    case 'create_character': {
      const character: Character = {
        id: generateId(),
        name: proposal.name,
        role: proposal.role,
        personality: proposal.personality,
        appearance: proposal.appearance,
        backstory: proposal.backstory,
        motivation: proposal.motivation,
        goals: proposal.goals,
        conflicts: proposal.conflicts,
        currentState: '',
        relations: [],
        createdAt: now,
        updatedAt: now,
      }
      await commit(`character "${proposal.name}"`, { characters: [...project.characters, character] })
      return
    }

    case 'update_character': {
      const target = findCharacter(proposal.characterId, proposal.name)
      let resolvedRelations: CharacterRelation[] | undefined
      if (proposal.relations !== undefined) {
        resolvedRelations = proposal.relations.map(rel => {
          const dest = project.characters.find(item =>
            item.name === rel.targetName
            || (item.id === target.id && proposal.newName === rel.targetName),
          )
          if (!dest) {
            throw new Error(`Relation target character "${rel.targetName}" does not exist.`)
          }
          return { targetId: dest.id, relation: rel.relation, description: rel.description }
        })
      }
      const characters = project.characters.map(character => {
        if (character.id !== target.id) return character
        return {
          ...character,
          name: proposal.newName ?? character.name,
          role: proposal.role ?? character.role,
          personality: proposal.personality ?? character.personality,
          appearance: proposal.appearance ?? character.appearance,
          backstory: proposal.backstory ?? character.backstory,
          motivation: proposal.motivation ?? character.motivation,
          goals: proposal.goals ?? character.goals,
          conflicts: proposal.conflicts ?? character.conflicts,
          currentState: proposal.currentState ?? character.currentState,
          relations: resolvedRelations ?? character.relations,
          updatedAt: now,
        }
      })
      await commit(`character "${proposal.newName ?? target.name}"`, { characters })
      return
    }

    case 'delete_character': {
      const target = findCharacter(proposal.characterId, proposal.name)
      const characters = project.characters
        .filter(character => character.id !== target.id)
        .map(character => ({
          ...character,
          relations: character.relations.filter(rel => rel.targetId !== target.id),
        }))
      await commit(`deletion of character "${target.name}"`, { characters })
      return
    }

    case 'save_writing_style': {
      const library = useWritingStyleLibrary()
      if (proposal.styleId === 'default') {
        if (proposal.applyToProject) {
          await commit('writing style', {
            styleId: 'default',
            style: '',
            writingStyleSnapshot: null,
          })
        }
        return
      }

      let target = proposal.styleId ? library.getStyleById(proposal.styleId) : undefined
      if (target) {
        if (!target.isBuiltIn) {
          library.updateStyle(target.id, {
            name: proposal.name,
            ...(proposal.description !== undefined ? { description: proposal.description } : {}),
            ...(proposal.tags !== undefined ? { tags: proposal.tags } : {}),
            content: proposal.content,
            ...(proposal.skill ? { skill: proposal.skill } : {}),
            // A changed reference invalidates the decompiled pairs; they are rebuilt on the next compile.
            ...(proposal.reference !== undefined ? { reference: proposal.reference || undefined, samples: undefined } : {}),
          })
          target = library.getStyleById(target.id) ?? target
        }
      } else {
        target = library.createStyle({
          name: proposal.name,
          description: proposal.description ?? '',
          content: proposal.content,
          source: 'ai-generated',
          tags: proposal.tags ?? [],
          ...(proposal.skill ? { skill: proposal.skill } : {}),
          ...(proposal.reference ? { reference: proposal.reference } : {}),
        })
      }

      if (proposal.applyToProject) {
        await commit(`writing style "${target.name}"`, {
          styleId: target.id,
          style: target.content,
          writingStyleSnapshot: buildWritingStyleSnapshot(target, target.content),
        })
      }
      return
    }
  }
}
