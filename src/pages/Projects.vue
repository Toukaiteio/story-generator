<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { translatePhrase } from '@/i18n'
import { useUiStore } from '@/stores/ui'
import { useToast } from '@/composables/useToast'
import { useStorageStatus } from '@/composables/useStorageStatus'
import { hasDirectoryPickerSupport, openFilesWithUserPicker, pickExportDirectory } from '@/lib/fileAccess'
import { Plus, FolderOpen, FolderSync, Upload, BookOpen, Palette, Server, Settings, Search, Ellipsis } from 'lucide-vue-next'
import WindowControls from '@/components/layout/WindowControls.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseDropdown from '@/components/ui/BaseDropdown.vue'
import BaseDialog from '@/components/ui/BaseDialog.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import ProjectCard from '@/components/project/ProjectCard.vue'
import { useStoryProject, parseProjectFile, type ExportFormat, type ProjectExportBinding } from '@/app'
import { useProjectExport } from '@/composables/useProjectExport'

const router = useRouter()
const projectStore = useStoryProject()
const ui = useUiStore()
const toast = useToast()
const storage = useStorageStatus()
const { exportFormat, exportProjectFile } = useProjectExport()
const tr = translatePhrase

type ProjectSort = 'recent' | 'name' | 'chapters'
const sortOrder = ref<ProjectSort>('recent')

const sortedProjects = computed(() => {
  const list = [...projectStore.sortedProjects]
  if (sortOrder.value === 'name') {
    return list.sort((a, b) => a.name.localeCompare(b.name, document.documentElement.lang || 'zh-CN'))
  }
  if (sortOrder.value === 'chapters') {
    return list.sort((a, b) => b.chapters.length - a.chapters.length)
  }
  return list
})

const overflowItems = computed(() => [
  { heading: 'Sort by' },
  { label: 'Recent', checked: sortOrder.value === 'recent', action: () => { sortOrder.value = 'recent' } },
  { label: 'Name', checked: sortOrder.value === 'name', action: () => { sortOrder.value = 'name' } },
  { label: 'Chapters', checked: sortOrder.value === 'chapters', action: () => { sortOrder.value = 'chapters' } },
  { divider: true },
  { label: 'Import', icon: Upload, action: () => void openImportDialog() },
  ...(storage.canPickDirectory.value
    ? [{
        label: storage.mode.value === 'local-folder' ? 'Switch folder' : 'Link folder',
        icon: FolderOpen,
        action: () => void storage.linkFolder(),
      }]
    : []),
  { divider: true },
  { label: 'Knowledge', icon: BookOpen, action: () => ui.openDrawer('knowledge') },
  { label: 'Writing styles', icon: Palette, action: () => ui.openDrawer('styles') },
  { label: 'Models', icon: Server, action: () => ui.openDrawer('models') },
  { label: 'Settings', icon: Settings, action: () => ui.openDrawer('settings') },
])

const showDeleteConfirm = ref(false)
const pendingDeleteId = ref<string | null>(null)
const importInputRef = ref<HTMLInputElement | null>(null)

onMounted(() => {
  ui.navigateTo('projects')
  void projectStore.loadProjects()
})

function handleOpen(id: string) {
  projectStore.setActiveProject(id)
  void router.push(`/workspace/${id}`)
}

function openNewStory() {
  projectStore.setActiveProject(null)
  void router.push('/workspace')
}

function getProjectExportBinding(projectId: string): ProjectExportBinding | null {
  return projectStore.getProjectExportBinding(projectId)
}

async function handleRemove(id: string) {
  const project = projectStore.projects.find(item => item.id === id)
  const removed = await projectStore.deleteProject(id, { deleteFiles: false })
  if (!removed) {
    toast.error('Failed to remove project')
    return
  }
  toast.success(`Removed "${project?.name}" from the library`)
}

async function handleExportFormat(id: string, format: ExportFormat) {
  const project = projectStore.getProjectById(id)
  if (!project) return
  try {
    await exportFormat(project, format)
  } catch (error: any) {
    toast.error(error?.message || 'Export failed')
  }
}

async function handleExportProjectFile(id: string) {
  const project = projectStore.getProjectById(id)
  if (!project) return
  try {
    await exportProjectFile(project)
  } catch (error: any) {
    toast.error(error?.message || 'Export failed')
  }
}

