import { describe, expect, it } from 'vitest'
import { normalizeChapterConfig, normalizeChapterCount } from '@/stores/projectMigrate'

describe('open-ended chapter count', () => {
  it('keeps zero as a planned value', () => {
    expect(normalizeChapterCount(0)).toBe(0)
    expect(normalizeChapterCount('0')).toBe(0)
    expect(normalizeChapterCount(24)).toBe(24)
    expect(normalizeChapterConfig({ maxChapters: 0 }, 12).maxChapters).toBe(0)
  })

  it('falls back when the value is missing', () => {
    expect(normalizeChapterCount(null)).toBe(8)
    expect(normalizeChapterCount(undefined, 'short')).toBe(4)
    expect(normalizeChapterConfig(null, null)).toEqual({ maxChapters: 8 })
  })
})
