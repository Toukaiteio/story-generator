<script setup lang="ts">
import { computed } from 'vue'
import { BookOpen, Layers3, List, Users } from 'lucide-vue-next'
import { useStoryProject } from '@/app'
import { translatePhrase } from '@/i18n'

const emit = defineEmits<{
  openView: [view: 'story' | 'manuscript' | 'elements']
  openChapter: [id: string]
}>()

const tr = translatePhrase
const projectStore = useStoryProject()
const project = computed(() => projectStore.activeProject)

const chapters = computed(() =>
  (project.value?.chapters ?? []).slice().sort((a, b) => a.index - b.index),
)
const characters = computed(() => project.value?.characters ?? [])
const elements = computed(() => project.value?.elements ?? [])
</script>

<template>
  <div class="w-full px-3 py-2">
    <div class="space-y-4">
      <section>
        <button type="button" class="flex w-full items-center gap-1.5 text-meta font-medium text-text-secondary hover:text-text-primary" @click="emit('openView', 'story')">
          <BookOpen :size="13" />{{ tr('Story bible') }}
        </button>
        <p class="mt-1.5 whitespace-pre-wrap text-meta leading-relaxed text-text-muted">
          {{ project?.outline?.trim() || tr('Set up the story first') }}
        </p>
      </section>

      <section>
        <button type="button" class="flex w-full items-center gap-1.5 text-meta font-medium text-text-secondary hover:text-text-primary" @click="emit('openView', 'manuscript')">
          <List :size="13" />{{ tr('Manuscript') }}
        </button>
        <p v-if="!chapters.length" class="mt-1.5 text-meta text-text-muted">{{ tr('No chapters yet') }}</p>
        <div v-else class="mt-1.5 space-y-0.5">
          <button
            v-for="chapter in chapters"
            :key="chapter.id"
            type="button"
            class="flex w-full items-center gap-2 rounded-ios px-2 py-1.5 text-left text-meta text-text-secondary hover:bg-surface-1 hover:text-text-primary"
            @click="emit('openChapter', chapter.id)"
          >
            <span class="w-5 shrink-0 text-right tabular-nums text-text-muted">{{ chapter.index + 1 }}</span>
            <span class="min-w-0 flex-1 truncate">{{ chapter.title }}</span>
            <span class="h-1.5 w-1.5 shrink-0 rounded-full" :class="chapter.content.trim() ? 'bg-success' : 'bg-text-muted/40'" />
          </button>
        </div>
      </section>

      <section>
        <button type="button" class="flex w-full items-center gap-1.5 text-meta font-medium text-text-secondary hover:text-text-primary" @click="emit('openView', 'elements')">
          <Users :size="13" />{{ tr('Characters') }}
        </button>
        <p v-if="!characters.length" class="mt-1.5 text-meta text-text-muted">{{ tr('No characters yet') }}</p>
        <p v-for="character in characters" :key="character.id" class="mt-1.5 truncate text-meta text-text-muted">
          · {{ character.name }} <span class="text-text-muted/60">({{ tr(character.role) }})</span>
        </p>
      </section>

      <section>
        <button type="button" class="flex w-full items-center gap-1.5 text-meta font-medium text-text-secondary hover:text-text-primary" @click="emit('openView', 'elements')">
          <Layers3 :size="13" />{{ tr('Elements') }}
        </button>
        <p v-if="!elements.length" class="mt-1.5 text-meta text-text-muted">{{ tr('No elements yet') }}</p>
        <p v-for="element in elements" :key="element.id" class="mt-1.5 truncate text-meta text-text-muted">
          · {{ element.name }} <span class="text-text-muted/60">({{ tr(element.kind) }})</span>
        </p>
      </section>
    </div>
  </div>
</template>
