<script setup lang="ts">
import { computed } from 'vue'

type StructureBlock =
  | { type: 'scene'; text: string }
  | { type: 'beat'; text: string }
  | { type: 'item'; label: string; text: string }
  | { type: 'line'; text: string }

const props = defineProps<{ source: string }>()

const blocks = computed<StructureBlock[]>(() => {
  const out: StructureBlock[] = []
  for (const raw of (props.source || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('## ')) {
      out.push({ type: 'beat', text: line.slice(3).trim() })
      continue
    }
    if (line.startsWith('# ')) {
      out.push({ type: 'scene', text: line.slice(2).trim() })
      continue
    }
    if (line.startsWith('- ')) {
      const body = line.slice(2).trim()
      const match = body.match(/^([^：:]{1,6})[：:]\s*(.+)$/)
      if (match) {
        out.push({ type: 'item', label: match[1].trim(), text: match[2].trim() })
      } else {
        out.push({ type: 'line', text: body })
      }
      continue
    }
    const metaMatch = line.match(/^([^：:]{1,6})[：:]\s*(.+)$/)
    if (metaMatch) {
      out.push({ type: 'item', label: metaMatch[1].trim(), text: metaMatch[2].trim() })
      continue
    }
    out.push({ type: 'line', text: line })
  }
  return out
})
</script>

<template>
  <div class="space-y-2">
    <template v-for="(block, index) in blocks" :key="index">
      <h3
        v-if="block.type === 'scene'"
        class="border-b border-[var(--app-border-hairline)] pb-1.5 pt-3 text-caption font-semibold text-text-primary first:pt-0"
      >
        {{ block.text }}
      </h3>
      <h4
        v-else-if="block.type === 'beat'"
        class="pt-2 text-meta font-semibold text-accent"
      >
        {{ block.text }}
      </h4>
      <div
        v-else-if="block.type === 'item'"
        class="flex items-start gap-2 pl-0.5 text-caption leading-relaxed"
      >
        <span class="mt-0.5 shrink-0 rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium leading-none text-text-secondary">
          {{ block.label }}
        </span>
        <span class="min-w-0 flex-1 break-words text-text-primary">{{ block.text }}</span>
      </div>
      <p v-else class="break-words text-caption leading-relaxed text-text-secondary">
        {{ block.text }}
      </p>
    </template>
  </div>
</template>
