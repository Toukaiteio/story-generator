import { describe, expect, it } from 'vitest'
import type { StoryProject } from '@/types/project'
import type { WritingStyle } from '@/types/writingStyle'
import {
  getStudioTools,
  isStudioWriteTool,
  readProposalDraft,
  readStudioResource,
  readWritingStyleProposalDraft,
} from '../studioAgentTools'

const SOURCE = `# 场景 1: 厨房 | 清晨 | 林霜
目标: 拿走信
## 节拍 1: 经过房门
- 动作: 林霜踮脚经过房门。
- 对白: 母亲: 「粥在锅里。」（试探）
## 节拍 2: 拿信
- 留白: 不写明信在哪里。`

function project(source?: string): StoryProject {
  return {
    id: 'p1', name: 'Test', directoryPath: '', theme: '', genre: '', targetReader: '',
    language: 'zh', style: '', styleId: '', writingFormat: 'plaintext', chapterCount: 2,
    chapterConfig: { maxChapters: 2 }, constraints: { required: [], forbidden: [] },
    customRequirements: '', characters: [], elements: [], relationshipEvents: [],
    knowledgeBaseIds: [], status: 'draft', generationStage: 'idle', outline: '', summary: '',
    createdAt: '', updatedAt: '',
    chapters: [0, 1].map(index => ({
      id: `c${index + 1}`, index, title: `Chapter ${index + 1}`, content: '',
      ...(source ? { source } : {}),
      outline: { objective: '', conflict: '', keyEvents: [], characterActions: [], infoReveals: [], endingHook: '' },
      proofreadingIssues: [], contentVersions: [], polishedContent: '', status: 'outline',
      summary: '', characterStateUpdates: {}, createdAt: '', updatedAt: '',
    })),
  }
}

describe('chapter source tools', () => {
  it('registers the read and propose tools', () => {
    const names = getStudioTools().map(tool => tool.name)

    expect(names).toContain('read_chapter_source')
    expect(names).toContain('propose_chapter_source')
    expect(isStudioWriteTool('propose_chapter_source')).toBe(true)
    expect(isStudioWriteTool('read_chapter_source')).toBe(false)
  })

  it('turns valid source into a proposal in canonical form', () => {
    const draft = readProposalDraft('propose_chapter_source', { chapterIndex: 1, source: `## 节拍 2: 拿信
- 留白: 不写明信在哪里。
## 节拍 1: 经过房门
- 动作: 林霜踮脚经过房门。
- 对白: 母亲: 「粥在锅里。」（试探）` })

    expect(draft).toEqual({
      kind: 'set_chapter_source',
      chapterIndex: 1,
      source: `# 场景 1\n## 节拍 1: 拿信
- 留白: 不写明信在哪里。
## 节拍 2: 经过房门
- 动作: 林霜踮脚经过房门。
- 对白: 母亲: 「粥在锅里。」（试探）`,
    })
  })

  it('refuses text that is not chapter source and a bad chapter number', () => {
    expect(readProposalDraft('propose_chapter_source', { chapterIndex: 1, source: '一段没有节拍的文字。' }))
      .toEqual({ error: expect.stringContaining('not chapter source') })
    expect(readProposalDraft('propose_chapter_source', { chapterIndex: 0, source: SOURCE }))
      .toEqual({ error: 'chapterIndex must be a positive integer' })
  })

  it('reads a chapter source and says when there is none', () => {
    expect(readStudioResource('read_chapter_source', { chapterIndex: 1 }, project(SOURCE)))
      .toEqual({ ok: true, content: SOURCE })
    expect(readStudioResource('read_chapter_source', { chapterIndex: 1 }, project()))
      .toEqual({ ok: true, content: '(this chapter has no source yet)' })
    expect(readStudioResource('read_chapter_source', { chapterIndex: 9 }, project()).ok).toBe(false)
  })
})

describe('writing style proposals carry reference prose', () => {
  const existing: WritingStyle = {
    id: 'style-1', name: 'Voice', description: '', content: '# Guide', source: 'ai-generated', tags: [],
    isBuiltIn: false, reference: '旧参考正文。', createdAt: '', updatedAt: '',
  }

  it('creates a style from reference prose alone', () => {
    expect(readWritingStyleProposalDraft({ name: 'Voice', reference: '  参考正文。  ' })).toEqual({
      kind: 'save_writing_style',
      name: 'Voice',
      content: '',
      reference: '参考正文。',
      applyToProject: true,
    })
  })

  it('keeps the stored reference when the argument is absent and clears it when empty', () => {
    expect(readWritingStyleProposalDraft({ styleId: 'style-1' }, [existing])).toMatchObject({ reference: '旧参考正文。' })
    expect(readWritingStyleProposalDraft({ styleId: 'style-1', reference: '' }, [existing])).toMatchObject({ reference: '' })
    expect(readWritingStyleProposalDraft({ styleId: 'style-1', reference: '新参考正文。' }, [existing])).toMatchObject({ reference: '新参考正文。' })
  })

  it('still requires something to save', () => {
    expect(readWritingStyleProposalDraft({ name: 'Empty' })).toEqual({
      error: 'content, structured skill rules, or reference prose is required for a new writing style',
    })
  })

  it('reports the reference and its samples when reading a style', () => {
    const result = readStudioResource('read_writing_styles', { styleId: 'style-1' }, project(), [{
      ...existing,
      reference: '参考正文。',
      samples: [{ text: '参考正文。', source: SOURCE }],
    }])

    expect(result.ok).toBe(true)
    expect(result.ok && result.content).toContain('Reference prose: 4 words, 1 decompiled')
  })
})
