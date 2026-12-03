import { ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { createStudioHeaderState } from '../studioHeaderContext'
import type { StudioView } from '@/types/studio'

describe('studioHeaderContext', () => {
  it('tracks activeView reactively and guards menu cleanup by owner', () => {
    const view = ref<StudioView>('canvas')
    const state = createStudioHeaderState(() => view.value)

    const canvasOwner = Symbol('canvas')
    const storyOwner = Symbol('story')

    state.registerMenu(canvasOwner, [{ label: 'Reset canvas', action: () => {} }], 220)
    expect(state.menuItems.value).toHaveLength(1)
    expect(state.menuWidth.value).toBe(220)

    view.value = 'story'
    expect(state.activeView.value).toBe('story')

    state.registerMenu(storyOwner, [{ label: 'Expand outline', action: () => {} }], 180)
    // Late unmount of canvas must not wipe story's active menu
    state.clearMenu(canvasOwner)
    expect(state.menuItems.value[0]?.label).toBe('Expand outline')
    expect(state.menuWidth.value).toBe(180)

    state.clearMenu(storyOwner)
    expect(state.menuItems.value).toHaveLength(0)
    expect(state.menuWidth.value).toBeUndefined()
  })
})
