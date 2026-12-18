<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { FolderOpen } from 'lucide-vue-next'
import { useStoryProject, useWorkspaceUi } from '@/app'
import StudioShell from '@/components/studio/StudioShell.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import { translatePhrase } from '@/i18n'

const tr = translatePhrase
const route = useRoute()
const router = useRouter()
const projectStore = useStoryProject()
const ui = useWorkspaceUi()

const routeId = computed(() => (typeof route.params.id === 'string' && route.params.id) || null)

function syncRouteState() {
  const id = routeId.value
  if (!id) {
    projectStore.setActiveProject(null)
    ui.workspaceView = 'agent'
    return
  }
  projectStore.setActiveProject(id)

  const view = route.query.view
  if (view === 'agent' || view === 'write' || view === 'story' || view === 'elements') {
    ui.workspaceView = view
  } else if (view === 'manuscript' || view === 'focus') {
    ui.workspaceView = 'write'
  }
  const chapter = route.query.chapter
  if (typeof chapter === 'string' && chapter) ui.workspaceChapterId = chapter
  const element = route.query.element
  if (typeof element === 'string' && element) ui.workspaceElementId = element
}

watch(() => [route.name, route.params.id], syncRouteState)

onMounted(async () => {
  ui.navigateTo('workspace')
  if (!projectStore.projects.length) await projectStore.loadProjects()
  syncRouteState()
})
const hasMatchingRouteProject = computed(() =>
  Boolean(routeId.value && projectStore.projects.some(item => item.id === routeId.value)),
)
</script>

<template>
  <StudioShell v-if="!routeId || projectStore.activeProject || projectStore.isLoading || hasMatchingRouteProject" />

  <div v-else class="flex h-full items-center justify-center">
    <EmptyState
      :icon="FolderOpen"
      :title="tr('Open a project')"
    >
      <template #action>
        <BaseButton variant="primary" size="sm" @click="router.push('/')">
          {{ tr('All projects') }}
        </BaseButton>
      </template>
    </EmptyState>
  </div>
</template>
