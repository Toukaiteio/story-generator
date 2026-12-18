<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AlertTriangle, Check, ChevronDown, ChevronRight, X } from 'lucide-vue-next'
import type { MergedChangeItem } from './changeGroups'
import { translatePhrase } from '@/i18n'

const props = defineProps<{
  item: MergedChangeItem
}>()

const emit = defineEmits<{
  accept: [id: string]
  decline: [id: string]
}>()

const tr = translatePhrase
const expanded = ref(props.item.status === 'pending' || props.item.status === 'failed')
const revisionIndex = ref<number | 'net'>('net')

watch(() => props.item.status, status => {
  if (status === 'pending' || status === 'failed') expanded.value = true
  else if (status === 'accepted' || status === 'declined') expanded.value = false
})

watch(() => props.item.revisions.length, () => {
  revisionIndex.value = 'net'
})

const activeRevision = computed(() => {
  if (revisionIndex.value === 'net') return null
  return props.item.revisions[revisionIndex.value] ?? null
})

const activeDiff = computed(() => activeRevision.value?.diff ?? props.item.diff)
const activeError = computed(() => activeRevision.value?.error ?? props.item.error)
const activePendingId = computed(() => {
  if (activeRevision.value) {
    return activeRevision.value.status === 'pending' ? activeRevision.value.id : null
  }
  return props.item.pendingId
})
</script>

<template>
  <div class="min-w-0">
    <div
      class="group flex h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded-ios px-2 transition-colors hover:bg-surface-1"
      :class="expanded ? 'bg-surface-1/80' : ''"
      :title="props.item.subtitle ? `${props.item.title} · ${props.item.subtitle}` : props.item.title"
      @click="expanded = !expanded"
    >
      <AlertTriangle v-if="props.item.status === 'failed'" :size="12" class="shrink-0 text-danger" />
      <span
        v-else
        class="h-1.5 w-1.5 shrink-0 rounded-full"
        :class="props.item.status === 'accepted'
          ? 'bg-success'
          : props.item.status === 'declined'
            ? 'bg-danger/60'
            : 'bg-accent'"
      />

      <span class="min-w-0 flex-1 truncate text-meta">
        <span class="font-medium text-text-primary">{{ props.item.title }}</span>
        <span v-if="props.item.subtitle" class="ml-1.5 text-text-muted">{{ props.item.subtitle }}</span>
      </span>

      <span
        v-if="props.item.revisions.length > 1"
        class="shrink-0 text-[11px] tabular-nums text-text-muted"
      >×{{ props.item.revisions.length }}</span>

      <span class="flex shrink-0 items-center gap-1 text-[11px] tabular-nums">
        <span v-if="props.item.addedChars" class="text-success">+{{ props.item.addedChars }}</span>
        <span v-if="props.item.removedChars" class="text-danger">-{{ props.item.removedChars }}</span>
      </span>

      <div v-if="props.item.pendingId" class="flex shrink-0 items-center gap-0.5" @click.stop>
        <button
          type="button"
          class="flex h-5 w-5 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-danger-subtle hover:text-danger"
          :aria-label="tr('Decline')"
          :title="tr('Decline')"
          @click="emit('decline', props.item.pendingId)"
        >
          <X :size="11" />
        </button>
        <button
          type="button"
          class="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-text-inverse transition-colors hover:bg-accent-hover"
          :aria-label="tr('Accept')"
          :title="tr('Accept')"
          @click="emit('accept', props.item.pendingId)"
        >
          <Check :size="11" />
        </button>
      </div>

      <ChevronDown v-if="expanded" :size="12" class="shrink-0 text-text-muted" />
      <ChevronRight v-else :size="12" class="shrink-0 text-text-muted opacity-0 transition-opacity group-hover:opacity-100" />
    </div>

    <div v-if="expanded" class="mb-1.5 ml-3 mt-0.5 border-l-2 border-line pl-2.5">
      <div v-if="props.item.revisions.length > 1" class="mb-1 flex flex-wrap items-center gap-1">
        <button
          type="button"
          class="rounded-full px-1.5 py-0.5 text-[10px] font-medium transition-colors"
          :class="revisionIndex === 'net' ? 'bg-surface-1 text-text-primary shadow-ios-pill' : 'text-text-muted hover:text-text-primary'"
          @click="revisionIndex = 'net'"
        >
          ×{{ props.item.revisions.length }}
        </button>
        <button
          v-for="(rev, idx) in props.item.revisions"
          :key="rev.id"
          type="button"
          class="rounded-full px-1.5 py-0.5 text-[10px] tabular-nums transition-colors"
          :class="revisionIndex === idx ? 'bg-surface-1 text-text-primary shadow-ios-pill' : 'text-text-muted hover:text-text-primary'"
          @click="revisionIndex = idx"
        >
          #{{ idx + 1 }}
        </button>
      </div>

      <p v-if="activeError" class="mb-1 whitespace-pre-wrap break-words rounded bg-danger-subtle/40 px-2 py-1 text-[11px] leading-snug text-danger">
        {{ activeError }}
      </p>

      <div class="custom-scrollbar max-h-[200px] overflow-y-auto rounded bg-surface-1/70 px-2 py-1.5 font-mono text-[11px] leading-relaxed">
        <span v-if="!activeDiff.hasChanges" class="text-text-muted">{{ tr('No text changes') }}</span>
        <template v-else>
          <span
            v-for="(segment, index) in activeDiff.segments"
            :key="index"
            :class="segment.type === 'remove'
              ? 'bg-danger-subtle/60 text-danger'
              : segment.type === 'add'
                ? 'bg-success-subtle/60 text-success'
                : 'text-text-secondary'"
          >{{ segment.text }}</span>
        </template>
      </div>

      <div v-if="activePendingId" class="mt-1.5 flex items-center justify-end gap-1.5">
        <button
          type="button"
          class="inline-flex h-6 items-center gap-1 rounded-full border border-line bg-surface-1 px-2.5 text-[11px] font-medium text-text-secondary hover:text-text-primary"
          @click="emit('decline', activePendingId)"
        >
          <X :size="11" />{{ tr('Decline') }}
        </button>
        <button
          type="button"
          class="app-key-action h-6 gap-1 px-2.5 text-[11px]"
          @click="emit('accept', activePendingId)"
        >
          <Check :size="11" />{{ tr('Accept') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.custom-scrollbar::-webkit-scrollbar {
  width: 4px;
}

.custom-scrollbar::-webkit-scrollbar-thumb {
  background: var(--app-scrollbar);
  border-radius: 999px;
}
</style>
