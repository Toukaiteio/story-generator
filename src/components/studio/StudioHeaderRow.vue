<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BookOpen, PanelRightOpen, PenLine, Search, Settings, Settings2, Shapes } from 'lucide-vue-next'
import BaseDropdown from '@/components/ui/BaseDropdown.vue'
import ProjectSwitcher from '@/components/layout/ProjectSwitcher.vue'
import WindowControls from '@/components/layout/WindowControls.vue'
import StudioRail from './StudioRail.vue'
import { injectStudioHeader } from './studioHeaderContext'
import type { DropdownItem } from '@/components/ui/dropdown'
import { useWorkspaceUi } from '@/app'
import { translatePhrase } from '@/i18n'
import type { StudioView } from './StudioRail.vue'

const props = defineProps<{
  view: StudioView
  menuItems?: DropdownItem[]
  menuWidth?: number
  host?: boolean
}>()

const emit = defineEmits<{
  'update:view': [value: StudioView]
  'toggle-focus': []
}>()

const tr = translatePhrase
const ui = useWorkspaceUi()
const headerCtx = injectStudioHeader()

const titleRef = ref<HTMLElement | null>(null)
const actionsRef = ref<HTMLElement | null>(null)

watch(titleRef, el => {
  if (props.host && headerCtx) headerCtx.titleEl.value = el
}, { immediate: true })

watch(actionsRef, el => {
  if (props.host && headerCtx) headerCtx.actionsEl.value = el
}, { immediate: true })

onBeforeUnmount(() => {
  if (!props.host || !headerCtx) return
  if (headerCtx.titleEl.value === titleRef.value) headerCtx.titleEl.value = null
  if (headerCtx.actionsEl.value === actionsRef.value) headerCtx.actionsEl.value = null
})

const effectiveMenuItems = computed(() =>
  props.host && headerCtx ? headerCtx.menuItems.value : (props.menuItems ?? []),
)
const effectiveMenuWidth = computed(() =>
  props.host && headerCtx ? headerCtx.menuWidth.value : props.menuWidth,
)

const overflow = computed<DropdownItem[]>(() => [
  ...(effectiveMenuItems.value.length ? [...effectiveMenuItems.value, { divider: true }] : []),
  { heading: 'Views' },
  { label: 'Manuscript', icon: PenLine, checked: ui.workspaceView === 'manuscript', action: () => { ui.workspaceView = 'manuscript' } },
  { label: 'Story bible', icon: BookOpen, checked: ui.workspaceView === 'story', action: () => { ui.workspaceView = 'story' } },
  { label: 'Elements', icon: Shapes, checked: ui.workspaceView === 'elements', action: () => { ui.workspaceView = 'elements' } },
  { divider: true },
  { heading: 'Workspace' },
  { label: 'Show view labels', checked: ui.studioRailExpanded, action: () => { ui.studioRailExpanded = !ui.studioRailExpanded } },
  { label: 'Copilot', icon: PanelRightOpen, checked: ui.workspaceCopilotOpen, action: () => { ui.workspaceCopilotOpen = !ui.workspaceCopilotOpen } },
  { label: 'Story settings', icon: Settings2, action: () => { ui.storyConfigOpen = true } },
  { label: 'Settings', icon: Settings, action: () => { ui.openDrawer('settings') } },
])
</script>

<template>
  <!-- Single invariant window bar: persistent controls stay anchored at fixed
       horizontal positions regardless of view changes or sidebar/drawer toggles. -->
  <header class="studio-row flex h-12 w-full shrink-0 select-none items-center gap-2 px-3">
    <StudioRail
      class="shrink-0"
      :model-value="view"
      :expanded="ui.studioRailExpanded"
      @update:model-value="emit('update:view', $event)"
      @update:expanded="ui.studioRailExpanded = $event"
      @toggle-focus="emit('toggle-focus')"
    />

    <div ref="titleRef" class="flex min-w-0 flex-1 items-center gap-2">
      <slot name="title" />
    </div>

    <div ref="actionsRef" class="flex shrink-0 items-center gap-2">
      <slot name="actions" />
    </div>

    <ProjectSwitcher class="shrink-0" />

    <button
      class="app-icon-button shrink-0"
      :aria-label="tr('Settings')"
      @click="ui.openDrawer('settings')"
    >
      <Settings :size="17" />
    </button>

    <button
      class="app-icon-button shrink-0"
      :aria-label="tr('Command palette')"
      @click="ui.commandMenu = 'palette'"
    >
      <Search :size="17" />
    </button>

    <BaseDropdown :items="overflow" :width="effectiveMenuWidth" class="shrink-0">
      <template #trigger>
        <div class="capsule h-9 w-9 px-0" :aria-label="tr('More actions')">
          <span class="text-body leading-none">⋯</span>
        </div>
      </template>
    </BaseDropdown>

    <WindowControls class="shrink-0" />
  </header>
</template>
