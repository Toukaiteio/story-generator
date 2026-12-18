<script setup lang="ts">
import { Download, FolderSync, RefreshCw, WifiOff } from 'lucide-vue-next'
import { usePwa } from '@/composables/usePwa'
import { useStorageStatus } from '@/composables/useStorageStatus'
import { translatePhrase } from '@/i18n'

const tr = translatePhrase
const pwa = usePwa()
const storage = useStorageStatus()
</script>

<template>
  <div class="no-drag flex shrink-0 items-center gap-1.5">
    <span
      v-if="!pwa.isOnline.value"
      class="inline-flex h-7 items-center gap-1 rounded-full bg-surface-2 px-2.5 text-2xs font-medium text-text-muted"
      :title="tr('Offline')"
    >
      <WifiOff :size="12" />
      <span class="hidden sm:inline">{{ tr('Offline') }}</span>
    </span>

    <button
      v-if="storage.needsReconnect.value"
      type="button"
      class="inline-flex h-8 items-center gap-1.5 rounded-full bg-warning-subtle px-2.5 text-meta font-medium text-warning transition-colors hover:opacity-90"
      :title="tr('Reconnect folder')"
      @click="storage.reconnectFolder()"
    >
      <FolderSync :size="14" />
      <span class="hidden sm:inline">{{ tr('Reconnect folder') }}</span>
    </button>

    <button
      v-if="pwa.updateAvailable.value"
      type="button"
      class="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent-subtle px-2.5 text-meta font-medium text-accent transition-colors hover:opacity-90"
      :title="tr('Update now')"
      @click="pwa.applyUpdate()"
    >
      <RefreshCw :size="13" />
      <span class="hidden sm:inline">{{ tr('Update') }}</span>
    </button>

    <button
      v-else-if="pwa.canInstall.value"
      type="button"
      class="inline-flex h-8 items-center gap-1.5 rounded-full bg-surface-2 px-2.5 text-meta font-medium text-text-primary transition-colors hover:bg-surface-3"
      :title="tr('Install app')"
      @click="pwa.installApp()"
    >
      <Download :size="13" />
      <span class="hidden sm:inline">{{ tr('Install') }}</span>
    </button>
  </div>
</template>
