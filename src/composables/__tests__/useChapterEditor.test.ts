import { createPinia, setActivePinia } from 'pinia'
import { computed, effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeChapters } from '@/stores/projectMigrate'
import type { StoryProject } from '@/types/project'
import { useChapterEditor } from '../useChapterEditor'

const activeProject = ref<StoryProject | null>(null)
const updateProjectMock = vi.fn(async (id: string, updates: Partial<StoryProject>) => {
  if (!activeProject.value || activeProject.value.id !== id) return null
  activeProject.value = {
    ...activeProject.value,
    ...updates,
    chapters: Array.isArray(updates.chapters)
      ? normalizeChapters(updates.chapters)
      : activeProject.value.chapters,
  }
  return activeProject.value
})

vi.mock('@/app', () => ({
  useStoryProject: () => ({
    get activeProject() {
      return activeProject.value
    },
    updateProject: updateProjectMock,
  }),
  useStudioActions: () => ({
    scanChapterConcepts: vi.fn(async () => []),
  }),
}))

vi.mock('@/stores/ui', () => ({
  useUiStore: () => ({
    autoConceptScan: false,
  }),
}))

vi.mock('@/i18n', () => ({
  translatePhrase: (value: string) => value,
}))

vi.mock('@/composables/useToast', () => ({
  useToast: () => ({
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  }),
}))

function makeProject(): StoryProject {
  const now = '2026-11-17T00:00:00.000Z'
  return {
    id: 'proj-1',
    name: 'Test Story',
    directoryPath: '',
    genre: 'Fantasy',
    targetReader: 'Adult',
    language: 'Chinese',
    theme: '',
    style: '',
    styleId: '',
    writingFormat: 'plaintext',
    chapterCount: 2,
    chapterConfig: { maxChapters: 10 },
    constraints: { required: [], forbidden: [] },
    customRequirements: '',
    outline: '',
    summary: '',
    status: 'draft',
    generationStage: 'idle',
    characters: [],
    elements: [],
    relationshipEvents: [],
    knowledgeBaseIds: [],
    chapters: [
      {
        id: 'ch-1',
        index: 0,
        title: 'Chapter 1',
        outline: {
          objective: '',
          conflict: '',
          keyEvents: [],
          characterActions: [],
          infoReveals: [],
          endingHook: '',
        },
        content: '开篇正文。',
        proofreadingIssues: [],
        proofreadingIssuesStale: false,
        contentVersions: [],
        polishedContent: '',
        status: 'draft',
        summary: '',
        characterStateUpdates: {},
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'ch-2',
        index: 1,
        title: 'Chapter 2',
        outline: {
          objective: '',
          conflict: '',
          keyEvents: [],
          characterActions: [],
          infoReveals: [],
          endingHook: '',
        },
        content: '第二章正文。',
        proofreadingIssues: [],
        proofreadingIssuesStale: false,
        contentVersions: [],
        polishedContent: '',
        status: 'draft',
        summary: '',
        characterStateUpdates: {},
        createdAt: now,
        updatedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  }
}

describe('useChapterEditor', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    updateProjectMock.mockClear()
    activeProject.value = makeProject()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps an intentionally cleared title input empty instead of snapping back to Chapter 1', async () => {
    const scope = effectScope()
    const chapterId = ref<string | null>('ch-1')
    const chapter = computed(() =>
      activeProject.value?.chapters.find(item => item.id === chapterId.value) ?? null,
    )
    const editor = scope.run(() => useChapterEditor(() => chapter.value))!

    expect(editor.title.value).toBe('Chapter 1')

    editor.title.value = ''
    await nextTick()
    vi.advanceTimersByTime(1500)
    await nextTick()

    expect(editor.title.value).toBe('')
    expect(updateProjectMock).not.toHaveBeenCalled()

    // Saving body edits while the title input is still cleared must not refill Chapter 1.
    editor.content.value = '改写后的正文。'
    await nextTick()
    vi.advanceTimersByTime(1500)
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(updateProjectMock).toHaveBeenCalledTimes(1)
    expect(editor.title.value).toBe('')
    expect(activeProject.value?.chapters[0]?.title).toBe('Chapter 1')

    // Once a new title is typed, autosave persists it cleanly.
    editor.title.value = '觉醒的黎明'
    await nextTick()
    vi.advanceTimersByTime(1500)
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(activeProject.value?.chapters[0]?.title).toBe('觉醒的黎明')
    expect(editor.title.value).toBe('觉醒的黎明')

    scope.stop()
  })

  it('flushes pending edits to the outgoing chapter rather than the newly selected one', async () => {
    const scope = effectScope()
    const chapterId = ref<string | null>('ch-1')
    const chapter = computed(() =>
      activeProject.value?.chapters.find(item => item.id === chapterId.value) ?? null,
    )
    const editor = scope.run(() => useChapterEditor(() => chapter.value))!

    editor.title.value = '新第一章标题'
    editor.content.value = '新第一章正文'
    await nextTick()

    chapterId.value = 'ch-2'
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(activeProject.value?.chapters[0]?.title).toBe('新第一章标题')
    expect(activeProject.value?.chapters[0]?.content).toBe('新第一章正文')
    expect(activeProject.value?.chapters[1]?.title).toBe('Chapter 2')
    expect(activeProject.value?.chapters[1]?.content).toBe('第二章正文。')
    expect(editor.title.value).toBe('Chapter 2')

    scope.stop()
  })
})
