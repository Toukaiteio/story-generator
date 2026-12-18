<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { FolderOpen } from 'lucide-vue-next'
import BaseDialog from '@/components/ui/BaseDialog.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import { useWorkspaceUi } from '@/app'
import { useStorageStatus } from '@/composables/useStorageStatus'
import { isIosOrIpadOs } from '@/composables/usePwa'
import { translatePhrase } from '@/i18n'

const tr = translatePhrase
const ui = useWorkspaceUi()
const storage = useStorageStatus()
const isAppleMobile = isIosOrIpadOs()

onMounted(() => {
  void storage.ensureInitialized()
})

const showIosNotice = computed(() =>
  storage.initialized.value
  && isAppleMobile
  && !storage.canPickDirectory.value
  && !ui.storagePromptDismissed
  && !ui.settingsOpen,
)

const showFolderPrompt = computed(() =>
  storage.initialized.value
  && storage.canPickDirectory.value
  && storage.mode.value !== 'local-folder'
  && !storage.needsReconnect.value
  && !ui.storagePromptDismissed
  && !ui.settingsOpen,
)

const open = computed(() => showIosNotice.value || showFolderPrompt.value)

function dismiss() {
  ui.storagePromptDismissed = true
}

async function chooseFolder() {
  const linked = await storage.linkFolder()
  if (linked) ui.storagePromptDismissed = true
}
</script>

<template>
  <BaseDialog
    :model-value="open"
    :title="showIosNotice ? tr('Limited support on iOS & iPadOS') : tr('Choose a save folder')"
    width="460px"
    @update:model-value="value => { if (!value) dismiss() }"
  >
    <div v-if="showIosNotice" class="space-y-2">
      <p class="text-sm font-medium text-text-primary">
        {{ tr('iOS and iPadOS browsers do not support linking a local folder, so some desktop features may be limited.') }}
      </p>
      <p class="text-xs leading-relaxed text-text-secondary">
        {{ tr('Your stories and settings still save in browser storage. Export a ZIP backup in Settings regularly, or use a desktop browser for full disk sync.') }}
      </p>
    </div>

    <div v-else class="space-y-2">
      <p class="text-sm font-medium text-text-primary">
        {{ tr('Stories, chapters, and settings are currently saved only in this browser.') }}
      </p>
      <p class="text-xs leading-relaxed text-text-secondary">
        {{ tr('Link a local folder so your work syncs directly to disk. You can change or set this anytime in Settings.') }}
      </p>
    </div>

    <template #footer>
      <div v-if="showIosNotice" class="flex items-center justify-end">
        <BaseButton variant="primary" size="sm" @click="dismiss">
          <span>{{ tr('Got it') }}</span>
        </BaseButton>
      </div>
      <div v-else class="flex items-center justify-end gap-2">
        <BaseButton variant="ghost" size="sm" @click="dismiss">
          <span>{{ tr('Use browser storage') }}</span>
        </BaseButton>
        <BaseButton variant="primary" size="sm" :loading="storage.syncing.value" @click="chooseFolder">
          <FolderOpen :size="14" />
          <span>{{ tr('Choose folder') }}</span>
        </BaseButton>
      </div>
    </template>
  </BaseDialog>
</template>
