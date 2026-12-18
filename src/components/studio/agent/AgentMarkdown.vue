<script setup lang="ts">
import { computed } from 'vue'
import { detectMarkdown, markdownToHtml } from '@/app'

const props = defineProps<{ text: string }>()

const markdown = computed(() =>
  detectMarkdown(props.text) || /(\*\*|__)[^\n]+(\*\*|__)|`[^`\n]+`/.test(props.text),
)
const html = computed(() => markdown.value ? markdownToHtml(props.text) : '')
</script>

<template>
  <div v-if="markdown" class="agent-markdown text-body leading-relaxed text-text-primary" v-html="html" />
  <div v-else class="whitespace-pre-wrap text-body leading-relaxed text-text-primary">{{ props.text }}</div>
</template>

<style scoped>
.agent-markdown {
  overflow-wrap: anywhere;
}

.agent-markdown :deep(> :first-child) {
  margin-top: 0;
}

.agent-markdown :deep(> :last-child) {
  margin-bottom: 0;
}

.agent-markdown :deep(p) {
  margin: 0 0 0.6em;
}

.agent-markdown :deep(h1),
.agent-markdown :deep(h2),
.agent-markdown :deep(h3),
.agent-markdown :deep(h4),
.agent-markdown :deep(h5),
.agent-markdown :deep(h6) {
  margin: 0.9em 0 0.4em;
  font-weight: 600;
  line-height: 1.4;
}

.agent-markdown :deep(h1) { font-size: 1.25em; }
.agent-markdown :deep(h2) { font-size: 1.15em; }
.agent-markdown :deep(h3) { font-size: 1.05em; }

.agent-markdown :deep(strong) {
  font-weight: 600;
}

.agent-markdown :deep(ul),
.agent-markdown :deep(ol) {
  margin: 0.35em 0 0.6em;
  padding-left: 1.3em;
}

.agent-markdown :deep(ul) {
  list-style: disc;
}

.agent-markdown :deep(ol) {
  list-style: decimal;
}

.agent-markdown :deep(li) {
  margin: 0.15em 0;
}

.agent-markdown :deep(li > p) {
  margin: 0;
}

.agent-markdown :deep(code) {
  border-radius: 4px;
  background: rgb(var(--color-surface-2));
  padding: 0.1em 0.35em;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.9em;
}

.agent-markdown :deep(pre) {
  margin: 0.5em 0 0.7em;
  overflow-x: auto;
  border-radius: 10px;
  background: rgb(var(--color-surface-2));
  padding: 0.7em 0.85em;
}

.agent-markdown :deep(pre code) {
  background: transparent;
  padding: 0;
  font-size: 0.85em;
}

.agent-markdown :deep(blockquote) {
  margin: 0.5em 0 0.7em;
  border-left: 3px solid rgb(var(--color-line));
  padding-left: 0.8em;
  color: rgb(var(--color-text-secondary));
}

.agent-markdown :deep(a) {
  color: rgb(var(--color-accent));
  text-decoration: underline;
  text-underline-offset: 2px;
}

.agent-markdown :deep(hr) {
  margin: 0.9em 0;
  border: 0;
  border-top: 1px solid rgb(var(--color-line));
}

.agent-markdown :deep(table) {
  margin: 0.5em 0 0.7em;
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.agent-markdown :deep(th),
.agent-markdown :deep(td) {
  border: 1px solid rgb(var(--color-line));
  padding: 0.35em 0.55em;
  text-align: left;
  vertical-align: top;
}

.agent-markdown :deep(th) {
  background: rgb(var(--color-surface-2));
  font-weight: 600;
}
</style>
