<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  BookOpen,
  Ellipsis,
  FolderClosed,
  Palette,
  PanelLeft,
  PanelRight,
  Search,
  Server,
  Settings,
  Settings2,
} from 'lucide-vue-next'
import BaseDropdown from '@/components/ui/BaseDropdown.vue'
import WindowControls from '@/components/layout/WindowControls.vue'
import { injectStudioHeader } from './studioHeaderContext'
import type { DropdownItem } from '@/components/ui/dropdown'
import { useWorkspaceUi } from '@/app'
import { translatePhrase } from '@/i18n'
import type { StudioView } from '@/types/studio'

const props = defineProps<{
  view: StudioView
  menuItems?: DropdownItem[]
  menuWidth?: number
  host?: boolean
  sidebarOpen?: boolean
  showChanges?: boolean
  changesActive?: boolean
  pendingChangesCount?: number
}>()

const emit = defineEmits<{
  'update:view': [value: StudioView]
  'toggle-sidebar': []
  'toggle-changes': []
}>()

const tr = translatePhrase
const ui = useWorkspaceUi()
const router = useRouter()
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
  { label: 'Command palette', icon: Search, action: () => { ui.commandMenu = 'palette' } },
  { label: 'Story settings', icon: Settings2, action: () => { ui.storyConfigOpen = true } },
  { divider: true },
  { label: 'Models', icon: Server, action: () => { ui.openDrawer('models') } },
  { label: 'Knowledge', icon: BookOpen, action: () => { ui.openDrawer('knowledge') } },
  { label: 'Writing styles', icon: Palette, action: () => { ui.openDrawer('styles') } },
  { label: 'All projects', icon: FolderClosed, action: () => { void router.push('/') } },
  { label: 'Settings', icon: Settings, action: () => { ui.openDrawer('settings') } },
])
</script>

<template>
  <header class="studio-row flex h-12 w-full shrink-0 select-none items-center gap-1 px-2 sm:gap-2 sm:px-3">
    <button
      type="button"
      class="app-icon-button h-8 w-8 shrink-0"
      :class="sidebarOpen ? 'text-text-primary' : 'text-text-secondary'"
      :aria-label="tr(sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar')"
      :title="tr(sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar')"
      @click="emit('toggle-sidebar')"
    >
      <PanelLeft :size="17" />
    </button>

    <div ref="titleRef" class="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
      <slot name="title" />
    </div>

    <div ref="actionsRef" class="flex shrink-0 items-center gap-1 sm:gap-2">
      <slot name="actions" />
    </div>

    <button
      v-if="showChanges"
      type="button"
      class="capsule relative h-8 shrink-0 gap-1 px-2.5 text-meta"
      :class="changesActive ? 'bg-accent-subtle text-accent' : 'bg-surface-2'"
      :aria-label="tr('Changes')"
      @click="emit('toggle-changes')"
    >
      <PanelRight :size="14" />
      <span class="hidden sm:inline">{{ tr('Changes') }}</span>
      <span
        v-if="pendingChangesCount"
        class="flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-text-inverse"
      >{{ pendingChangesCount }}</span>
    </button>

    <button
      class="hidden md:inline-flex app-icon-button h-8 w-8 shrink-0"
      :aria-label="tr('Command palette')"
      @click="ui.commandMenu = 'palette'"
    >
      <Search :size="17" />
    </button>

    <BaseDropdown :items="overflow" :width="effectiveMenuWidth" class="shrink-0">
      <template #trigger>
        <button type="button" class="app-icon-button h-8 w-8" :aria-label="tr('More actions')">
          <Ellipsis :size="17" />
        </button>
      </template>
    </BaseDropdown>

    <WindowControls class="shrink-0" />
  </header>
</template>
