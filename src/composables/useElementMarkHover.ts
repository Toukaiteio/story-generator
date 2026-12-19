import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import { closestMark } from '@/components/studio/editorDom'
import type { StoryElement } from '@/types/element'

export interface ActiveElementMark {
  element: StoryElement
  anchorRect: DOMRect
  containerRect: DOMRect | null
  aliasedText: string
}

const POPOVER_SELECTOR = '.element-mark-popover'

/** Opens an element mark popover on click and dismisses on outside click, Escape, or scroll. */
export function useElementMarkHover(elements: Ref<StoryElement[] | undefined>) {
  const active = ref<ActiveElementMark | null>(null) as Ref<ActiveElementMark | null>

  function close() {
    active.value = null
  }

  function showMark(mark: HTMLElement) {
    if (!mark.isConnected) return
    const element = (elements.value ?? []).find(item => item.id === mark.dataset.elementId)
    if (!element) return
    const rect = mark.getBoundingClientRect()
    const current = active.value
    if (current
      && current.element.id === element.id
      && Math.abs(current.anchorRect.top - rect.top) < 2
      && Math.abs(current.anchorRect.left - rect.left) < 2) {
      close()
      return
    }
    active.value = {
      element,
      anchorRect: rect,
      containerRect: mark.closest('[data-mark-container]')?.getBoundingClientRect() ?? null,
      aliasedText: mark.dataset.alias === 'true' ? mark.textContent ?? '' : '',
    }
  }

  function handleClick(event: MouseEvent) {
    const mark = closestMark(event.target as Node)
    if (!mark) return
    showMark(mark)
  }

  function handlePointerDown(event: MouseEvent) {
    if (!active.value) return
    const target = event.target as Node | null
    if (target && ((target as Element).closest?.(POPOVER_SELECTOR) || closestMark(target))) return
    close()
  }

  function handleScroll() {
    if (active.value) close()
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && active.value) close()
  }

  onMounted(() => {
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeydown)
    window.addEventListener('scroll', handleScroll, true)
  })

  onBeforeUnmount(() => {
    close()
    document.removeEventListener('mousedown', handlePointerDown)
    document.removeEventListener('keydown', handleKeydown)
    window.removeEventListener('scroll', handleScroll, true)
  })

  return {
    active,
    close,
    cancelOpen: () => {},
    scheduleClose: () => {},
    popoverEnter: () => {},
    popoverLeave: () => {},
    handleClick,
  }
}
