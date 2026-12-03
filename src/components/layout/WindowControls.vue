<script setup lang="ts">
import { Minus, Square, X } from 'lucide-vue-next'
import { translatePhrase } from '@/i18n'

const tr = translatePhrase

function minimize() {
  window.electronAPI?.window.minimize()
}

function maximize() {
  window.electronAPI?.window.maximize()
}

function close() {
  window.electronAPI?.window.close()
}
</script>

<template>
  <div class="no-drag flex items-center gap-0.5">
    <button class="app-icon-button" :aria-label="tr('Minimize')" @click="minimize">
      <Minus :size="16" />
    </button>
    <button class="app-icon-button" :aria-label="tr('Maximize')" @click="maximize">
      <Square :size="13" />
    </button>
    <button class="app-icon-button app-icon-button--danger" :aria-label="tr('Close')" @click="close">
      <X :size="16" />
    </button>
  </div>
</template>
