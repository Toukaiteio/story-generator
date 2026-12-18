<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  FolderOpen,
  FolderSync,
  Globe,
  RefreshCw,
  Smartphone,
  Sun,
  Unlink,
  Upload,
  Wrench,
} from 'lucide-vue-next'
import BaseDrawer from '@/components/ui/BaseDrawer.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import { useModelCatalog } from '@/app'
import { useUiStore } from '@/stores/ui'
import { useToast } from '@/composables/useToast'
import { useStorageStatus } from '@/composables/useStorageStatus'
import { usePwa } from '@/composables/usePwa'
import { APP_VERSION } from '@/constants/version'
import { translatePhrase } from '@/i18n'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const tr = translatePhrase
const ui = useUiStore()
const catalog = useModelCatalog()
const toast = useToast()
const storage = useStorageStatus()
const pwa = usePwa()

const backupInputRef = ref<HTMLInputElement | null>(null)
const advancedOpen = ref(false)

const open = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

const toolRoundPresets = [8, 16, 24, 32]
const rewindPresets = [0, 1, 3, 5]
const inlineOutputPresets = [
  { label: '8K', value: 8192 },
  { label: '16K', value: 16384 },
  { label: '32K', value: 32768 },
  { label: '64K', value: 64000 },
]
const chapterWordsPresets = [
  { label: '1K', value: 1000 },
  { label: '2K', value: 2000 },
  { label: '3K', value: 3000 },
  { label: '5K', value: 5000 },
]
const inlineContextPresets = [
  { label: '32K', value: 32768 },
  { label: '64K', value: 65536 },
  { label: '128K', value: 128000 },
  { label: '200K', value: 200000 },
]
const severityOptions = [
  { label: tr('Low'), value: 'low' },
  { label: tr('Medium'), value: 'medium' },
  { label: tr('High'), value: 'high' },
]

const promptDraft = ref(ui.customSystemPrompt)
const languages = [
  { label: '中文', value: 'zh' },
  { label: 'English', value: 'en' },
]
const indentOptions = [
  { label: tr('On'), value: 'on' },
  { label: tr('Off'), value: 'off' },
]
const themeOptions = [
  { label: tr('System'), value: 'system' },
  { label: tr('Light'), value: 'light' },
  { label: tr('Dark'), value: 'dark' },
]

function setLanguage(value: string) {
  ui.setLanguage(value as 'en' | 'zh')
}

async function checkUpdates() {
  const found = await pwa.checkForUpdates()
  if (found) {
    toast.success(tr('Update ready'))
  } else {
    toast.info(tr('Up to date'))
  }
}

async function handleBackupInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  input.value = ''
  await storage.importBackupFile(file)
}

function savePrompt() {
  ui.setCustomSystemPrompt(promptDraft.value)
  toast.success('Prompt prefix saved')
}
</script>

