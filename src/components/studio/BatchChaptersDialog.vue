<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, Play, Square } from 'lucide-vue-next'
import BaseDialog from '@/components/ui/BaseDialog.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseSegmented from '@/components/ui/BaseSegmented.vue'
import { useStoryEngine, useStoryProject, useStudioActions } from '@/app'
import { useToast } from '@/composables/useToast'
import { formatChapterLabel, translatePhrase } from '@/i18n'
import type { Chapter } from '@/types/chapter'

type BatchScope = 'unfinished' | 'all' | 'selected'
type BatchStep = 'plan' | 'write' | 'proofread' | 'polish' | 'humanize' | 'sync' | 'summary'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const tr = translatePhrase
const projectStore = useStoryProject()
const actions = useStudioActions()
const engine = useStoryEngine()
const toast = useToast()

const open = computed({
  get: () => props.modelValue,
  set: value => {
    if (!running.value) emit('update:modelValue', value)
  },
})

const scope = ref<BatchScope>('unfinished')
const selectedIds = ref<string[]>([])
const steps = ref<BatchStep[]>(['plan', 'write', 'proofread', 'polish'])
const running = ref(false)
const cancelled = ref(false)
const progressLabel = ref('')
const progressIndex = ref(0)
const progressTotal = ref(0)

const chapters = computed(() =>
  [...(projectStore.activeProject?.chapters ?? [])].sort((a, b) => a.index - b.index),
)

watch(() => props.modelValue, visible => {
  if (visible && !selectedIds.value.length) {
    selectedIds.value = chapters.value.filter(c => !c.content?.trim()).map(c => c.id)
  }
})

const scopeOptions = computed(() => [
  { label: tr('Unfinished'), value: 'unfinished' },
  { label: tr('All'), value: 'all' },
  { label: tr('Selected'), value: 'selected' },
])

const stepOptions: Array<{ key: BatchStep; label: string }> = [
  { key: 'plan', label: 'Plan' },
  { key: 'write', label: 'Write' },
  { key: 'proofread', label: 'Proofread' },
  { key: 'polish', label: 'Polish' },
  { key: 'humanize', label: 'De-AI' },
  { key: 'sync', label: 'Sync elements' },
  { key: 'summary', label: 'Summary' },
]

const targetChapters = computed<Chapter[]>(() => {
  if (scope.value === 'all') return chapters.value
  if (scope.value === 'selected') return chapters.value.filter(c => selectedIds.value.includes(c.id))
  return chapters.value.filter(c => !c.content?.trim() || (c.status !== 'polished' && c.status !== 'proofread'))
})

function toggleStep(step: BatchStep) {
  if (running.value) return
  if (steps.value.includes(step)) {
    steps.value = steps.value.filter(item => item !== step)
  } else {
    steps.value = stepOptions.map(item => item.key).filter(item => item === step || steps.value.includes(item))
  }
}

function toggleChapter(id: string) {
  if (running.value) return
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter(item => item !== id)
  } else {
    selectedIds.value = [...selectedIds.value, id]
  }
}

async function runStep(chapterId: string, step: BatchStep) {
  const project = projectStore.activeProject
  if (!project) throw new Error('No active project.')

  if (step === 'plan') {
    const draft = await actions.proposeChapterPlan({ chapterId })
    await actions.applyChapterPlan(chapterId, draft)
    return
  }
  if (step === 'write') {
    await engine.writeChapterDraft(project.id, chapterId)
    return
  }
  if (step === 'proofread') {
    await actions.proofreadChapter(chapterId)
    return
  }
  if (step === 'polish') {
    const current = projectStore.activeProject?.chapters.find(c => c.id === chapterId)
    if (!current?.content?.trim()) return
    await engine.polishChapter(project.id, chapterId, current.proofreadingIssues)
    return
  }
  if (step === 'humanize') {
    const current = projectStore.activeProject?.chapters.find(c => c.id === chapterId)
    if (!current?.content?.trim()) return
    const { text } = await actions.humanizeChapter(chapterId)
    if (!text.trim()) return
    const nextChapters = (projectStore.activeProject?.chapters ?? []).map(item =>
      item.id === chapterId ? { ...item, content: text, updatedAt: new Date().toISOString() } : item,
    )
    await projectStore.updateProject(project.id, { chapters: nextChapters })
    return
  }
  if (step === 'sync') {
    const current = projectStore.activeProject?.chapters.find(c => c.id === chapterId)
    if (!current?.content?.trim()) return
    const proposals = await actions.proposeElementStates(chapterId)
    if (proposals.length) await actions.applyElementProposals(proposals)
    return
  }
  if (step === 'summary') {
    const current = projectStore.activeProject?.chapters.find(c => c.id === chapterId)
    if (!current?.content?.trim()) return
    const summary = await actions.askCopilot(
      'Summarize this chapter in two sentences. Return only the summary.',
      { chapterId },
    )
    if (!summary.trim()) return
    const nextChapters = (projectStore.activeProject?.chapters ?? []).map(item =>
      item.id === chapterId ? { ...item, summary: summary.trim() } : item,
    )
    await projectStore.updateProject(project.id, { chapters: nextChapters })
  }
}

