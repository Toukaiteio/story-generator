<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { AlertCircle, ArrowLeft, Download, Ellipsis, Layers, ListTree, Loader2, Pencil, Plus, RefreshCw, Trash2, Upload } from 'lucide-vue-next'
import BaseDrawer from '@/components/ui/BaseDrawer.vue'
import BaseDropdown from '@/components/ui/BaseDropdown.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import SearchField from '@/components/ui/SearchField.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import StyleSamplesDialog from './StyleSamplesDialog.vue'
import {
  STYLE_REFERENCE_MAX_CHARS,
  useStoryProject,
  useWritingStyleLibrary,
  countStyleLibrary,
  buildWritingStyleSnapshot,
} from '@/app'
import { useStyleDecompile } from '@/composables/useStyleDecompile'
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
const decompile = useStyleDecompile()

const open = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

const search = ref('')
const editorOpen = ref(false)
const editingId = ref<string | null>(null)
const pendingDeleteId = ref<string | null>(null)
const viewingStyleId = ref<string | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const form = reactive({
  name: '',
  description: '',
  content: '',
  reference: '',
  skill: undefined as WritingStyleSkill | undefined,
})
const isBuiltIn = ref(false)

watch(open, value => {
  if (!value) {
    editorOpen.value = false
    viewingStyleId.value = null
  }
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
const editingStyle = computed(() => (editingId.value ? styles.getStyleById(editingId.value) : undefined))
const viewingStyle = computed(() => (viewingStyleId.value ? styles.getStyleById(viewingStyleId.value) : undefined))

function loadForm(style: WritingStyle | null) {
  editingId.value = style?.id ?? null
  isBuiltIn.value = Boolean(style?.isBuiltIn)
  form.name = style?.name ?? ''
  form.description = style?.description ?? ''
  form.content = style?.content ?? ''
  form.reference = style?.reference ?? ''
  form.skill = style?.skill
  editorOpen.value = true
}

function saveStyle() {
  const name = form.name.trim()
  if (!name) {
    toast.warning('Style name is required')
    return
  }
  const reference = form.reference.trim().slice(0, STYLE_REFERENCE_MAX_CHARS)
  const existing = editingId.value ? styles.getStyleById(editingId.value) : undefined

  let style: WritingStyle | undefined
  if (existing) {
    styles.updateStyle(existing.id, {
      name,
      description: form.description.trim(),
      content: form.content,
      reference: reference || undefined,
      // A changed reference invalidates the pairs decompiled from the old one.
      ...(reference !== (existing.reference ?? '') ? { samples: undefined } : {}),
    })
    style = styles.getStyleById(existing.id)
    toast.success('Style updated')
  } else {
    style = styles.createStyle({
      name,
      description: form.description.trim(),
      content: form.content,
      reference,
      source: 'manual',
      tags: [],
    })
    toast.success('Style created')
  }
  editorOpen.value = false
  if (style?.reference?.trim() && !style.samples?.length) void decompile.decompile(style.id)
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
  if (style?.reference?.trim() && !style.samples?.length) void decompile.decompile(style.id)
}

function openSamples(styleId: string | null) {
  if (styleId) viewingStyleId.value = styleId
}

function isPendingReference(style: WritingStyle): boolean {
  return Boolean(style.reference?.trim()) && !style.samples?.length
}

function progressSuffix(styleId: string): string {
  const progress = decompile.progressFor(styleId)
  return progress ? ` ${progress.done}/${progress.total}` : ''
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

function readStyleJson(text: string): Record<string, any> | null {
  try {
    const data = JSON.parse(text)
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null
  } catch {
    return null
  }
}

/** A .json file is an exported style; any other text file is reference prose and becomes a style by itself. */
async function importStyle(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  try {
    const text = await file.text()
    const data = readStyleJson(text)
    let style: WritingStyle
    if (data) {
      if (!data.name || !data.content) throw new Error('Invalid style file')
      style = styles.createStyle({
        name: `${data.name}`,
        description: data.description || '',
        content: data.content,
        source: 'manual',
        tags: Array.isArray(data.tags) ? data.tags : [],
        reference: typeof data.reference === 'string' ? data.reference : undefined,
      })
      toast.success('Style imported')
    } else {
      const reference = text.trim()
      if (!reference) throw new Error(tr('The file is empty'))
      style = styles.createStyle({
        name: file.name.replace(/\.[^.]+$/, ''),
        description: '',
        content: '',
        reference,
        source: 'manual',
        tags: [],
      })
      toast.success(tr('Reference imported as a style'))
    }
    if (style.reference && !style.samples?.length) void decompile.decompile(style.id)
  } catch (error: any) {
    toast.error(error?.message || 'Import failed')
  } finally {
    target.value = ''
  }
}

function styleSubtitle(style: WritingStyle): string {
  return style.description?.trim()
    || style.skill?.signature?.trim()
    || (style.reference?.trim()
      ? `${tr('Reference text')} · ${style.reference.length} ${tr('characters')}`
      : `${style.content.length} ${tr('characters')}`)
}

function styleMenu(style: WritingStyle): DropdownItem[] {
  return [
    ...(style.samples?.length
      ? [{ label: 'View decompiled', icon: ListTree, action: () => openSamples(style.id) }]
      : []),
    { label: 'Edit', icon: Pencil, action: () => loadForm(style) },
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
        <button class="app-key-action h-8 gap-1 px-3 text-meta" @click="loadForm(null)">
          <Plus :size="14" />
          <span>{{ tr('Create') }}</span>
        </button>
        <input ref="fileInput" type="file" accept=".json,.txt,.md,.markdown,text/plain" class="hidden" @change="importStyle">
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
                <p class="truncate text-caption font-medium text-text-primary">{{ tr('Default') }}</p>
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
              @click="loadForm(style)"
            >
              <div class="flex items-center gap-1.5">
                <p class="truncate text-caption font-medium text-text-primary">{{ style.name }}</p>
                <span v-if="style.source === 'ai-generated'" class="shrink-0 text-[11px] text-text-muted">AI</span>
                <span v-else-if="style.isBuiltIn" class="shrink-0 text-[11px] text-text-muted">{{ tr('Built-in') }}</span>
              </div>
              <p class="truncate text-[11px] text-text-muted">{{ styleSubtitle(style) }}</p>
            </button>

            <div class="flex shrink-0 items-center gap-1">
              <span v-if="decompile.isBusy(style.id)" class="flex items-center gap-1 px-1 text-[11px] font-medium text-accent">
                <Loader2 :size="12" class="animate-spin" />
                <span>{{ tr('Decompiling') }}{{ progressSuffix(style.id) }}</span>
              </span>
              <template v-else-if="isPendingReference(style)">
                <span
                  v-if="decompile.errorFor(style.id)"
                  class="flex items-center gap-1 px-1 text-[11px] font-medium text-danger"
                  :title="decompile.errorFor(style.id)"
                >
                  <AlertCircle :size="12" />
                  <span>{{ tr('Decompile failed') }}</span>
                </span>
                <button
                  type="button"
                  class="app-key-action h-6 gap-1 px-2 text-[11px]"
                  @click="decompile.decompile(style.id)"
                >
                  <RefreshCw v-if="decompile.errorFor(style.id)" :size="10" />
                  <Layers v-else :size="10" />
                  <span>{{ tr(decompile.errorFor(style.id) ? 'Retry' : 'Decompile') }}</span>
                </button>
              </template>
              <template v-else>
                <span v-if="activeStyleId === style.id" class="px-1.5 text-[11px] font-medium text-accent">{{ tr('In use') }}</span>
                <button
                  v-else
                  type="button"
                  class="rounded-full bg-surface-2/80 px-2.5 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
                  @click="useStyle(style.id)"
                >{{ tr('Apply') }}</button>
              </template>

              <BaseDropdown :items="styleMenu(style)" :width="160">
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
        <template v-if="!isBuiltIn">
          <div class="flex min-h-[120px] flex-1 flex-col gap-1">
            <textarea
              v-model="form.reference"
              class="app-textarea min-h-[120px] flex-1 resize-none text-caption leading-relaxed"
              :placeholder="tr('Paste the prose this book should read like')"
            />
            <div v-if="editingId && form.reference.trim()" class="flex h-5 shrink-0 items-center gap-1.5 text-[11px]">
              <template v-if="decompile.isBusy(editingId)">
                <Loader2 :size="12" class="shrink-0 animate-spin text-accent" />
                <span class="text-accent">{{ tr('Decompiling') }}{{ progressSuffix(editingId) }}</span>
              </template>
              <template v-else-if="decompile.errorFor(editingId)">
                <AlertCircle :size="12" class="shrink-0 text-danger" />
                <span class="min-w-0 flex-1 truncate text-danger">{{ decompile.errorFor(editingId) }}</span>
                <button type="button" class="app-key-action h-5 gap-1 px-2 text-[11px]" @click="decompile.decompile(editingId)">
                  <RefreshCw :size="10" />
                  <span>{{ tr('Retry') }}</span>
                </button>
              </template>
              <template v-else-if="editingStyle?.samples?.length">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 text-text-secondary transition-colors hover:text-text-primary"
                  @click="openSamples(editingId)"
                >
                  <ListTree :size="12" />
                  <span>{{ tr('View decompiled') }}</span>
                </button>
              </template>
              <template v-else>
                <button type="button" class="app-key-action h-5 gap-1 px-2 text-[11px]" @click="decompile.decompile(editingId)">
                  <Layers :size="10" />
                  <span>{{ tr('Decompile') }}</span>
                </button>
              </template>
            </div>
          </div>
          <textarea
            v-model="form.content"
            class="app-textarea h-24 shrink-0 resize-none text-caption leading-relaxed"
            :placeholder="tr('Style guide')"
          />
        </template>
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
    <StyleSamplesDialog
      :model-value="Boolean(viewingStyle)"
      :samples="viewingStyle?.samples ?? []"
      @update:model-value="value => { if (!value) viewingStyleId = null }"
    />
  </BaseDrawer>
</template>
