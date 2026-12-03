import { describe, expect, it } from 'vitest'
import { readElementToolDraft } from '../elementTool'

describe('readElementToolDraft', () => {
  it('reads a valid draft and normalizes the kind', () => {
    expect(readElementToolDraft({ name: ' 镇魂碑 ', kind: 'object', summary: ' 古碑。 ', aliases: ['石碑'] }))
      .toEqual({ name: '镇魂碑', kind: 'object', summary: '古碑。', aliases: ['石碑'] })
    expect(readElementToolDraft({ name: 'X', kind: 'faction', summary: 's' }))
      .toMatchObject({ kind: 'object' })
  })

  it('rejects missing name or summary and non-string aliases', () => {
    expect(readElementToolDraft({ kind: 'object', summary: 's' })).toEqual({ error: 'name is required' })
    expect(readElementToolDraft({ name: 'X', kind: 'object' })).toEqual({ error: 'summary is required' })
    expect(readElementToolDraft({ name: 'X', kind: 'object', summary: 's', aliases: [1, 'ok'] }))
      .toEqual({ name: 'X', kind: 'object', summary: 's', aliases: ['ok'] })
  })
})
