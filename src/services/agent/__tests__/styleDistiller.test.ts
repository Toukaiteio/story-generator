import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  structured: vi.fn(),
  loop: vi.fn(),
}))

vi.mock('../loop', () => ({
  runStructuredLoop: mocks.structured,
  runAgentLoop: mocks.loop,
}))

import { distillStyleFromReference } from '../styleDistiller'

const MODEL = { providerId: 'p1', modelId: 'm1' }

describe('distillStyleFromReference', () => {
  beforeEach(() => {
    mocks.structured.mockReset()
    mocks.loop.mockReset()
  })

  it('stops on round 1 when the judge passes the blind recreation', async () => {
    mocks.structured
      .mockResolvedValueOnce({
        signature: 'Short crisp sentences with dry inner monologue.',
        whenToUse: 'Light novel comedy',
        rules: ['Keep paragraphs brief'],
        antiPatterns: ['Avoid ornate metaphors'],
        guide: 'Use tight pacing and crisp banter.',
      })
      .mockResolvedValueOnce({
        passed: true,
        score: 88,
        reason: 'Voice rhythm matches closely.',
        revisions: [],
      })
    mocks.loop.mockResolvedValueOnce({
      content: 'Rain tapped the awning. Neither of us moved first.',
      messages: [],
      compression: {},
    })

    const result = await distillStyleFromReference('Reference sample.', { modelRef: MODEL })

    expect(result.passed).toBe(true)
    expect(result.rounds).toBe(1)
    expect(result.guide).toBe('Use tight pacing and crisp banter.')
    expect(mocks.loop).toHaveBeenCalledTimes(1)
    expect(mocks.structured).toHaveBeenCalledTimes(2)
  })

  it('retries with judge feedback and caps at 3 rounds', async () => {
    mocks.structured
      // Round 1 analyze + judge (fail)
      .mockResolvedValueOnce({ signature: 'v1', whenToUse: '', rules: ['r1'], antiPatterns: [], guide: 'guide v1' })
      .mockResolvedValueOnce({ passed: false, score: 50, reason: 'Too formal', revisions: ['Shorten sentences'] })
      // Round 2 analyze + judge (better score, still fail)
      .mockResolvedValueOnce({ signature: 'v2', whenToUse: '', rules: ['r2'], antiPatterns: [], guide: 'guide v2' })
      .mockResolvedValueOnce({ passed: false, score: 72, reason: 'Closer', revisions: ['More inner monologue'] })
      // Round 3 analyze + judge (still fail)
      .mockResolvedValueOnce({ signature: 'v3', whenToUse: '', rules: ['r3'], antiPatterns: [], guide: 'guide v3' })
      .mockResolvedValueOnce({ passed: false, score: 65, reason: 'Drifted', revisions: [] })

    mocks.loop.mockResolvedValue({
      content: 'Blind sample prose.',
      messages: [],
      compression: {},
    })

    const result = await distillStyleFromReference('Reference sample.', { modelRef: MODEL })

    expect(result.passed).toBe(false)
    expect(result.rounds).toBe(2)
    expect(result.guide).toBe('guide v2')
    expect(mocks.loop).toHaveBeenCalledTimes(3)
    expect(mocks.structured).toHaveBeenCalledTimes(6)
    expect(String(mocks.structured.mock.calls[2][0].prompt)).toContain('Too formal')
  })
})
