<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useToast } from '@/composables/useToast'
import { useWritingStyleLibrary } from '@/app'
import {
  useStyleGeneration,
  STYLE_GENERATION_MAX_RETRIES,
  STYLE_GENERATION_MAX_TOOL_ROUNDS,
} from '@/composables/useStyleGeneration'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseTag from '@/components/ui/BaseTag.vue'
import { X, Loader2, Tag, Sparkles } from 'lucide-vue-next'
import type { WritingStyle, WritingStyleSkill, WritingStyleSource } from '@/types/writingStyle'

const props = defineProps<{
  modelValue: boolean
  style: WritingStyle | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const ui = useUiStore()
const styleStore = useWritingStyleLibrary()
const toast = useToast()

function close() {
  emit('update:modelValue', false)
}

const editingId = computed(() => props.style?.id ?? null)

const form = reactive({
  name: '',
  description: '',
  content: '',
  tags: '',
  referenceText: '',
  source: 'manual' as WritingStyleSource,
  skill: undefined as WritingStyleSkill | undefined,
})

const showReferenceSection = ref(false)

const {
  isGenerating,
  generationPhase,
  generationStatus,
  generationCurrentTool,
  generationCurrentFields,
  generationAttempt,
  generationRound,
  generationEvents,
  generationAssistantText,
  generateFromReference,
  resetGenerationState,
} = useStyleGeneration(form)

watch(() => props.modelValue, (open) => {
  if (!open) return
  resetGenerationState()
  showReferenceSection.value = false
  if (props.style) {
    form.name = props.style.name
    form.description = props.style.description
    form.content = props.style.content
    form.tags = props.style.tags.join(', ')
    form.referenceText = ''
    form.source = props.style.source
    form.skill = props.style.skill
  } else {
    form.name = ''
    form.description = ''
    form.content = ''
    form.tags = ''
    form.referenceText = ''
    form.source = 'manual'
    form.skill = undefined
  }
})

function saveStyle() {
  if (!form.name.trim()) {
    toast.warning('Style name is required')
    return
  }

  const tags = form.tags
    .split(',')
    .map(t => t.trim())
    .filter(Boolean)

  if (editingId.value) {
    styleStore.updateStyle(editingId.value, {
      name: form.name.trim(),
      description: form.description.trim(),
      content: form.content,
      tags,
      source: form.source,
      skill: form.skill,
    })
    toast.success('Style updated')
  } else {
    styleStore.createStyle({
      name: form.name.trim(),
      description: form.description.trim(),
      content: form.content,
      source: form.source,
      tags,
      skill: form.skill,
    })
    toast.success('Style created')
  }

  emit('update:modelValue', false)
}
</script>

<template>
  <Transition name="backdrop">
    <div
      v-if="modelValue"
      class="fixed inset-0 z-[100] bg-black/60"
      @mousedown.self="close"
    >
      <Transition name="slide-right" appear>
        <div
          v-if="modelValue"
          class="app-drawer absolute right-0 top-0 flex h-full w-[min(520px,100vw)] flex-col"
        >
          <div class="app-drawer-header flex shrink-0 items-center justify-between">
            <h2 class="text-base font-semibold text-text-primary">
              {{ ui.text(editingId ? 'Edit Style' : 'Create Style') }}
            </h2>
            <button
              class="app-icon-button"
              @click="close"
            >
              <X :size="16" />
            </button>
          </div>

          <div class="app-drawer-body flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
            <div v-if="isGenerating || generationEvents.length" class="rounded-lg border border-accent/30 bg-accent-subtle/20 p-4 space-y-3">
              <div class="flex items-start gap-3">
                <div class="w-9 h-9 rounded-lg bg-surface-1 flex items-center justify-center shrink-0">
                  <Loader2 :size="16" class="text-accent animate-spin" />
                </div>
                <div class="flex-1 min-w-0">
                  <div class="flex items-center justify-between gap-2">
                    <p class="text-sm font-semibold text-text-primary">{{ generationPhase || 'Preparing analysis' }}</p>
                    <BaseTag variant="accent" size="sm">{{ ui.text('Live') }}</BaseTag>
                  </div>
                  <p class="text-xs text-text-secondary mt-1">
                    {{ generationStatus || 'Waiting for model response...' }}
                  </p>
                  <div class="flex flex-wrap gap-1.5 mt-2">
                    <BaseTag v-if="generationCurrentTool" size="sm" variant="default">Tool: {{ generationCurrentTool }}</BaseTag>
                    <BaseTag size="sm" variant="default">Attempt {{ generationAttempt }}/{{ STYLE_GENERATION_MAX_RETRIES + 1 }}</BaseTag>
                    <BaseTag size="sm" variant="default">Round {{ generationRound }}/{{ STYLE_GENERATION_MAX_TOOL_ROUNDS }}</BaseTag>
                  </div>
                </div>
              </div>

              <div class="grid grid-cols-3 gap-2 text-xs">
                <div class="app-subpanel min-w-0 px-2 py-2">
                  <div class="text-meta text-text-muted">{{ ui.text('Style Name') }}</div>
                  <div class="text-text-primary truncate">{{ form.name || '—' }}</div>
                </div>
                <div class="app-subpanel min-w-0 px-2 py-2">
                  <div class="text-meta text-text-muted">{{ ui.text('Tags') }}</div>
                  <div class="text-text-primary truncate">{{ form.tags || '—' }}</div>
                </div>
                <div class="app-subpanel min-w-0 px-2 py-2">
                  <div class="text-meta text-text-muted">{{ ui.text('Content') }}</div>
                  <div class="text-text-primary">{{ form.content.length }} chars</div>
                </div>
              </div>

              <div v-if="generationCurrentFields.length" class="flex flex-wrap gap-1.5">
                <BaseTag v-for="field in generationCurrentFields" :key="field" size="sm" variant="accent">{{ field }}</BaseTag>
              </div>

              <div v-if="generationAssistantText" class="app-subpanel max-h-28 overflow-y-auto whitespace-pre-wrap break-words px-3 py-2 text-[11px] leading-5 text-text-secondary">
                {{ generationAssistantText }}
              </div>

              <div v-if="generationEvents.length" class="space-y-1">
                <p class="text-meta font-medium uppercase tracking-wide text-text-muted">{{ ui.text('Recent updates') }}</p>
                <div class="max-h-28 overflow-y-auto space-y-1">
                  <p v-for="event in generationEvents" :key="event" class="text-meta text-text-secondary">{{ event }}</p>
                </div>
              </div>
            </div>

            <BaseInput
              v-model="form.name"
              label="Style Name"
              placeholder="e.g. Hemingway Minimalist"
            />

            <BaseInput
              v-model="form.description"
              label="Description"
              placeholder="Brief description of this writing style"
            />

            <BaseInput
              v-model="form.tags"
              label="Tags"
              placeholder="Comma-separated: literary, formal, concise"
              :icon="Tag"
            />

            <div v-if="form.skill" class="rounded-xl border border-surface-4 bg-surface-1 p-3">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-text-primary">{{ ui.text('Voice skill') }}</span>
                <span class="text-meta text-text-muted">{{ form.skill.rules.length }} {{ ui.text('rules') }}</span>
              </div>
              <p v-if="form.skill.whenToUse" class="mt-1.5 text-xs text-text-secondary">{{ form.skill.whenToUse }}</p>
              <p v-if="form.skill.signature" class="mt-1 text-meta text-text-muted">{{ form.skill.signature }}</p>
              <div v-if="form.skill.rules.length" class="mt-2 flex flex-wrap gap-1.5">
                <span v-for="rule in form.skill.rules.slice(0, 6)" :key="rule" class="rounded-full bg-surface-2 px-2 py-0.5 text-meta text-text-secondary">
                  {{ rule }}
                </span>
              </div>
            </div>

            <div class="flex-1 flex flex-col gap-2">
              <div class="flex items-center justify-between">
                <label class="text-xs font-medium text-text-secondary">{{ ui.text('Style Guide Content') }}</label>
                <span class="text-meta text-text-muted">{{ form.content.length }} {{ ui.text('chars') }}</span>
              </div>
              <textarea
                v-model="form.content"
                class="app-textarea min-h-[200px] flex-1 resize-y text-sm"
                placeholder="Write your style guide here in markdown...

Example:
## Tone & Voice
Write in a spare, direct style. Short sentences. Minimal adjectives.

## Dialogue
Natural, understated. Characters speak in fragments.

## Description
Focus on concrete sensory details. Avoid abstraction."
              />
            </div>

            <div class="app-subpanel overflow-hidden">
              <button
                class="w-full flex items-center justify-between px-4 py-3 text-left"
                @click="showReferenceSection = !showReferenceSection"
              >
                <div class="flex items-center gap-2">
                  <Sparkles :size="14" class="text-accent" />
                  <span class="text-sm font-medium text-text-primary">{{ ui.text('Analyze Reference Text') }}</span>
                </div>
                <span class="text-xs text-text-muted">
                  {{ ui.text(showReferenceSection ? 'Hide' : 'Show') }}
                </span>
              </button>

              <div v-if="showReferenceSection" class="px-4 pb-4 space-y-3">
                <p class="text-xs text-text-secondary">
                  {{ ui.text('Paste a sample. The AI turns it into a voice skill (when to use, signature, rules, anti-patterns, exemplars) plus a full style guide.') }}
                </p>
                <textarea
                  v-model="form.referenceText"
                  class="app-textarea h-40 resize-y text-sm"
                  placeholder="Paste reference text here..."
                />
                <BaseButton
                  variant="secondary"
                  size="sm"
                  :loading="isGenerating"
                  :disabled="!form.referenceText.trim()"
                  class="w-full"
                  @click="generateFromReference"
                >
                  <Sparkles :size="14" />
                  <span>{{ ui.text('Generate Style Guide') }}</span>
                </BaseButton>
              </div>
            </div>
          </div>

          <div class="app-drawer-footer flex shrink-0 justify-end gap-2">
            <BaseButton variant="ghost" size="sm" @click="close">{{ ui.text('Cancel') }}</BaseButton>
            <BaseButton
              variant="primary"
              size="sm"
              :disabled="isGenerating || !form.name.trim()"
              @click="saveStyle"
            >
              {{ ui.text(editingId ? 'Save Changes' : 'Create Style') }}
            </BaseButton>
          </div>
        </div>
      </Transition>
    </div>
  </Transition>
</template>
