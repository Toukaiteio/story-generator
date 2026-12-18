<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ArrowLeft, Download, Ellipsis, Pencil, Plus, Trash2, Upload } from 'lucide-vue-next'
import BaseDrawer from '@/components/ui/BaseDrawer.vue'
import BaseDropdown from '@/components/ui/BaseDropdown.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import SearchField from '@/components/ui/SearchField.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import {
  useStoryProject,
  useWritingStyleLibrary,
  countStyleLibrary,
  buildWritingStyleSnapshot,
} from '@/app'
import { useToast } from '@/composables/useToast'
import { translatePhrase } from '@/i18n'
import type { DropdownItem } from '@/components/ui/dropdown'
import type { WritingStyle, WritingStyleSkill } from '@/types/writingStyle'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const tr = translatePhrase
const styles = useWritingStyleLibrary()
const projectStore = useStoryProject()
const toast = useToast()

const open = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

const search = ref('')
const editorOpen = ref(false)
const editingId = ref<string | null>(null)
const pendingDeleteId = ref<string | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const form = reactive({
  name: '',
  description: '',
  content: '',
  skill: undefined as WritingStyleSkill | undefined,
})
const isBuiltIn = ref(false)

watch(open, value => {
  if (!value) editorOpen.value = false
})

const counts = computed(() => countStyleLibrary(styles.styles))

const filtered = computed(() => {
  const term = search.value.trim().toLowerCase()
  if (!term) return styles.styles
  return styles.styles.filter(style =>
    `${style.name} ${style.description} ${style.tags.join(' ')}`.toLowerCase().includes(term),
  )
})

const activeProject = computed(() => projectStore.activeProject)
const activeStyleId = computed(() => activeProject.value?.styleId || 'default')

function openCreate() {
  editingId.value = null
  isBuiltIn.value = false
  form.name = ''
  form.description = ''
  form.content = ''
  form.skill = undefined
  editorOpen.value = true
}

function openEdit(style: WritingStyle) {
  editingId.value = style.id
  isBuiltIn.value = style.isBuiltIn
  form.name = style.name
  form.description = style.description
  form.content = style.content
  form.skill = style.skill
  editorOpen.value = true
}

function saveStyle() {
  if (!form.name.trim()) {
    toast.warning('Style name is required')
    return
  }
  if (editingId.value) {
    styles.updateStyle(editingId.value, {
      name: form.name.trim(),
      description: form.description.trim(),
      content: form.content,
    })
    toast.success('Style updated')
  } else {
    styles.createStyle({
      name: form.name.trim(),
      description: form.description.trim(),
      content: form.content,
      source: 'manual',
      tags: [],
    })
    toast.success('Style created')
  }
  editorOpen.value = false
}

async function useStyle(styleId: string) {
  const project = activeProject.value
  if (!project) {
    toast.warning('Open a project first')
    return
  }
  const style = styles.getStyleById(styleId)
  const content = styles.resolveStyleContent(styleId) || project.style
  await projectStore.updateProject(project.id, {
    styleId,
    style: content,
    writingStyleSnapshot: buildWritingStyleSnapshot(style, content),
  })
  toast.success('Writing style applied')
}

function confirmDelete() {
  if (!pendingDeleteId.value) return
  const project = activeProject.value
  if (project && project.styleId === pendingDeleteId.value) {
    void projectStore.updateProject(project.id, { styleId: 'default', style: '', writingStyleSnapshot: null })
  }
  styles.deleteStyle(pendingDeleteId.value)
  if (editingId.value === pendingDeleteId.value) editorOpen.value = false
  pendingDeleteId.value = null
  toast.success('Style deleted')
}

