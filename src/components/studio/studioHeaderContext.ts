import { computed, inject, provide, ref, shallowRef, type InjectionKey, type Ref } from 'vue'
import type { DropdownItem } from '@/components/ui/dropdown'
import type { StudioView } from '@/types/studio'

export interface StudioHeaderContext {
  activeView: Readonly<Ref<StudioView>>
  titleEl: Ref<HTMLElement | null>
  actionsEl: Ref<HTMLElement | null>
  menuItems: Ref<DropdownItem[]>
  menuWidth: Ref<number | undefined>
  registerMenu: (owner: symbol, items?: DropdownItem[], width?: number) => void
  clearMenu: (owner: symbol) => void
}

const STUDIO_HEADER_KEY: InjectionKey<StudioHeaderContext> = Symbol('studio-header')

/** Creates reactive shared workspace header state above the view columns. */
export function createStudioHeaderState(getActiveView: () => StudioView): StudioHeaderContext {
  const titleEl = ref<HTMLElement | null>(null)
  const actionsEl = ref<HTMLElement | null>(null)
  const menuItems = shallowRef<DropdownItem[]>([])
  const menuWidth = ref<number | undefined>(undefined)
  let activeOwner: symbol | null = null

  return {
    activeView: computed(getActiveView),
    titleEl,
    actionsEl,
    menuItems,
    menuWidth,
    registerMenu(owner, items, width) {
      activeOwner = owner
      menuItems.value = items ?? []
      menuWidth.value = width
    },
    clearMenu(owner) {
      if (activeOwner !== owner) return
      activeOwner = null
      menuItems.value = []
      menuWidth.value = undefined
    },
  }
}

/** Creates and provides shared workspace header targets above the view columns. */
export function provideStudioHeader(getActiveView: () => StudioView): StudioHeaderContext {
  const context = createStudioHeaderState(getActiveView)
  provide(STUDIO_HEADER_KEY, context)
  return context
}

/** Returns the shared top-level workspace header context when mounted inside StudioShell. */
export function injectStudioHeader(): StudioHeaderContext | null {
  return inject(STUDIO_HEADER_KEY, null)
}
