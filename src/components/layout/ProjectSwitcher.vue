<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronDown, FolderClosed, LayoutGrid, Plus } from 'lucide-vue-next'
import BaseDropdown from '@/components/ui/BaseDropdown.vue'
import { useStoryProject, useWorkspaceUi } from '@/app'
import { translatePhrase } from '@/i18n'
import type { DropdownItem } from '@/components/ui/dropdown'

const tr = translatePhrase

const projectStore = useStoryProject()
const ui = useWorkspaceUi()
const router = useRouter()

const project = computed(() => projectStore.activeProject)

const items = computed<DropdownItem[]>(() => [
  ...projectStore.sortedProjects.map(item => ({
    label: item.name,
    icon: FolderClosed,
    action: () => {
      projectStore.setActiveProject(item.id)
      void router.push(`/workspace/${item.id}`)
    },
  })),
  { divider: true },
  { label: 'New story', icon: Plus, action: () => { ui.commandMenu = 'new-project' } },
  { label: 'All projects', icon: LayoutGrid, action: () => void router.push('/') },
])
</script>

<template>
  <BaseDropdown :items="items" :width="240" class="min-w-0">
    <template #trigger>
      <div class="capsule capsule--active h-9 min-w-0 max-w-[150px] gap-2 px-3.5">
        <FolderClosed :size="15" class="shrink-0 text-accent" />
        <span class="min-w-0 truncate text-caption">{{ project?.name || tr('No project') }}</span>
        <ChevronDown :size="14" class="shrink-0 text-text-muted" />
      </div>
    </template>
  </BaseDropdown>
</template>
