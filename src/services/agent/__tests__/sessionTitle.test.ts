import { describe, expect, it, vi } from 'vitest'
import {
  buildSessionTitlePrompt,
  cleanGeneratedSessionTitle,
  deriveFallbackSessionTitle,
  generateSessionTitle,
} from '../sessionTitle'

describe('sessionTitle', () => {
  describe('deriveFallbackSessionTitle', () => {
    it('keeps short Chinese and English prompts intact', () => {
      expect(deriveFallbackSessionTitle('帮我新建一个百合故事，先只确定大致的框架')).toBe('帮我新建一个百合故事，先只确定大致的框架')
      expect(deriveFallbackSessionTitle('Write a cozy slice of life')).toBe('Write a cozy slice of life')
    })

    it('uses the first non-empty line and collapses whitespace', () => {
      expect(deriveFallbackSessionTitle('\n  #  Plan   chapter   one \nmore details here')).toBe('Plan chapter one')
    })

    it('truncates long prompts cleanly with an ellipsis', () => {
      const longZh = '帮我检查目前整本小说的所有人物设定、时间线冲突以及接下来三章的大纲安排是否合理'
      const zhTitle = deriveFallbackSessionTitle(longZh)
      expect(zhTitle.endsWith('…')).toBe(true)
      expect(zhTitle.length).toBeLessThanOrEqual(24)

      const longEn = 'Please help me reorganize the entire third act outline and tighten the pacing for every chapter'
      const enTitle = deriveFallbackSessionTitle(longEn)
      expect(enTitle.endsWith('…')).toBe(true)
      expect(enTitle.length).toBeLessThanOrEqual(48)
    })
  })

  describe('cleanGeneratedSessionTitle', () => {
    it('strips reasoning blocks, prefixes, quotes, markdown, and trailing punctuation', () => {
      expect(cleanGeneratedSessionTitle('<think>thinking...</think>\n标题：「百合故事框架」。。')).toBe('百合故事框架')
      expect(cleanGeneratedSessionTitle('Title: "Chapter Three Revision."')).toBe('Chapter Three Revision')
      expect(cleanGeneratedSessionTitle('**《小说状态盘点》**！')).toBe('小说状态盘点')
      expect(cleanGeneratedSessionTitle('- 主题：主角动机梳理')).toBe('主角动机梳理')
    })

    it('rejects empty and generic placeholder outputs', () => {
      expect(cleanGeneratedSessionTitle('')).toBe('')
      expect(cleanGeneratedSessionTitle('   ')).toBe('')
      expect(cleanGeneratedSessionTitle('New chat')).toBe('')
      expect(cleanGeneratedSessionTitle('新对话')).toBe('')
    })

    it('caps overly verbose model output', () => {
      const verboseZh = '这是一段模型没有遵守长度要求而生成的非常非常非常长的中文会话标题'
      const cleaned = cleanGeneratedSessionTitle(verboseZh)
      expect(cleaned.endsWith('…')).toBe(true)
      expect(cleaned.length).toBeLessThanOrEqual(20)
    })
  })

  describe('buildSessionTitlePrompt', () => {
    it('includes project name, user prompt, and assistant reply excerpt', () => {
      const messages = buildSessionTitlePrompt({
        projectName: '她的温度',
        userPrompt: '帮我新建一个百合故事，先只确定大致的框架',
        assistantReply: '我们可以先确定双女主关系和三幕结构。',
      })
      expect(messages).toHaveLength(2)
      expect(messages[0].role).toBe('system')
      expect(messages[1].content).toContain('她的温度')
      expect(messages[1].content).toContain('帮我新建一个百合故事')
      expect(messages[1].content).toContain('双女主关系')
    })
  })

  describe('generateSessionTitle', () => {
    const modelRef = { providerId: 'p1', modelId: 'm1' }

    it('returns the cleaned title from the provider response', async () => {
      const chatFn = vi.fn(async () => '标题："百合故事框架"')
      const result = await generateSessionTitle({
        modelRef,
        userPrompt: '帮我新建一个百合故事，先只确定大致的框架',
        assistantReply: '先定核心设定与主线结构。',
      }, chatFn)
      expect(result).toBe('百合故事框架')
      expect(chatFn).toHaveBeenCalledTimes(1)
    })

    it('returns empty string when prompt is empty or provider fails', async () => {
      const chatFn = vi.fn(async () => {
        throw new Error('network error')
      })
      expect(await generateSessionTitle({ modelRef, userPrompt: '   ' }, chatFn)).toBe('')
      expect(chatFn).not.toHaveBeenCalled()
      expect(await generateSessionTitle({ modelRef, userPrompt: 'hi' }, chatFn)).toBe('')
    })
  })
})
