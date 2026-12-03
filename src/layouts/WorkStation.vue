<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useStoryProject, useWorkspaceUi } from '@/app'
import AppHeader from '@/components/layout/AppHeader.vue'
import CommandMenu from '@/components/layout/CommandMenu.vue'
import KnowledgeDrawer from '@/components/layout/KnowledgeDrawer.vue'
import StyleDrawer from '@/components/layout/StyleDrawer.vue'
import ModelDrawer from '@/components/layout/ModelDrawer.vue'
import SettingsDrawer from '@/components/layout/SettingsDrawer.vue'
import NewStoryAgentDialog from '@/components/studio/NewStoryAgentDialog.vue'
import ToastContainer from '@/components/ui/ToastContainer.vue'

const ui = useWorkspaceUi()
const projectStore = useStoryProject()
const route = useRoute()
const router = useRouter()

const projectId = computed(() => projectStore.activeProject?.id ?? (route.params.id as string) ?? '')

// Workspace views carry the full control row (rail, title, project switcher,
// window controls) inside their own header; the global bar is only for the
// project-library pages.
const isWorkspace = computed(() => route.path.startsWith('/workspace'))

const drawer = computed(() => typeof route.query.drawer === 'string' ? route.query.drawer : '')

function applyDrawer(name: string) {
  if (name === 'knowledge' || name === 'styles' || name === 'models' || name === 'settings') {
    ui.openDrawer(name)
  }
}

onMounted(async () => {
  await projectStore.loadProjects()
  applyDrawer(drawer.value)
  // Reopen the last active project straight into the workspace on a fresh
  // launch; the library still shows when there is nothing to restore.
  if (!isWorkspace.value && !route.params.id && projectStore.activeProject) {
    void router.replace(`/workspace/${projectStore.activeProject.id}`)
  }
})

watch(drawer, applyDrawer)

function openProject(id: string) {
  projectStore.setActiveProject(id)
  void router.push(`/workspace/${id}`)
}

function handleCreated(id: string) {
  openProject(id)
}

function launchToProjects() {
  void router.push('/')
}
</script>

<template>
  <div class="flex h-screen w-screen flex-col overflow-hidden bg-surface-0">
    <AppHeader
      v-if="!isWorkspace"
      :project-id="projectId"
      @open-home="launchToProjects"
    />

    <main class="min-h-0 flex-1 overflow-hidden">
      <router-view v-slot="{ Component }">
        <Transition name="page" mode="out-in">
          <component :is="Component" />
        </Transition>
      </router-view>
    </main>

    <CommandMenu
      :project-id="projectStore.activeProject?.id ?? null"
      @open-project="openProject"
      @new-project="ui.commandMenu = 'new-project'"
    />

    <KnowledgeDrawer v-model="ui.knowledgeOpen" />
    <StyleDrawer v-model="ui.styleOpen" />
    <ModelDrawer v-model="ui.modelsOpen" />
    <SettingsDrawer v-model="ui.settingsOpen" />
    <NewStoryAgentDialog
      :model-value="ui.commandMenu === 'new-project'"
      @update:model-value="ui.commandMenu = $event ? 'new-project' : null"
      @created="handleCreated"
    />

    <ToastContainer />
  </div>
</template>