<template>
  <BaseDrawer v-model="open" :title="tr('Settings')" width="480px" flush>
    <div class="space-y-4 bg-surface-0 px-4 py-4">
      <div class="divide-y divide-line/60 overflow-hidden rounded-xl border border-line bg-surface-1">
        <div class="flex items-center justify-between gap-3 px-3.5 py-3">
          <span class="flex items-center gap-2 text-caption font-medium text-text-primary">
            <Globe :size="15" class="text-text-muted" />
            {{ tr('Language') }}
          </span>
          <div class="inline-flex items-center gap-0.5 rounded-lg bg-surface-2/70 p-0.5">
            <button
              v-for="item in languages"
              :key="item.value"
              type="button"
              class="h-7 rounded-md px-2.5 text-meta font-medium transition-colors"
              :class="ui.language === item.value ? 'bg-surface-1 text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'"
              @click="setLanguage(item.value)"
            >
              {{ item.label }}
            </button>
          </div>
        </div>

        <div class="flex items-center justify-between gap-3 px-3.5 py-3">
          <span class="flex items-center gap-2 text-caption font-medium text-text-primary">
            <Sun :size="15" class="text-text-muted" />
            {{ tr('Theme') }}
          </span>
          <div class="inline-flex items-center gap-0.5 rounded-lg bg-surface-2/70 p-0.5">
            <button
              v-for="item in themeOptions"
              :key="item.value"
              type="button"
              class="h-7 rounded-md px-2.5 text-meta font-medium transition-colors"
              :class="ui.theme === item.value ? 'bg-surface-1 text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'"
              @click="ui.setTheme(item.value as 'system' | 'light' | 'dark')"
            >
              {{ item.label }}
            </button>
          </div>
        </div>

        <div class="flex items-center justify-between gap-3 px-3.5 py-3">
          <span class="text-caption font-medium text-text-primary">{{ tr('Auto first-line indent') }}</span>
          <div class="inline-flex items-center gap-0.5 rounded-lg bg-surface-2/70 p-0.5">
            <button
              v-for="item in indentOptions"
              :key="item.value"
              type="button"
              class="h-7 rounded-md px-2.5 text-meta font-medium transition-colors"
              :class="(ui.autoParagraphIndent ? 'on' : 'off') === item.value ? 'bg-surface-1 text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'"
              @click="ui.setAutoParagraphIndent(item.value === 'on')"
            >
              {{ item.label }}
            </button>
          </div>
        </div>
      </div>

      <section class="overflow-hidden rounded-xl border border-line bg-surface-1">
        <div class="flex items-center gap-2 border-b border-line/60 bg-surface-2/30 px-3.5 py-2">
          <Database :size="14" class="text-text-muted" />
          <span class="text-meta font-medium text-text-secondary">{{ tr('Data & Storage') }}</span>
        </div>
        <div class="space-y-3 p-3.5">
          <p class="truncate text-caption font-medium text-text-primary">{{ storage.modeLabel.value }}</p>

          <div v-if="storage.needsReconnect.value || storage.canPickDirectory.value || storage.mode.value === 'local-folder'" class="flex flex-wrap gap-1.5">
            <BaseButton
              v-if="storage.needsReconnect.value"
              variant="primary"
              size="sm"
              @click="storage.reconnectFolder()"
            >
              <FolderSync :size="14" />
              <span>{{ tr('Reconnect folder') }}</span>
            </BaseButton>

            <BaseButton
              v-if="storage.canPickDirectory.value"
              variant="secondary"
              size="sm"
              :loading="storage.syncing.value"
              @click="storage.linkFolder()"
            >
              <FolderOpen :size="14" />
              <span>{{ storage.mode.value === 'local-folder' ? tr('Switch folder') : tr('Link folder') }}</span>
            </BaseButton>

            <BaseButton
              v-if="storage.mode.value === 'local-folder' || storage.needsReconnect.value"
              variant="ghost"
              size="sm"
              @click="storage.unlinkFolder()"
            >
              <Unlink :size="14" />
              <span>{{ tr('Unlink') }}</span>
            </BaseButton>
          </div>

          <div class="flex flex-wrap gap-1.5 border-t border-line/60 pt-2.5">
            <BaseButton variant="secondary" size="sm" @click="storage.exportBackupZip()">
              <Archive :size="14" />
              <span>{{ tr('Export backup') }}</span>
            </BaseButton>
            <BaseButton variant="secondary" size="sm" @click="storage.pickAndImportBackup(backupInputRef)">
              <Upload :size="14" />
              <span>{{ tr('Restore backup') }}</span>
            </BaseButton>
            <input
              ref="backupInputRef"
              type="file"
              accept=".zip,application/zip"
              class="hidden"
              @change="handleBackupInputChange"
            >
          </div>
        </div>
      </section>

      <section class="overflow-hidden rounded-xl border border-line bg-surface-1">
        <div class="flex items-center gap-2 border-b border-line/60 bg-surface-2/30 px-3.5 py-2">
          <Smartphone :size="14" class="text-text-muted" />
          <span class="text-meta font-medium text-text-secondary">{{ tr('Web app') }}</span>
        </div>
        <div class="space-y-2 p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-meta text-text-muted">v{{ APP_VERSION }}</span>
            <div class="flex shrink-0 flex-wrap gap-1.5">
              <BaseButton v-if="pwa.canInstall.value" variant="primary" size="sm" @click="pwa.installApp()">
                <Download :size="14" />
                <span>{{ tr('Install app') }}</span>
              </BaseButton>
              <BaseButton v-if="pwa.updateAvailable.value" variant="primary" size="sm" @click="pwa.applyUpdate()">
                <RefreshCw :size="14" />
                <span>{{ tr('Update now') }}</span>
              </BaseButton>
              <BaseButton
                v-else
                variant="secondary"
                size="sm"
                :loading="pwa.checkingUpdate.value"
                @click="checkUpdates"
              >
                <RefreshCw :size="14" />
                <span>{{ tr('Check') }}</span>
              </BaseButton>
            </div>
          </div>
          <p v-if="pwa.isIosInstallable.value" class="text-2xs text-text-muted">
            {{ tr('On iOS Safari, tap Share and choose "Add to Home Screen".') }}
          </p>
        </div>
      </section>

      <section class="overflow-hidden rounded-xl border border-line bg-surface-1">
        <button
          type="button"
          class="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-caption font-medium text-text-secondary transition-colors hover:bg-surface-2/40 hover:text-text-primary"
          @click="advancedOpen = !advancedOpen"
        >
          <span class="flex items-center gap-2">
            <Wrench :size="14" class="text-text-muted" />
            <span>{{ tr('Advanced settings') }}</span>
          </span>
          <ChevronDown v-if="advancedOpen" :size="15" />
          <ChevronRight v-else :size="15" />
        </button>

        <div v-if="advancedOpen" class="space-y-4 border-t border-line/60 p-3.5">
          <section>
            <p class="mb-1.5 text-meta font-medium text-text-secondary">{{ tr('Tool rounds before a checkpoint') }}</p>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="rounds in toolRoundPresets"
                :key="rounds"
                type="button"
                class="h-7 rounded-lg border px-2.5 text-meta transition-colors"
                :class="catalog.toolWorkflowSettings.maxToolCallRounds === rounds ? 'border-accent/40 bg-accent-subtle font-medium text-accent' : 'border-line bg-surface-1 text-text-secondary hover:bg-surface-2'"
                @click="catalog.setMaxToolCallRounds(rounds)"
              >
                {{ rounds }}
              </button>
            </div>
          </section>

          <section>
            <p class="mb-1.5 text-meta font-medium text-text-secondary">{{ tr('Minimum issue severity to polish') }}</p>
            <BaseSelect
              :model-value="catalog.toolWorkflowSettings.minIssueSeverity"
              :options="severityOptions"
              @update:model-value="catalog.setMinIssueSeverity($event as any)"
            />
          </section>

          <section>
            <p class="mb-1.5 text-meta font-medium text-text-secondary">{{ tr('Rewind points') }}</p>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="points in rewindPresets"
                :key="points"
                type="button"
                class="h-7 rounded-lg border px-2.5 text-meta transition-colors"
                :class="ui.vibeRewindPoints === points ? 'border-accent/40 bg-accent-subtle font-medium text-accent' : 'border-line bg-surface-1 text-text-secondary hover:bg-surface-2'"
                @click="ui.setVibeRewindPoints(points)"
              >
                {{ points }}
              </button>
            </div>
          </section>

          <section>
            <p class="mb-1.5 text-meta font-medium text-text-secondary">{{ tr('Inline max output tokens') }}</p>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="preset in inlineOutputPresets"
                :key="preset.value"
                type="button"
                class="h-7 rounded-lg border px-2.5 text-meta transition-colors"
                :class="catalog.toolWorkflowSettings.inlineMaxOutputTokens === preset.value ? 'border-accent/40 bg-accent-subtle font-medium text-accent' : 'border-line bg-surface-1 text-text-secondary hover:bg-surface-2'"
                @click="catalog.setInlineMaxOutputTokens(preset.value)"
              >
                {{ preset.label }}
              </button>
            </div>
          </section>

          <section>
            <p class="mb-1.5 text-meta font-medium text-text-secondary">{{ tr('Chapter min words') }}</p>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="preset in chapterWordsPresets"
                :key="preset.value"
                type="button"
                class="h-7 rounded-lg border px-2.5 text-meta transition-colors"
                :class="catalog.toolWorkflowSettings.chapterMinWords === preset.value ? 'border-accent/40 bg-accent-subtle font-medium text-accent' : 'border-line bg-surface-1 text-text-secondary hover:bg-surface-2'"
                @click="catalog.setChapterMinWords(preset.value)"
              >
                {{ preset.label }}
              </button>
            </div>
          </section>

          <section>
            <p class="mb-1.5 text-meta font-medium text-text-secondary">{{ tr('Inline context window') }}</p>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="preset in inlineContextPresets"
                :key="preset.value"
                type="button"
                class="h-7 rounded-lg border px-2.5 text-meta transition-colors"
                :class="catalog.toolWorkflowSettings.inlineContextTokens === preset.value ? 'border-accent/40 bg-accent-subtle font-medium text-accent' : 'border-line bg-surface-1 text-text-secondary hover:bg-surface-2'"
                @click="catalog.setInlineContextTokens(preset.value)"
              >
                {{ preset.label }}
              </button>
            </div>
          </section>

          <section>
            <p class="mb-1.5 text-meta font-medium text-text-secondary">{{ tr('Prompt prefix') }}</p>
            <BaseTextarea v-model="promptDraft" :rows="5" :placeholder="tr('Prepended to every built-in system prompt')" />
            <div class="mt-2 flex justify-end">
              <BaseButton variant="secondary" size="sm" @click="savePrompt">{{ tr('Save') }}</BaseButton>
            </div>
          </section>
        </div>
      </section>
    </div>
  </BaseDrawer>
</template>
