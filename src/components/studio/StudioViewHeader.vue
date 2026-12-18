<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import StudioHeaderRow from './StudioHeaderRow.vue'
import { injectStudioHeader } from './studioHeaderContext'
import type { DropdownItem } from '@/components/ui/dropdown'
import type { StudioView } from '@/types/studio'

export type { StudioView } from '@/types/studio'

const props = defineProps<{
  view: StudioView
  title?: string
  meta?: string
  busy?: boolean
  menuItems?: DropdownItem[]
  menuWidth?: number
}>()

const emit = defineEmits<{ 'update:view': [value: StudioView] }>()

const headerCtx = injectStudioHeader()
const owner = Symbol(props.view)
const isActive = computed(() => (headerCtx ? headerCtx.activeView.value === props.view : true))

watch(
  [isActive, () => props.menuItems, () => props.menuWidth],
  ([active, items, width]) => {
    if (!headerCtx) return
    if (active) headerCtx.registerMenu(owner, items, width)
    else headerCtx.clearMenu(owner)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  headerCtx?.clearMenu(owner)
})
</script>

<template>
  <template v-if="headerCtx">
    <Teleport v-if="isActive && headerCtx.titleEl.value" :to="headerCtx.titleEl.value">
      <slot name="title">
        <h1 v-if="title" class="truncate text-title font-semibold text-text-primary">{{ title }}</h1>
      </slot>
      <span v-if="meta" class="hidden shrink-0 text-meta text-text-muted sm:inline">{{ meta }}</span>
    </Teleport>

    <Teleport v-if="isActive && headerCtx.actionsEl.value" :to="headerCtx.actionsEl.value">
      <slot name="actions" />
    </Teleport>
  </template>

  <StudioHeaderRow
    v-else
    :view="view"
    :menu-items="menuItems"
    :menu-width="menuWidth"
    @update:view="emit('update:view', $event)"
  >
    <template #title>
      <slot name="title">
        <h1 v-if="title" class="truncate text-title font-semibold text-text-primary">{{ title }}</h1>
      </slot>
      <span v-if="meta" class="hidden shrink-0 text-meta text-text-muted sm:inline">{{ meta }}</span>
    </template>
    <template #actions>
      <slot name="actions" />
    </template>
  </StudioHeaderRow>
</template>
