import { describe, expect, it } from 'vitest'
import { pickModelRefForRole } from '../providerHelpers'

function provider(models: Array<{ id: string; tier: 'expert' | 'standard' }>) {
  return [{
    id: 'provider-1',
    type: 'openai',
    name: 'Provider',
    baseUrl: '',
    isActive: true,
    models: models.map(model => ({ ...model, name: model.id })),
  }] as any
}

describe('pickModelRefForRole', () => {
  it('resolves a model for the studio agent role', () => {
    const ref = pickModelRefForRole(provider([{ id: 'standard-model', tier: 'standard' }]), 'studioAgent')
    expect(ref).toEqual({ providerId: 'provider-1', modelId: 'standard-model' })
  })

  it('prefers the role tier when several models exist', () => {
    const ref = pickModelRefForRole(
      provider([{ id: 'standard-model', tier: 'standard' }, { id: 'expert-model', tier: 'expert' }]),
      'studioAgent',
    )
    expect(ref).toEqual({ providerId: 'provider-1', modelId: 'expert-model' })
  })

  it('returns null when no provider is active', () => {
    const providers = provider([{ id: 'm', tier: 'expert' }]).map((item: any) => ({ ...item, isActive: false }))
    expect(pickModelRefForRole(providers, 'studioAgent')).toBeNull()
  })
})