function exportStyle(style: WritingStyle) {
  const blob = new Blob([JSON.stringify(style, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `style-${style.name.toLowerCase().replace(/\s+/g, '-')}.json`
  anchor.click()
  URL.revokeObjectURL(url)
}

async function importStyle(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  try {
    const data = JSON.parse(await file.text())
    if (!data?.name || !data?.content) throw new Error('Invalid style file')
    styles.createStyle({
      name: `${data.name}`,
      description: data.description || '',
      content: data.content,
      source: 'manual',
      tags: Array.isArray(data.tags) ? data.tags : [],
    })
    toast.success('Style imported')
  } catch (error: any) {
    toast.error(error?.message || 'Import failed')
  } finally {
    target.value = ''
  }
}

function styleSubtitle(style: WritingStyle): string {
  return style.description?.trim()
    || style.skill?.signature?.trim()
    || `${style.content.length} ${tr('characters')}`
}

function styleMenu(style: WritingStyle): DropdownItem[] {
  return [
    { label: 'Edit', icon: Pencil, action: () => openEdit(style) },
    { label: 'Export', icon: Download, action: () => exportStyle(style) },
    { divider: true },
    { label: 'Delete', icon: Trash2, danger: true, action: () => { pendingDeleteId.value = style.id } },
  ]
}
</script>

<template>
  <BaseDrawer v-model="open" :title="tr('Writing styles')" width="480px" flush>
    <div v-if="!editorOpen" class="flex h-full min-h-0 flex-col">
      <div class="flex shrink-0 items-center gap-2 px-4 pb-2 pt-3 sm:px-5 sm:pt-4">
        <SearchField v-model="search" class="flex-1" :placeholder="tr('Search styles')" />
        <button class="app-icon-button h-8 w-8 shrink-0" :aria-label="tr('Import')" :title="tr('Import')" @click="fileInput?.click()">
          <Upload :size="16" />
        </button>
        <button class="app-key-action h-8 gap-1 px-3 text-meta" @click="openCreate">
          <Plus :size="14" />
          <span>{{ tr('Create') }}</span>
        </button>
        <input ref="fileInput" type="file" accept=".json" class="hidden" @change="importStyle">
      </div>

      <p class="shrink-0 px-4 pb-2 text-[11px] text-text-muted sm:px-5">
        {{ counts.builtIn }} {{ tr('built-in') }} · {{ counts.custom }} {{ tr('custom') }}
      </p>

      <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-5">
        <div class="divide-y divide-[var(--app-border-hairline)] overflow-hidden rounded-ios border border-[var(--app-border-faint)] bg-surface-1">
          <div
            class="flex items-center gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-surface-2/45"
            :class="activeStyleId === 'default' ? 'bg-accent-subtle/35' : ''"
          >
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <p class="truncate text-caption font-medium text-text-primary">{{ tr('Default (No Reference)') }}</p>
                <span class="shrink-0 text-[11px] text-text-muted">{{ tr('Built-in') }}</span>
              </div>
            </div>
            <span
              v-if="activeStyleId === 'default'"
              class="shrink-0 px-1.5 text-[11px] font-medium text-accent"
            >{{ tr('In use') }}</span>
            <button
              v-else
              type="button"
              class="shrink-0 rounded-full bg-surface-2/80 px-2.5 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
              @click="useStyle('default')"
            >{{ tr('Apply') }}</button>
          </div>

          <div
            v-for="style in filtered"
            :key="style.id"
            class="group flex items-center gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-surface-2/45"
            :class="activeStyleId === style.id ? 'bg-accent-subtle/35' : ''"
          >
            <button
              type="button"
              class="min-w-0 flex-1 text-left"
              @click="openEdit(style)"
            >
              <div class="flex items-center gap-1.5">
                <p class="truncate text-caption font-medium text-text-primary">{{ style.name }}</p>
                <span v-if="style.source === 'ai-generated'" class="shrink-0 text-[11px] text-text-muted">AI</span>
                <span v-else-if="style.isBuiltIn" class="shrink-0 text-[11px] text-text-muted">{{ tr('Built-in') }}</span>
              </div>
              <p class="truncate text-[11px] text-text-muted">{{ styleSubtitle(style) }}</p>
            </button>

            <div class="flex shrink-0 items-center gap-1">
              <span
                v-if="activeStyleId === style.id"
                class="px-1.5 text-[11px] font-medium text-accent"
              >{{ tr('In use') }}</span>
              <button
                v-else
                type="button"
                class="rounded-full bg-surface-2/80 px-2.5 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
                @click="useStyle(style.id)"
              >{{ tr('Apply') }}</button>

              <BaseDropdown :items="styleMenu(style)" :width="148">
                <template #trigger>
                  <button
                    type="button"
                    class="flex h-7 w-7 items-center justify-center rounded-full text-text-muted transition-opacity hover:bg-surface-2 hover:text-text-primary sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
                    :aria-label="tr('More actions')"
                  >
                    <Ellipsis :size="15" />
                  </button>
                </template>
              </BaseDropdown>
            </div>
          </div>
        </div>

        <p v-if="!filtered.length" class="py-6 text-center text-meta text-text-muted">
          {{ search ? tr('No matching styles') : tr('No custom styles yet') }}
        </p>
      </div>
    </div>

    <div v-else class="flex h-full min-h-0 flex-col px-4 py-3 sm:px-5 sm:py-4">
      <div class="mb-3 flex shrink-0 items-center gap-2">
        <button
          type="button"
          class="inline-flex h-8 items-center gap-1 rounded-full px-2 text-meta text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
          @click="editorOpen = false"
        >
          <ArrowLeft :size="15" />
          <span>{{ tr('Back') }}</span>
        </button>
        <span class="min-w-0 flex-1 truncate text-caption font-medium text-text-primary">
          {{ tr(editingId ? 'Edit style' : 'Create style') }}
        </span>
      </div>

      <div class="flex min-h-0 flex-1 flex-col gap-2.5">
        <BaseInput v-model="form.name" :placeholder="tr('Style name')" />
        <BaseInput v-if="!isBuiltIn" v-model="form.description" :placeholder="tr('Description')" />
        <p
          v-if="form.skill?.signature"
          class="rounded-ios border border-[var(--app-border-faint)] bg-surface-2/40 px-3 py-2 text-[11px] leading-relaxed text-text-secondary"
        >
          {{ form.skill.signature }}
        </p>
        <textarea
          v-if="!isBuiltIn"
          v-model="form.content"
          class="app-textarea min-h-[220px] flex-1 resize-none text-caption leading-relaxed"
          :placeholder="tr('Style guide')"
        />
      </div>

      <div class="mt-3 flex shrink-0 justify-end gap-1.5">
        <BaseButton variant="ghost" size="sm" @click="editorOpen = false">{{ tr('Cancel') }}</BaseButton>
        <BaseButton variant="primary" size="sm" :disabled="!form.name.trim()" @click="saveStyle">
          {{ tr(isBuiltIn ? 'Rename' : 'Save') }}
        </BaseButton>
      </div>
    </div>

    <ConfirmDialog
      :model-value="!!pendingDeleteId"
      :title="tr('Delete style')"
      :message="tr('Projects using this style fall back to the default.')"
      :confirm-text="tr('Delete')"
      variant="danger"
      @update:model-value="value => { if (!value) pendingDeleteId = null }"
      @confirm="confirmDelete"
    />
  </BaseDrawer>
</template>
