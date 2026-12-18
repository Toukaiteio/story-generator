<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { BookOpen, Check, ChevronDown, FolderClosed, Sparkles } from 'lucide-vue-next'
import SearchField from '@/components/ui/SearchField.vue'
import { translatePhrase } from '@/i18n'
import type { StoryProject } from '@/types/project'

const props = defineProps<{
  projects: StoryProject[]
  activeProject: StoryProject | null
}>()

const emit = defineEmits<{
  select: [projectId: string | null]
}>()

const tr = translatePhrase
const open = ref(false)
const query = ref('')
const triggerRef = ref<HTMLButtonElement | null>(null)
const panelRef = ref<HTMLDivElement | null>(null)
const searchRef = ref<{ focus: () => void } | null>(null)
const coords = ref({ top: 0, left: 0 })

const needle = computed(() => query.value.trim().toLowerCase())

const filteredProjects = computed(() => {
  if (!needle.value) return props.projects
  return props.projects.filter(project => project.name.toLowerCase().includes(needle.value))
})

const showNewStoryOption = computed(() => {
  if (!needle.value) return true
  return tr('New story').toLowerCase().includes(needle.value)
})

function updatePosition() {
  const trigger = triggerRef.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  const width = 264
  const estimatedHeight = 290
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
  const openBelow = rect.bottom + estimatedHeight + 12 <= window.innerHeight
  const top = openBelow ? rect.bottom + 6 : Math.max(8, rect.top - estimatedHeight - 6)
  coords.value = { top, left }
}

function toggle() {
  if (open.value) {
    close()
    return
  }
  query.value = ''
  updatePosition()
  open.value = true
  void nextTick(() => searchRef.value?.focus())
}

function close() {
  open.value = false
}

function choose(projectId: string | null) {
  close()
  emit('select', projectId)
}

function onPointerDown(event: MouseEvent) {
  if (!open.value) return
  const target = event.target as Node
  if (triggerRef.value?.contains(target) || panelRef.value?.contains(target)) return
  close()
}

function onKeydown(event: KeyboardEvent) {
  if (open.value && event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}

onMounted(() => {
  document.addEventListener('mousedown', onPointerDown)
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onPointerDown)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <button
    ref="triggerRef"
    type="button"
    class="group inline-flex max-w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-meta transition-colors hover:bg-surface-2"
    :aria-expanded="open"
    @click="toggle"
  >
    <BookOpen v-if="activeProject" :size="13" class="shrink-0 text-accent" />
    <Sparkles v-else :size="13" class="shrink-0 text-accent" />
    <span class="truncate font-medium text-text-secondary underline decoration-line underline-offset-4 group-hover:text-text-primary">
      {{ activeProject ? activeProject.name : tr('New story') }}
    </span>
    <ChevronDown
      :size="13"
      class="shrink-0 text-text-muted transition-transform"
      :class="open ? 'rotate-180' : ''"
    />
  </button>

  <Teleport to="body">
    <div
      v-if="open"
      ref="panelRef"
      class="fixed z-[120] w-[264px] rounded-ios-lg border border-line bg-surface-1 p-1.5 shadow-ios-lg"
      :style="{ top: `${coords.top}px`, left: `${coords.left}px` }"
    >
      <div class="p-1">
        <SearchField ref="searchRef" v-model="query" :placeholder="tr('Search projects')" />
      </div>

      <div class="mt-1 max-h-60 overflow-y-auto px-0.5 pb-0.5">
        <button
          v-if="showNewStoryOption"
          type="button"
          class="flex h-8 w-full items-center gap-2 rounded-ios px-2 text-left text-caption transition-colors hover:bg-surface-2"
          :class="!activeProject ? 'font-medium text-text-primary' : 'text-text-secondary'"
          @click="choose(null)"
        >
          <Sparkles :size="14" class="shrink-0 text-accent" />
          <span class="min-w-0 flex-1 truncate">{{ tr('New story') }}</span>
          <Check v-if="!activeProject" :size="14" class="shrink-0 text-accent" />
        </button>

        <div v-if="showNewStoryOption && filteredProjects.length" class="my-1 border-t border-line/60" />

        <button
          v-for="item in filteredProjects"
          :key="item.id"
          type="button"
          class="flex h-8 w-full items-center gap-2 rounded-ios px-2 text-left text-caption transition-colors hover:bg-surface-2"
          :class="activeProject?.id === item.id ? 'font-medium text-text-primary' : 'text-text-secondary'"
          @click="choose(item.id)"
        >
          <FolderClosed :size="14" class="shrink-0" :class="activeProject?.id === item.id ? 'text-accent' : 'text-text-muted'" />
          <span class="min-w-0 flex-1 truncate">{{ item.name }}</span>
          <Check v-if="activeProject?.id === item.id" :size="14" class="shrink-0 text-accent" />
        </button>

        <p
          v-if="!showNewStoryOption && !filteredProjects.length"
          class="px-2 py-3 text-center text-meta text-text-muted"
        >
          {{ tr('No matching projects') }}
        </p>
      </div>
    </div>
  </Teleport>
</template>
