<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useToast } from '@/composables/useToast'
import { useWritingStyleLibrary } from '@/app'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseTag from '@/components/ui/BaseTag.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import StyleEditorDrawer from '@/components/styles/StyleEditorDrawer.vue'
import {
  Palette,
  Plus,
  Trash2,
  Pencil,
  FileText,
  BookOpen,
  Download,
  Upload,
} from 'lucide-vue-next'
import type { WritingStyle } from '@/types/writingStyle'

const ui = useUiStore()
const styleStore = useWritingStyleLibrary()
const toast = useToast()

onMounted(() => {
  ui.navigateTo('writingStyles')
})

const fileInput = ref<HTMLInputElement | null>(null)

function exportStyle(style: WritingStyle) {
  try {
    const data = JSON.stringify(style, null, 2)
    const blob = new Blob([data], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `style-${style.name.toLowerCase().replace(/\s+/g, '-')}.json`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    toast.success('Style exported successfully')
  } catch (error) {
    toast.error('Failed to export style')
  }
}

function triggerImport() {
  fileInput.value?.click()
}

async function handleImport(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return

  try {
    const text = await file.text()
    const data = JSON.parse(text)

    if (!data.name || !data.content) {
      throw new Error('Invalid style file format')
    }

    styleStore.createStyle({
      name: `${data.name} (Imported)`,
      description: data.description || '',
      content: data.content,
      source: 'manual',
      tags: Array.isArray(data.tags) ? data.tags : [],
      skill: data.skill,
    })

    toast.success('Style imported successfully')
  } catch (error: any) {
    toast.error(error.message || 'Failed to import style')
  } finally {
    target.value = ''
  }
}

const showDrawer = ref(false)
const showDeleteConfirm = ref(false)
const editingStyle = ref<WritingStyle | null>(null)
const pendingDeleteId = ref<string | null>(null)
const searchQuery = ref('')

const filteredStyles = computed(() => {
  if (!searchQuery.value.trim()) return styleStore.styles
  const q = searchQuery.value.toLowerCase()
  return styleStore.styles.filter(s =>
    s.name.toLowerCase().includes(q) ||
    s.description.toLowerCase().includes(q) ||
    s.tags.some(t => t.toLowerCase().includes(q))
  )
})

function openCreateDrawer() {
  editingStyle.value = null
  showDrawer.value = true
}

function openEditDrawer(style: WritingStyle) {
  editingStyle.value = style
  showDrawer.value = true
}

function requestDelete(id: string) {
  pendingDeleteId.value = id
  showDeleteConfirm.value = true
}

function confirmDelete() {
  if (pendingDeleteId.value) {
    styleStore.deleteStyle(pendingDeleteId.value)
    pendingDeleteId.value = null
    toast.success('Style deleted')
  }
}

function formatSource(source: string): string {
  return source === 'ai-generated' ? 'AI Generated' : 'Manual'
}

function sourceVariant(source: string): 'accent' | 'default' {
  return source === 'ai-generated' ? 'accent' : 'default'
}
</script>

<template>
  <div class="app-page flex flex-col">
    <div class="app-toolbar">
      <div>
        <h1 class="app-toolbar-title">{{ ui.text('Writing Styles') }}</h1>
        <p class="app-toolbar-meta">{{ filteredStyles.length }} {{ ui.text('writing styles') }}</p>
      </div>
      <div class="flex items-center gap-2">
        <input
          ref="fileInput"
          type="file"
          accept=".json"
          class="hidden"
          @change="handleImport"
        />
        <BaseButton variant="secondary" size="sm" @click="triggerImport">
          <Upload :size="14" />
          <span>{{ ui.text('Import') }}</span>
        </BaseButton>
        <BaseButton variant="primary" size="sm" @click="openCreateDrawer">
          <Plus :size="14" />
          <span>{{ ui.text('Create Style') }}</span>
        </BaseButton>
      </div>
    </div>

    <div class="app-content">
      <div class="mx-auto max-w-5xl space-y-4">
        <div class="mb-4">
          <BaseInput
            v-model="searchQuery"
            placeholder="Search styles by name, description, or tags..."
          />
        </div>

        <BaseCard padding="md">
          <div class="flex items-center gap-3">
            <div class="app-icon-tile flex h-10 w-10 items-center justify-center">
              <BookOpen :size="18" class="text-text-muted" />
            </div>
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-2">
                <h3 class="text-sm font-semibold text-text-primary">{{ ui.text('Default (No Reference)') }}</h3>
                <BaseTag variant="default" size="sm">{{ ui.text('Built-in') }}</BaseTag>
              </div>
              <p class="text-xs text-text-secondary mt-0.5">
                {{ ui.text('The AI will infer an appropriate writing style from the genre, theme, and target reader.') }}
              </p>
            </div>
          </div>
        </BaseCard>

        <EmptyState
          v-if="!styleStore.styles.length && !searchQuery"
          :icon="Palette"
          :title="ui.text('No custom styles yet')"
          :description="ui.text('Create a writing style guide to give your story a consistent voice. You can write one manually or let AI analyze a reference text.')"
        >
          <template #action>
            <BaseButton variant="primary" size="sm" @click="openCreateDrawer">
              <Plus :size="14" />
              <span>{{ ui.text('Create Style') }}</span>
            </BaseButton>
          </template>
        </EmptyState>

        <EmptyState
          v-else-if="!filteredStyles.length && searchQuery"
          :icon="Palette"
          :title="ui.text('No matching styles')"
          :description="ui.text('Try a different search term.')"
        />

        <div v-else class="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <BaseCard
            v-for="style in filteredStyles"
            :key="style.id"
            padding="md"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-start gap-3 flex-1 min-w-0">
                <div class="w-10 h-10 rounded-lg bg-accent-subtle flex items-center justify-center shrink-0">
                  <FileText :size="18" class="text-accent" />
                </div>
                <div class="flex-1 min-w-0">
                  <div class="flex items-center gap-2 flex-wrap">
                    <h3 class="text-sm font-semibold text-text-primary">{{ style.name }}</h3>
                    <BaseTag :variant="sourceVariant(style.source)" size="sm">
                    {{ ui.text(formatSource(style.source)) }}
                    </BaseTag>
                  </div>
                  <p v-if="style.description" class="text-xs text-text-secondary mt-1">
                    {{ style.description }}
                  </p>
                  <div v-if="style.tags.length" class="flex flex-wrap gap-1.5 mt-2">
                    <BaseTag v-for="tag in style.tags" :key="tag" size="sm" variant="default">
                      {{ tag }}
                    </BaseTag>
                  </div>
                  <p class="text-meta text-text-muted mt-2">
                    {{ style.content.length }} {{ ui.text('characters') }} · {{ ui.text('Updated') }} {{ new Date(style.updatedAt).toLocaleDateString() }}
                  </p>
                </div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  class="app-icon-button"
                  :title="ui.text('Export Style')"
                  @click="exportStyle(style)"
                >
                  <Download :size="14" />
                </button>
                <button
                  class="app-icon-button"
                  :title="ui.text('Edit Style')"
                  @click="openEditDrawer(style)"
                >
                  <Pencil :size="14" />
                </button>
                <button
                  class="app-icon-button app-icon-button--danger"
                  :title="ui.text('Delete Style')"
                  @click="requestDelete(style.id)"
                >
                  <Trash2 :size="14" />
                </button>
              </div>
            </div>
          </BaseCard>
        </div>
      </div>
    </div>

    <StyleEditorDrawer v-model="showDrawer" :style="editingStyle" />

    <ConfirmDialog
      v-model="showDeleteConfirm"
      :title="ui.text('Delete Style')"
      :message="ui.text('This will permanently delete this writing style. Projects using it will fall back to the default style.')"
      :confirm-text="ui.text('Delete')"
      variant="danger"
      @confirm="confirmDelete"
    />
  </div>
</template>
