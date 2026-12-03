<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Search } from 'lucide-vue-next'
import { useStoryProject, useWorkspaceUi } from '@/app'
import BaseButton from '@/components/ui/BaseButton.vue'
import AppLogo from '@/components/layout/AppLogo.vue'
import ProjectSwitcher from '@/components/layout/ProjectSwitcher.vue'
import WindowControls from '@/components/layout/WindowControls.vue'

const props = defineProps<{ projectId: string }>()
const emit = defineEmits<{ openHome: [] }>()

const ui = useWorkspaceUi()
const projectStore = useStoryProject()
const route = useRoute()
const router = useRouter()

const project = computed(() => projectStore.getProjectById(props.projectId) ?? projectStore.activeProject)
const chapterCount = computed(() => project.value?.chapters.length ?? 0)
const isWorkspace = computed(() => route.path.startsWith('/workspace'))

function goWorkspace() {
  if (project.value) void router.push(`/workspace/${project.value.id}`)
}

// Collapse the brand and project count once the window is too narrow for one row.
const compact = ref(false)
function syncCompact() {
  compact.value = window.innerWidth < 760
}
onMounted(() => {
  syncCompact()
  window.addEventListener('resize', syncCompact)
})
onBeforeUnmount(() => window.removeEventListener('resize', syncCompact))
</script>

<template>
  <header class="drag-region flex h-14 shrink-0 select-none items-center gap-2 bg-surface-0 px-3">
    <button class="no-drag flex items-center gap-2.5 rounded-full pr-2" @click="emit('openHome')">
      <AppLogo :size="30" />
      <span v-if="!compact" class="text-body font-semibold text-text-primary">Story Generator</span>
    </button>

    <div class="no-drag flex min-w-0 flex-1 items-center justify-center gap-2">
      <ProjectSwitcher />

      <button v-if="project && !isWorkspace" class="capsule h-9 gap-1.5 bg-surface-2 px-4" @click="goWorkspace">
        <span v-if="!compact">{{ chapterCount }} {{ ui.text('Chapters') }}</span>
        <span v-else>{{ chapterCount }}</span>
      </button>

      <BaseButton
        variant="ghost"
        size="sm"
        :aria-label="ui.text('Command palette')"
        @click="ui.commandMenu = 'palette'"
      >
        <Search :size="17" />
      </BaseButton>
    </div>

    <WindowControls />
  </header>
</template>
