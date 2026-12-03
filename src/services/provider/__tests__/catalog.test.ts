import { describe, expect, it } from 'vitest'
import { inferModelConfig, normalizeFetchedModels, normalizeInputTypes } from '../catalog'
import { mergeRefreshedModels } from '@/stores/providerHelpers'

describe('normalizeFetchedModels', () => {
  it('reads context, max output, and input modalities from upstream metadata', () => {
    const models = normalizeFetchedModels('openai', {
      data: [{
        id: 'router-model',
        context_length: 1048576,
        max_output_tokens: 393216,
        input_modalities: ['text', 'image'],
      }],
    })
    expect(models[0].contextTokens).toBe(1048576)
    expect(models[0].contextTokensSource).toBe('api')
    expect(models[0].maxTokens).toBe(393216)
    expect(models[0].maxTokensSource).toBe('api')
    expect(models[0].inputTypes).toEqual(['text', 'image'])
    expect(models[0].inputTypesSource).toBe('api')
  })

  it('falls back when the upstream omits a field', () => {
    const models = normalizeFetchedModels('openai', {
      data: [{ id: 'router-model', context_length: 256000 }],
    })
    expect(models[0].contextTokens).toBe(256000)
    expect(models[0].maxTokensSource).toBe('fallback')
    expect(models[0].inputTypes).toEqual(['text'])
    expect(models[0].inputTypesSource).toBe('fallback')
  })
})

describe('normalizeInputTypes', () => {
  it('keeps known modalities and drops unknown ones', () => {
    expect(normalizeInputTypes(['text', 'image', 'hologram'])).toEqual(['text', 'image'])
    expect(normalizeInputTypes('image, audio')).toEqual(['image', 'audio'])
    expect(normalizeInputTypes(null)).toEqual(['text'])
  })
})

describe('mergeRefreshedModels', () => {
  it('preserves manual limits and takes upstream values otherwise', () => {
    const remote = normalizeFetchedModels('openai', {
      data: [{ id: 'm', context_length: 128000, max_output_tokens: 64000, input_modalities: ['text'] }],
    })
    const manual = inferModelConfig('openai', 'm', 'm')
    manual.contextTokens = 999
    manual.contextTokensSource = 'manual'
    manual.maxTokens = 111
    manual.maxTokensSource = 'manual'
    manual.inputTypes = ['text', 'image']
    manual.inputTypesSource = 'manual'

    const merged = mergeRefreshedModels([manual], remote, [])
    expect(merged[0].contextTokens).toBe(999)
    expect(merged[0].maxTokens).toBe(111)
    expect(merged[0].inputTypes).toEqual(['text', 'image'])

    const auto = mergeRefreshedModels([inferModelConfig('openai', 'm', 'm')], remote, [])
    expect(auto[0].contextTokens).toBe(128000)
    expect(auto[0].maxTokens).toBe(64000)
    expect(auto[0].inputTypes).toEqual(['text'])
  })
})