async function startBatch() {
  if (running.value) return
  const list = targetChapters.value
  if (!list.length) {
    toast.info(tr('No chapters matched'))
    return
  }
  if (!steps.value.length) return

  running.value = true
  cancelled.value = false
  progressTotal.value = list.length * steps.value.length
  progressIndex.value = 0

  try {
    for (const chapter of list) {
      for (const step of steps.value) {
        if (cancelled.value) break
        const stepLabel = stepOptions.find(item => item.key === step)?.label ?? step
        progressLabel.value = `${formatChapterLabel(chapter.index)} · ${tr(stepLabel)}`
        await runStep(chapter.id, step)
        progressIndex.value += 1
      }
      if (cancelled.value) break
    }
    toast.success(cancelled.value ? tr('Batch cancelled') : tr('Batch finished'))
    if (!cancelled.value) emit('update:modelValue', false)
  } catch (error: any) {
    toast.error(error?.message || 'Batch run failed')
  } finally {
    running.value = false
    progressLabel.value = ''
  }
}

function stopBatch() {
  cancelled.value = true
  engine.cancel()
}
</script>

<template>
  <BaseDialog v-model="open" :title="tr('Batch chapters')" width="520px" :closable="!running">
    <div class="space-y-4">
      <div class="space-y-2">
        <p class="text-meta font-medium text-text-muted">{{ tr('Target chapters') }}</p>
        <BaseSegmented v-model="scope" :options="scopeOptions" />
        <div v-if="scope === 'selected'" class="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pt-1">
          <button
            v-for="chapter in chapters"
            :key="chapter.id"
            type="button"
            class="capsule h-8 gap-1 px-3 text-meta"
            :class="selectedIds.includes(chapter.id) ? 'bg-accent-subtle text-accent' : 'bg-surface-2'"
            @click="toggleChapter(chapter.id)"
          >
            <span>{{ chapter.index + 1 }}. {{ chapter.title }}</span>
          </button>
        </div>
        <p class="text-meta text-text-muted">
          {{ targetChapters.length }} {{ tr('chapters') }}
        </p>
      </div>

      <div class="space-y-2">
        <p class="text-meta font-medium text-text-muted">{{ tr('Steps to run') }}</p>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="step in stepOptions"
            :key="step.key"
            type="button"
            class="capsule h-9 gap-1.5 px-3 text-meta"
            :class="steps.includes(step.key) ? 'bg-accent-subtle text-accent' : 'bg-surface-2'"
            :disabled="running"
            @click="toggleStep(step.key)"
          >
            <Check v-if="steps.includes(step.key)" :size="13" />
            <span>{{ tr(step.label) }}</span>
          </button>
        </div>
      </div>

      <div v-if="running" class="space-y-1.5 rounded-ios bg-surface-2 p-3">
        <div class="flex items-center justify-between text-meta">
          <span class="truncate text-text-primary">{{ progressLabel }}</span>
          <span class="shrink-0 text-text-muted">{{ progressIndex }}/{{ progressTotal }}</span>
        </div>
        <div class="h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div
            class="h-full rounded-full bg-accent transition-[width] duration-200"
            :style="{ width: `${progressTotal ? Math.round((progressIndex / progressTotal) * 100) : 0}%` }"
          />
        </div>
      </div>
    </div>

    <template #footer>
      <div class="flex justify-end gap-2">
        <BaseButton v-if="!running" variant="ghost" size="sm" @click="open = false">
          {{ tr('Cancel') }}
        </BaseButton>
        <BaseButton v-if="running" variant="danger" size="sm" @click="stopBatch">
          <Square :size="13" />
          <span>{{ tr('Stop') }}</span>
        </BaseButton>
        <BaseButton
          v-else
          variant="primary"
          size="sm"
          :disabled="!targetChapters.length || !steps.length"
          @click="startBatch"
        >
          <Play :size="13" />
          <span>{{ tr('Run batch') }}</span>
        </BaseButton>
      </div>
    </template>
  </BaseDialog>
</template>
