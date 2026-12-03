<script setup lang="ts">
import { useUiStore } from '@/stores/ui'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import { FileText } from 'lucide-vue-next'
import type { KnowledgeBaseFormState } from '@/composables/useKnowledgeBaseForm'

defineProps<{
  modelValue: boolean
  title: string
  confirmText: string
  form: KnowledgeBaseFormState
}>()

defineEmits<{
  'update:modelValue': [value: boolean]
  save: []
}>()

const ui = useUiStore()
</script>

<template>
  <Transition name="backdrop">
    <div
      v-if="modelValue"
      class="fixed inset-0 z-[120] bg-black/60"
      @mousedown.self="$emit('update:modelValue', false)"
    >
      <Transition name="slide-right" appear>
        <div
          v-if="modelValue"
          class="app-drawer absolute right-0 top-0 flex h-full w-[min(460px,100vw)] flex-col"
        >
          <div class="app-drawer-header flex shrink-0 items-center justify-between">
            <h2 class="text-base font-semibold text-text-primary">{{ title }}</h2>
            <button
              class="app-icon-button"
              @click="$emit('update:modelValue', false)"
            >
              <FileText :size="16" />
            </button>
          </div>
          <div class="app-drawer-body flex flex-1 flex-col gap-4 overflow-y-auto">
            <BaseInput v-model="form.name" label="Base Name" placeholder="e.g., Worldbuilding Notes" />
            <BaseTextarea
              v-model="form.description"
              label="Description"
              placeholder="Describe what this knowledge base contains..."
              :rows="10"
              :auto-resize="true"
            />
          </div>
          <div class="app-drawer-footer flex shrink-0 justify-end gap-2">
            <BaseButton variant="ghost" size="sm" @click="$emit('update:modelValue', false)">{{ ui.text('Cancel') }}</BaseButton>
            <BaseButton variant="primary" size="sm" @click="$emit('save')">
              {{ confirmText }}
            </BaseButton>
          </div>
        </div>
      </Transition>
    </div>
  </Transition>
</template>
