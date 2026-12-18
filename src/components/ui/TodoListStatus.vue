<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, ChevronDown, ChevronRight, Circle, ListChecks, Loader2, Lock } from 'lucide-vue-next'
import { translatePhrase } from '@/i18n'
import type { AgentTodoItem } from '@/app'

const props = withDefaults(defineProps<{
  items: AgentTodoItem[]
  title?: string
  live?: boolean
}>(), {
  title: 'Todo List',
  live: false,
})

const tr = translatePhrase
const hasOpen = computed(() => props.items.some(item => item.status === 'todo' || item.status === 'in_progress'))
const open = ref(props.live || hasOpen.value)
const completed = computed(() => props.items.filter(item => item.status === 'done').length)

watch(() => props.live, live => {
  if (live) open.value = true
})

function statusIcon(status: AgentTodoItem['status']) {
  if (status === 'done') return Check
  if (status === 'in_progress') return Loader2
  if (status === 'blocked') return Lock
  return Circle
}

function itemClasses(status: AgentTodoItem['status']) {
  if (status === 'done') return 'text-success/80'
  if (status === 'in_progress') return 'text-accent'
  if (status === 'blocked') return 'text-warning/85'
  return 'text-text-muted/55'
}
</script>

<template>
  <div
    v-if="items.length"
    class="overflow-hidden rounded-ios border border-[var(--app-border-faint)] bg-surface-2/40"
  >
    <button
      type="button"
      class="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-surface-2/60"
      :aria-expanded="open"
      @click="open = !open"
    >
      <ListChecks :size="13" class="shrink-0 text-accent" />
      <span class="min-w-0 flex-1 truncate text-meta font-medium text-text-secondary">
        {{ tr(title) }}
      </span>
      <span class="shrink-0 text-[11px] tabular-nums text-text-muted">
        {{ completed }}/{{ items.length }}
      </span>
      <ChevronDown v-if="open" :size="12" class="shrink-0 text-text-muted" />
      <ChevronRight v-else :size="12" class="shrink-0 text-text-muted" />
    </button>

    <div v-if="open" class="custom-scrollbar max-h-[200px] space-y-1 overflow-y-auto border-t border-[var(--app-border-hairline)] px-3 py-2">
      <div
        v-for="item in items"
        :key="item.id"
        class="flex items-start gap-2 py-0.5"
      >
        <component
          :is="statusIcon(item.status)"
          :size="12"
          class="mt-[3px] shrink-0"
          :class="[itemClasses(item.status), item.status === 'in_progress' ? 'animate-spin' : '']"
        />
        <div class="min-w-0 flex-1">
          <p
            class="text-meta leading-snug"
            :class="item.status === 'done'
              ? 'text-text-muted line-through'
              : item.status === 'in_progress'
                ? 'font-medium text-text-primary'
                : 'text-text-secondary'"
          >
            {{ item.title }}
          </p>
          <p
            v-if="item.notes"
            class="mt-0.5 text-[11px] leading-snug text-text-muted"
          >
            {{ item.notes }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>