function handleDeleteRequest(id: string) {
  pendingDeleteId.value = id
  showDeleteConfirm.value = true
}

async function performDeleteProject(deleteFiles: boolean) {
  if (!pendingDeleteId.value) return
  const project = projectStore.projects.find(item => item.id === pendingDeleteId.value)
  const deleted = await projectStore.deleteProject(pendingDeleteId.value, { deleteFiles })
  if (!deleted) {
    toast.error('Failed to delete project')
    return
  }
  toast.success(deleteFiles ? `Deleted "${project?.name}" and its files` : `Removed "${project?.name}"`)
  pendingDeleteId.value = null
  showDeleteConfirm.value = false
}

function handleDeleteCancel() {
  pendingDeleteId.value = null
  showDeleteConfirm.value = false
}

async function handleBindExportDirectory(projectId: string) {
  const project = projectStore.getProjectById(projectId)
  if (!project) return
  if (!hasDirectoryPickerSupport()) {
    toast.error(tr('Directory binding is supported in Chromium desktop browsers; use Export instead.'))
    return
  }
  try {
    const handle = await pickExportDirectory()
    if (!handle) return
    const binding = await projectStore.bindProjectExportDirectory(projectId, handle)
    if (!binding) throw new Error('Failed to bind export directory')
    await projectStore.syncProjectExportNow(projectId)
    toast.success('Export directory linked')
  } catch (error: any) {
    toast.error(error?.message || 'Failed to bind export directory')
  }
}

async function handleSyncExport(projectId: string) {
  try {
    const binding = await projectStore.syncProjectExportNow(projectId)
    if (!binding) throw new Error('Export sync failed')
    toast.success('Export directory synced')
  } catch (error: any) {
    toast.error(error?.message || 'Export sync failed')
  }
}

function handleUnbindExportDirectory(projectId: string) {
  projectStore.unbindProjectExportDirectory(projectId)
  toast.success('Export directory unbound')
}

async function importProjectText(content: string) {
  const raw = parseProjectFile(content)
  const project = await projectStore.importProject(raw)
  projectStore.setActiveProject(project.id)
  toast.success(`Imported "${project.name}"`)
  handleOpen(project.id)
}

async function openImportDialog() {
  const picked = await openFilesWithUserPicker({
    multiple: false,
    description: 'Story project',
    accept: { 'application/json': ['.json'] },
  })
  if (picked === null) {
    importInputRef.value?.click()
    return
  }
  const file = picked[0]
  if (!file) return
  try {
    await importProjectText(await file.text())
  } catch (error: any) {
    toast.error(error?.message || 'Import failed')
  }
}

