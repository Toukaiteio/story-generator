import { describe, expect, it } from 'vitest'
import {
  deleteProjectFromRoot,
  readVibeChatFromRoot,
  saveProjectToRoot,
  scanProjectsFromRoot,
  writeVibeChatToRoot,
} from '../fileAccess'
import type { StoryProject } from '@/types/project'

class MockWritable {
  constructor(private readonly onClose: (text: string) => void) {}
  private chunks: string[] = []

  async write(data: string | Blob) {
    if (typeof data === 'string') {
      this.chunks.push(data)
    } else {
      this.chunks.push(await data.text())
    }
  }

  async close() {
    this.onClose(this.chunks.join(''))
  }
}

class MockFileHandle {
  kind: FileSystemHandleKind = 'file'
  constructor(
    public name: string,
    private content = '',
  ) {}

  async getFile() {
    return { text: async () => this.content } as File
  }

  async createWritable() {
    return new MockWritable(next => {
      this.content = next
    })
  }
}

class MockDirectoryHandle {
  kind: FileSystemHandleKind = 'directory'
  private children = new Map<string, MockDirectoryHandle | MockFileHandle>()

  constructor(public name: string) {}

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<any> {
    const existing = this.children.get(name)
    if (existing) {
      if (existing.kind !== 'directory') throw new Error(`Not a directory: ${name}`)
      return existing
    }
    if (!options?.create) throw new Error(`Not found: ${name}`)
    const created = new MockDirectoryHandle(name)
    this.children.set(name, created)
    return created
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<any> {
    const existing = this.children.get(name)
    if (existing) {
      if (existing.kind !== 'file') throw new Error(`Not a file: ${name}`)
      return existing
    }
    if (!options?.create) throw new Error(`Not found: ${name}`)
    const created = new MockFileHandle(name)
    this.children.set(name, created)
    return created
  }

  async removeEntry(name: string) {
    if (!this.children.has(name)) throw new Error(`Not found: ${name}`)
    this.children.delete(name)
  }

  async *entries(): AsyncIterableIterator<[string, any]> {
    for (const entry of this.children.entries()) {
      yield entry
    }
  }
}

function makeSampleProject(): StoryProject {
  const now = '2026-12-03T00:00:00.000Z'
  return {
    id: 'proj-1',
    name: 'Test Novel',
    theme: 'Mystery',
    genre: 'Mystery',
    targetReader: 'Adult',
    language: 'English',
    style: 'Crisp',
    styleId: 'style-1',
    writingFormat: 'markdown',
    chapterCount: 2,
    chapterConfig: { maxChapters: 2 },
    constraints: { required: [], forbidden: [] },
    customRequirements: '',
    chapters: [
      {
        id: 'chap-1',
        index: 0,
        title: 'Opening',
        summary: 'First scene',
        outline: {
          objective: 'Intro',
          conflict: 'Mystery begins',
          keyEvents: ['Clue'],
          characterActions: [],
          infoReveals: [],
          endingHook: 'Shadow appears',
        },
        content: 'It was raining.',
        polishedContent: '',
        contentVersions: [],
        proofreadingIssues: [],
        characterStateUpdates: {},
        status: 'draft',
        createdAt: now,
        updatedAt: now,
      },
    ],
    characters: [
      {
        id: 'char-1',
        name: 'Lin',
        role: 'protagonist',
        personality: ['Sharp'],
        appearance: 'Tall',
        backstory: 'Detective',
        motivation: 'Truth',
        goals: 'Solve case',
        conflicts: 'Trust',
        relations: [],
        currentState: 'Alert',
        createdAt: now,
        updatedAt: now,
      },
    ],
    relationshipEvents: [],
    knowledgeBaseIds: [],
    status: 'draft',
    generationStage: 'idle',
    outline: 'Full outline',
    summary: 'Summary',
    directoryPath: '',
    createdAt: now,
    updatedAt: now,
  }
}

describe('File System Access split project persistence', () => {
  it('writes and restores split project folders and vibe chats', async () => {
    const root = new MockDirectoryHandle('workspace') as unknown as FileSystemDirectoryHandle
    const project = makeSampleProject()

    expect(await saveProjectToRoot(root, project)).toBe(true)

    const loaded = await scanProjectsFromRoot(root)
    expect(loaded).toHaveLength(1)
    expect(loaded[0].name).toBe('Test Novel')
    expect(loaded[0].chapters).toHaveLength(1)
    expect(loaded[0].chapters[0].content).toBe('It was raining.')
    expect(loaded[0].characters).toHaveLength(1)
    expect(loaded[0].characters[0].name).toBe('Lin')

    expect(await writeVibeChatToRoot(root, 'proj-1', 'session-1', { version: 1, messages: [{ id: '1', role: 'user', content: 'hi' }] })).toBe(true)
    const chat = await readVibeChatFromRoot<{ messages: Array<{ content: string }> }>(root, 'proj-1', 'session-1')
    expect(chat?.messages[0].content).toBe('hi')

    expect(await deleteProjectFromRoot(root, 'proj-1')).toBe(true)
    expect(await scanProjectsFromRoot(root)).toHaveLength(0)
  })
})
