<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import BaseDialog from '@/components/ui/BaseDialog.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseSegmented from '@/components/ui/BaseSegmented.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { useStoryProject, useWritingStyleLibrary, buildWritingStyleSnapshot } from '@/app'
import { useToast } from '@/composables/useToast'
import { translatePhrase } from '@/i18n'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const tr = translatePhrase
const projectStore = useStoryProject()
const styles = useWritingStyleLibrary()
const toast = useToast()

const saving = ref(false)
const project = computed(() => projectStore.activeProject)

const form = reactive({
  genre: 'literary',
  chapterCount: '12',
  writingFormat: 'plaintext' as 'plaintext' | 'markdown',
  language: 'English',
  styleId: 'default',
  styleNote: '',
})

const genreOptions = ['fantasy', 'sci-fi', 'romance', 'mystery', 'thriller', 'historical', 'literary', 'horror', 'adventure']
  .map(genre => ({ label: genre, value: genre }))

const chapterPresets = computed(() => [
  { label: tr('Open-ended'), value: '0' },
  { label: '8', value: '8' },
  { label: '12', value: '12' },
  { label: '24', value: '24' },
  { label: '48', value: '48' },
])

const languagePresets = ['中文', 'English', '日本語']

const styleOptions = computed(() => [
  { label: tr('Default'), value: 'default' },
  ...styles.styles.map(style => ({ label: style.name, value: style.id })),
])

function hydrate() {
  const value = project.value
  if (!value) return
  form.genre = value.genre || 'literary'
  form.chapterCount = String(value.chapterConfig?.maxChapters ?? value.chapterCount ?? 8)
  form.writingFormat = value.writingFormat ?? 'plaintext'
  form.language = value.language || '中文'
  form.styleId = value.styleId || 'default'
  form.styleNote = value.styleId && value.styleId !== 'default' ? '' : value.style || ''
}

watch(() => props.modelValue, open => { if (open) hydrate() })
watch(project, () => { if (props.modelValue) hydrate() })

function resolveChapterCount(): number {
  const parsed = Number(form.chapterCount)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.min(9999, Math.trunc(parsed))
}

async function save() {
  const value = project.value
  if (!value || saving.value) return
  saving.value = true
  try {
    const chapterCount = resolveChapterCount()
    const style = styles.getStyleById(form.styleId)
    const resolvedStyle = styles.resolveStyleContent(form.styleId) || form.styleNote.trim() || value.style
    await projectStore.updateProject(value.id, {
      genre: form.genre,
      chapterCount,
      chapterConfig: { maxChapters: chapterCount },
      writingFormat: form.writingFormat,
      language: form.language.trim() || value.language,
      styleId: form.styleId,
      style: resolvedStyle,
      writingStyleSnapshot: buildWritingStyleSnapshot(style, resolvedStyle),
    })
    toast.success('Story settings saved')
    emit('update:modelValue', false)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <BaseDialog
    :model-value="modelValue"
    :title="tr('Story settings')"
    width="560px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-if="project" class="space-y-4">
      <div class="grid gap-3 sm:grid-cols-2">
        <BaseInput
          v-model="form.genre"
          :label="tr('Genre')"
          :placeholder="tr('e.g., fantasy, mystery, slice of life')"
          list="story-genre-options"
        />
        <BaseSelect v-model="form.styleId" :options="styleOptions" :label="tr('Writing style')" />
      </div>
      <datalist id="story-genre-options">
        <option v-for="option in genreOptions" :key="option.value" :value="option.value" />
      </datalist>

      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <BaseInput
            :label="tr('Chapters')"
            type="number"
            min="0"
            :model-value="form.chapterCount"
            @update:model-value="form.chapterCount = $event"
          />
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            <button
              v-for="preset in chapterPresets"
              :key="preset.value"
              type="button"
              class="capsule h-7 px-2.5 text-2xs"
              :class="form.chapterCount === preset.value ? 'capsule--active' : 'bg-surface-2'"
              @click="form.chapterCount = preset.value"
            >
              {{ preset.label }}
            </button>
          </div>
        </div>

        <div>
          <BaseInput
            :label="tr('Language')"
            :model-value="form.language"
            @update:model-value="form.language = $event"
          />
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            <button
              v-for="preset in languagePresets"
              :key="preset"
              type="button"
              class="capsule h-7 px-2.5 text-2xs"
              :class="form.language === preset ? 'capsule--active' : 'bg-surface-2'"
              @click="form.language = preset"
            >
              {{ preset }}
            </button>
          </div>
        </div>
      </div>

      <div class="grid gap-3 sm:grid-cols-2">
        <BaseInput
          :label="tr('Custom style')"
          :model-value="form.styleNote"
          :placeholder="tr('e.g. first person, terse sentences')"
          @update:model-value="form.styleNote = $event"
        />
        <div>
          <p class="mb-1.5 text-caption font-medium text-text-secondary">{{ tr('Writing format') }}</p>
          <BaseSegmented
            :model-value="form.writingFormat"
            :options="[
              { label: tr('Plain text'), value: 'plaintext' },
              { label: 'Markdown', value: 'markdown' },
            ]"
            @update:model-value="form.writingFormat = $event as 'plaintext' | 'markdown'"
          />
        </div>
      </div>
    </div>

    <template #footer>
      <div class="flex items-center justify-end gap-2">
        <BaseButton variant="secondary" size="sm" @click="emit('update:modelValue', false)">
          {{ tr('Cancel') }}
        </BaseButton>
        <BaseButton variant="primary" size="sm" :loading="saving" @click="save">
          {{ tr('Save') }}
        </BaseButton>
      </div>
    </template>
  </BaseDialog>
</template>