async function handleImportProjectFile() {
  const input = importInputRef.value
  const file = input?.files?.[0]
  if (!file) return
  const content = await file.text()
  if (input) input.value = ''
  if (!content) {
    toast.error('Unable to read project file')
    return
  }

  try {
    await importProjectText(content)
  } catch (error: any) {
    toast.error(error?.message || 'Import failed')
  }
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-surface-0">
    <header class="studio-row flex h-12 shrink-0 items-center gap-2 px-3 pt-[env(safe-area-inset-top)] sm:px-4">
      <div class="flex min-w-0 items-center gap-2">
        <h1 class="app-toolbar-title truncate">{{ ui.text('Story projects') }}</h1>
        <span class="text-meta text-text-muted">{{ projectStore.sortedProjects.length }}</span>
      </div>

      <div class="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
        <WindowControls />
        <button
          class="hidden sm:inline-flex app-icon-button"
          :aria-label="ui.text('Command palette')"
          :title="ui.text('Command palette')"
          @click="ui.commandMenu = 'palette'"
        >
          <Search :size="17" />
        </button>
        <button
          class="hidden md:inline-flex app-icon-button"
          :aria-label="ui.text('Knowledge')"
          :title="ui.text('Knowledge')"
          @click="ui.openDrawer('knowledge')"
        >
          <BookOpen :size="17" />
        </button>
        <button
          class="hidden md:inline-flex app-icon-button"
          :aria-label="ui.text('Writing styles')"
          :title="ui.text('Writing styles')"
          @click="ui.openDrawer('styles')"
        >
          <Palette :size="17" />
        </button>
        <button
          class="hidden sm:inline-flex app-icon-button"
          :aria-label="ui.text('Models')"
          :title="ui.text('Models')"
          @click="ui.openDrawer('models')"
        >
          <Server :size="17" />
        </button>
        <button
          class="hidden sm:inline-flex app-icon-button"
          :aria-label="ui.text('Settings')"
          :title="ui.text('Settings')"
          @click="ui.openDrawer('settings')"
        >
          <Settings :size="17" />
        </button>
        <BaseDropdown :items="overflowItems" :width="200">
          <template #trigger>
            <button type="button" class="app-icon-button" :aria-label="ui.text('More actions')">
              <Ellipsis :size="17" />
            </button>
          </template>
        </BaseDropdown>
          <button class="app-key-action h-9 gap-1.5 px-3 text-caption sm:px-3.5" @click="openNewStory">
          <Plus :size="15" />
          <span>{{ ui.text('New story') }}</span>
        </button>
      </div>
    </header>

    <div
      v-if="storage.needsReconnect.value"
      class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-warning-subtle/60 px-4 py-2 text-meta"
    >
      <span class="text-text-primary">{{ tr('Grant permission to sync changes directly to your linked local folder.') }}</span>
      <BaseButton variant="primary" size="sm" @click="storage.reconnectFolder()">
        <FolderSync :size="14" />
        <span>{{ tr('Reconnect folder') }}</span>
      </BaseButton>
    </div>

    <div class="app-content min-h-0 flex-1 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <EmptyState
        v-if="!sortedProjects.length && !projectStore.isLoading"
        :icon="FolderOpen"
        :title="ui.text('No projects yet')"
      >
        <template #action>
          <div class="flex flex-wrap items-center justify-center gap-2">
            <button class="app-key-action h-9 gap-1.5 px-3.5 text-caption" @click="openNewStory">
              <Plus :size="15" />
              <span>{{ ui.text('New story') }}</span>
            </button>
            <BaseButton v-if="storage.canPickDirectory.value && storage.mode.value !== 'local-folder'" variant="secondary" size="sm" @click="storage.linkFolder()">
              <FolderOpen :size="14" />
              <span>{{ tr('Link folder') }}</span>
            </BaseButton>
          </div>
        </template>
      </EmptyState>

      <div v-else class="mx-auto grid max-w-[1600px] grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-4">
        <TransitionGroup name="list">
          <ProjectCard
            v-for="project in sortedProjects"
            :key="project.id"
            :project="project"
            :export-binding="getProjectExportBinding(project.id)"
            :is-export-syncing="projectStore.exportSyncingProjectIds.includes(project.id)"
            @open="handleOpen"
            @bind-export-directory="handleBindExportDirectory"
            @sync-export="handleSyncExport"
            @unbind-export-directory="handleUnbindExportDirectory"
            @remove="handleRemove"
            @export-format="handleExportFormat"
            @export-project-file="handleExportProjectFile"
            @delete="handleDeleteRequest"
          />
        </TransitionGroup>
      </div>
    </div>

    <input
      ref="importInputRef"
      type="file"
      accept=".json,application/json"
      class="hidden"
      @change="handleImportProjectFile"
    >

    <BaseDialog
      v-model="showDeleteConfirm"
      title="Delete project"
      width="480px"
      @close="handleDeleteCancel"
    >
      <div class="space-y-3 text-caption text-text-secondary">
        <p>{{ tr('Removing a project keeps its files on disk if linked. Deleting it removes all project data.') }}</p>
        <p v-if="pendingDeleteId" class="break-all rounded-ios bg-surface-2 px-4 py-2.5 text-meta text-text-muted">
          {{ storage.modeLabel.value }}
        </p>
      </div>

      <template #footer>
        <div class="flex flex-wrap items-center justify-end gap-2">
          <BaseButton variant="ghost" size="sm" @click="handleDeleteCancel">
            {{ ui.text('Cancel') }}
          </BaseButton>
          <BaseButton variant="secondary" size="sm" @click="performDeleteProject(false)">
            {{ ui.text('Remove project') }}
          </BaseButton>
          <BaseButton variant="danger" size="sm" @click="performDeleteProject(true)">
            {{ ui.text('Delete project and files') }}
          </BaseButton>
        </div>
      </template>
    </BaseDialog>
  </div>
</template>
