<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronDown, Settings } from 'lucide-vue-next'
import SearchField from '@/components/ui/SearchField.vue'
import { translatePhrase } from '@/i18n'
import { useModelCatalog, useWorkspaceUi, decodeProviderModelRef, encodeProviderModelRef } from '@/app'
import type { AgentType } from '@/types/agent'
import type { ModelConfig, ReasoningEffort } from '@/types/provider'

const props = withDefaults(defineProps<{
  modelValue: string
  role?: AgentType
  disabled?: boolean
  fallbackLabel?: string
  variant?: 'sidebar' | 'inline'
}>(), {
  disabled: false,
  fallbackLabel: 'No available model',
  variant: 'sidebar',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const providerStore = useModelCatalog()
const ui = useWorkspaceUi()
const tr = translatePhrase

const showModelPicker = ref(false)
const modelSearch = ref('')
const triggerRef = ref<HTMLButtonElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const searchRef = ref<InstanceType<typeof SearchField> | null>(null)
const panelStyle = ref<Record<string, string>>({})

const activeProviderId = ref<string | null>(null)
const providerAnchor = ref<DOMRect | null>(null)
const submenuRef = ref<HTMLElement | null>(null)
const submenuStyle = ref<Record<string, string>>({})

const modelMenu = ref<{ providerId: string; modelId: string; anchor: DOMRect } | null>(null)
const grandMenuRef = ref<HTMLElement | null>(null)
const grandMenuStyle = ref<Record<string, string>>({})

const PANEL_GAP = 6
const PANEL_MARGIN = 8
const PANEL_MAX_HEIGHT = 360
const SUBMENU_WIDTH = 230
const GRAND_MENU_WIDTH = 240
const CASCADE_ESTIMATED_HEIGHT = 300

const EFFORT_LABELS: Record<ReasoningEffort, string> = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Xhigh',
  max: 'Max',
}
const EFFORT_OPTIONS: ReasoningEffort[] = ['low', 'medium', 'high', 'xhigh', 'max']

const selectedModelRef = computed(() => {
  const selected = decodeProviderModelRef(props.modelValue)
  if (props.role) {
    return providerStore.getAvailableModelRefForRole(props.role, selected)
  }
  return providerStore.isActiveChatModelRef(selected) ? selected : null
})

const selectedModelLabel = computed(() =>
  providerStore.getModelLabel(selectedModelRef.value) || tr(props.fallbackLabel)
)

const selectedModel = computed(() => {
  const ref = selectedModelRef.value
  return ref ? findModel(ref.providerId, ref.modelId) : null
})

const reasoningOn = computed(() => selectedModel.value?.reasoning?.enabled === true)

const effortLabel = computed(() => {
  const effort = selectedModel.value?.reasoning?.effort
  return reasoningOn.value && effort ? EFFORT_LABELS[effort] : null
})

const rootClass = computed(() =>
  props.variant === 'sidebar'
    ? 'relative shrink-0 px-2 py-1.5'
    : 'relative min-w-0 max-w-full'
)

const triggerClass = computed(() =>
  props.variant === 'sidebar'
    ? 'flex min-h-8 w-full items-center justify-between gap-1.5 rounded-lg bg-surface-2 px-2.5 text-caption text-text-secondary transition-colors hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-60'
    : 'inline-flex h-7 max-w-full items-center gap-1.5 rounded-lg bg-surface-2/70 px-2.5 text-meta text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-60'
)

const groups = computed(() =>
  providerStore.providers
    .filter(provider => provider.isActive)
    .map(provider => ({
      provider,
      models: provider.models.filter(model => !model.supportsEmbeddings),
    }))
    .filter(group => group.models.length > 0)
)

const searching = computed(() => modelSearch.value.trim().length > 0)

const searchResults = computed(() => {
  const query = modelSearch.value.trim().toLowerCase()
  if (!query) return []
  return groups.value.flatMap(group =>
    group.models
      .filter(model => `${group.provider.id} ${group.provider.name} ${model.id} ${model.name}`.toLowerCase().includes(query))
      .map(model => ({ provider: group.provider, model })),
  )
})

const submenuModels = computed(() => {
  if (searching.value) return searchResults.value
  const group = groups.value.find(item => item.provider.id === activeProviderId.value)
  return group ? group.models.map(model => ({ provider: group.provider, model })) : []
})

function findModel(providerId: string, modelId: string): ModelConfig | null {
  return providerStore.providers.find(provider => provider.id === providerId)
    ?.models.find(model => model.id === modelId) ?? null
}

function modelLabel(providerId: string, modelId: string) {
  return providerStore.getModelLabel({ providerId, modelId })
}

/** Main panel: anchored to the trigger, flipping above when below is too tight. */
function positionPanel() {
  const trigger = triggerRef.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  const spaceBelow = window.innerHeight - rect.bottom - PANEL_GAP - PANEL_MARGIN
  const spaceAbove = rect.top - PANEL_GAP - PANEL_MARGIN
  const openAbove = spaceBelow < 240 && spaceAbove > spaceBelow
  const maxHeight = Math.max(80, Math.min(PANEL_MAX_HEIGHT, openAbove ? spaceAbove : spaceBelow))
  const width = Math.min(window.innerWidth - PANEL_MARGIN * 2, Math.max(rect.width, 220))
  const left = Math.max(PANEL_MARGIN, Math.min(rect.left, window.innerWidth - width - PANEL_MARGIN))

  panelStyle.value = {
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: `${maxHeight}px`,
    ...(openAbove
      ? { bottom: `${window.innerHeight - rect.top + PANEL_GAP}px` }
      : { top: `${rect.bottom + PANEL_GAP}px` }),
  }
}

function clampTop(top: number, height: number) {
  return Math.max(PANEL_MARGIN, Math.min(top, window.innerHeight - height - PANEL_MARGIN))
}

function activeProviderRow(): HTMLElement | null {
  if (!panelRef.value || !activeProviderId.value) return null
  return panelRef.value.querySelector<HTMLButtonElement>(`[data-provider-id="${activeProviderId.value}"]`)
}

/** Submenu: cascades to the right of the main panel, aligned with the provider row. */
function positionSubmenu() {
  const panel = panelRef.value?.getBoundingClientRect()
  if (!panel) return
  const width = SUBMENU_WIDTH
  let left = panel.right + 4
  if (left + width > window.innerWidth - PANEL_MARGIN) {
    left = panel.left - width - 4
  }
  left = Math.max(PANEL_MARGIN, left)
  const rowRect = activeProviderRow()?.getBoundingClientRect()
    ?? providerAnchor.value
    ?? panel
  // Measure the real rendered height; an estimated height clamps the panel
  // away from its row whenever the row sits low in the viewport.
  const height = submenuRef.value?.getBoundingClientRect().height ?? CASCADE_ESTIMATED_HEIGHT
  let top = rowRect.top - 4
  if (top + height > window.innerHeight - PANEL_MARGIN) {
    // Keep the submenu glued to the row by its bottom edge instead.
    top = Math.max(PANEL_MARGIN, rowRect.bottom - height + 4)
  }
  top = clampTop(top, height)
  submenuStyle.value = {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    maxHeight: `${Math.max(120, window.innerHeight - PANEL_MARGIN * 2)}px`,
  }
}

/** Grandchild menu: cascades to the right of the submenu beside the model row. */
function positionModelMenu() {
  const menu = modelMenu.value
  if (!menu) return
  const submenu = submenuRef.value?.getBoundingClientRect()
  const anchor = menu.anchor
  const width = GRAND_MENU_WIDTH
  let left: number
  if (submenu) {
    left = submenu.right + 4
    if (left + width > window.innerWidth - PANEL_MARGIN) {
      left = submenu.left - width - 4
    }
  } else {
    left = anchor.right + 4
  }
  left = Math.max(PANEL_MARGIN, left)
  const height = grandMenuRef.value?.getBoundingClientRect().height ?? CASCADE_ESTIMATED_HEIGHT
  let top = anchor.top - 4
  if (top + height > window.innerHeight - PANEL_MARGIN) {
    top = Math.max(PANEL_MARGIN, anchor.bottom - height + 4)
  }
  top = clampTop(top, height)
  grandMenuStyle.value = {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    maxHeight: `${Math.max(160, window.innerHeight - PANEL_MARGIN * 2)}px`,
  }
}

function repositionAll() {
  positionPanel()
  positionSubmenu()
  positionModelMenu()
}

function togglePicker() {
  if (showModelPicker.value) {
    closePicker()
    return
  }
  positionPanel()
  const selected = selectedModelRef.value
  activeProviderId.value = selected?.providerId ?? groups.value[0]?.provider.id ?? null
  providerAnchor.value = null
  modelMenu.value = null
  showModelPicker.value = true
  void nextTick(() => {
    positionSubmenu()
    searchRef.value?.focus()
  })
}

function closePicker() {
  showModelPicker.value = false
  activeProviderId.value = null
  providerAnchor.value = null
  modelMenu.value = null
}

function openModelSettings() {
  closePicker()
  ui.openDrawer('models')
}

function hoverProvider(providerId: string, event: MouseEvent) {
  if (activeProviderId.value !== providerId) modelMenu.value = null
  activeProviderId.value = providerId
  providerAnchor.value = (event.currentTarget as HTMLElement).getBoundingClientRect()
  void nextTick(positionSubmenu)
}

function selectModel(providerId: string, modelId: string) {
  emit('update:modelValue', encodeProviderModelRef({ providerId, modelId }))
  closePicker()
}

function openModelMenu(providerId: string, modelId: string, event: MouseEvent) {
  const row = event.currentTarget as HTMLElement | null
  if (!row) return
  modelMenu.value = { providerId, modelId, anchor: row.getBoundingClientRect() }
  void nextTick(positionModelMenu)
}

function hoverModelRow(providerId: string, modelId: string) {
  if (modelMenu.value && (modelMenu.value.providerId !== providerId || modelMenu.value.modelId !== modelId)) {
    modelMenu.value = null
  }
}

function closeModelMenu() {
  modelMenu.value = null
}

function applyReasoningEffort(providerId: string, modelId: string, effort: ReasoningEffort) {
  providerStore.setModelLimits(providerId, modelId, { reasoning: { enabled: true, effort } })
  closeModelMenu()
}

function applyReasoningOff(providerId: string, modelId: string) {
  providerStore.setModelLimits(providerId, modelId, { reasoning: { enabled: false, effort: 'medium' } })
  closeModelMenu()
}

function containsTarget(el: HTMLElement | null, event: Event): boolean {
  if (!el) return false
  const path = typeof event.composedPath === 'function' ? event.composedPath() : []
  if (path.includes(el)) return true
  const target = event.target
  return target instanceof Node && el.contains(target)
}

function onDocumentPointerDown(event: PointerEvent) {
  if (!showModelPicker.value) return
  if (containsTarget(triggerRef.value, event)) return
  if (containsTarget(panelRef.value, event)) return
  if (containsTarget(submenuRef.value, event)) return
  if (containsTarget(grandMenuRef.value, event)) return
  closePicker()
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (!showModelPicker.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    if (modelMenu.value) {
      modelMenu.value = null
    } else {
      closePicker()
    }
  }
}

function onViewportChange() {
  if (showModelPicker.value) repositionAll()
}

watch(showModelPicker, value => {
  if (!value) {
    modelMenu.value = null
    modelSearch.value = ''
  }
})

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onDocumentKeydown, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeydown, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
})
</script>

<template>
  <div :class="rootClass">
    <button
      ref="triggerRef"
      :class="triggerClass"
      :disabled="disabled"
      :title="selectedModelLabel"
      @click="togglePicker"
    >
      <span class="flex min-w-0 items-center gap-1">
        <span
          class="min-w-0 truncate"
          :class="selectedModel ? 'font-medium text-text-primary' : 'text-text-secondary'"
        >
          {{ selectedModel?.name || selectedModel?.id || selectedModelLabel }}
        </span>
        <span v-if="effortLabel" class="shrink-0 text-meta text-text-muted">{{ tr(effortLabel) }}</span>
      </span>
      <ChevronDown :size="12" class="shrink-0 text-text-muted transition-transform" :class="showModelPicker ? 'rotate-180' : ''" />
    </button>

    <Teleport to="body">
      <!-- Main menu: providers -->
      <Transition name="fade">
        <div
          v-if="showModelPicker"
          ref="panelRef"
          class="app-subpanel fixed z-[200] flex flex-col overflow-hidden shadow-ios-lg"
          :style="panelStyle"
        >
          <template v-if="groups.length">
            <div class="shrink-0 p-2">
              <SearchField ref="searchRef" v-model="modelSearch" :placeholder="tr('Search models...')" />
            </div>

            <div class="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-1.5">
              <button
                v-for="group in groups"
                :key="group.provider.id"
                type="button"
                :data-provider-id="group.provider.id"
                class="flex min-h-9 w-full items-center justify-between gap-2 rounded-full px-3 text-caption transition-colors"
                :class="activeProviderId === group.provider.id
                  ? 'bg-accent-subtle/50 font-medium text-accent'
                  : 'text-text-secondary hover:bg-surface-2 hover:text-text-primary'"
                @click="hoverProvider(group.provider.id, $event)"
                @mouseenter="hoverProvider(group.provider.id, $event)"
              >
                <span class="min-w-0 truncate">{{ group.provider.name || group.provider.id }}</span>
                <span class="shrink-0 text-meta text-text-muted">{{ group.models.length }}</span>
              </button>
            </div>

            <div class="shrink-0 border-t border-line/60 p-1.5">
              <button
                type="button"
                class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-caption text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
                @click="openModelSettings"
              >
                <Settings :size="13" class="shrink-0" />
                <span>{{ tr('Configure models') }}</span>
              </button>
            </div>
          </template>

          <div v-else class="flex flex-col items-center gap-2.5 px-3 py-4 text-center">
            <p class="text-caption text-text-muted">{{ tr('No available model') }}</p>
            <button
              type="button"
              class="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent-subtle px-3.5 text-caption font-medium text-accent transition-colors hover:bg-accent hover:text-text-inverse"
              @click="openModelSettings"
            >
              <Settings :size="13" />
              <span>{{ tr('Configure models') }}</span>
            </button>
          </div>
        </div>
      </Transition>

      <!-- Submenu: models of the active provider -->
      <Transition name="fade">
        <div
          v-if="showModelPicker && activeProviderId && submenuModels.length"
          ref="submenuRef"
          class="app-subpanel fixed z-[201] flex flex-col overflow-hidden shadow-ios-lg"
          :style="submenuStyle"
        >
          <div class="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-1.5">
            <button
              v-for="item in submenuModels"
              :key="`${item.provider.id}::${item.model.id}`"
              type="button"
              class="flex min-h-9 w-full items-center justify-between gap-2 rounded-full px-3 text-caption transition-colors"
              :class="selectedModelRef?.providerId === item.provider.id && selectedModelRef?.modelId === item.model.id
                ? 'bg-accent-subtle/50 font-medium text-accent'
                : 'text-text-secondary hover:bg-surface-2 hover:text-text-primary'"
              :title="modelLabel(item.provider.id, item.model.id)"
              @click="selectModel(item.provider.id, item.model.id)"
              @mouseenter="hoverModelRow(item.provider.id, item.model.id)"
              @contextmenu.prevent="openModelMenu(item.provider.id, item.model.id, $event)"
            >
              <span class="min-w-0 truncate">{{ item.model.name || item.model.id }}</span>
              <span class="shrink-0 text-meta text-text-muted">{{ item.model.tier }}</span>
            </button>
          </div>
        </div>
      </Transition>

      <Transition name="fade">
        <div
          v-if="modelMenu"
          ref="grandMenuRef"
          class="fixed z-[210] flex max-h-[320px] flex-col overflow-hidden rounded-ios border border-line bg-surface-1 p-1.5 shadow-ios-lg"
          :style="grandMenuStyle"
          @contextmenu.prevent
        >
          <p class="shrink-0 truncate px-2 pb-1 pt-1 text-caption font-semibold text-text-primary">
            {{ modelLabel(modelMenu.providerId, modelMenu.modelId) }}
          </p>

          <div class="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
            <p class="px-2 pb-1 pt-1 text-meta text-text-muted">{{ tr('Reasoning effort') }}</p>
            <div class="grid grid-cols-2 gap-1">
              <button
                v-for="effort in EFFORT_OPTIONS"
                :key="effort"
                type="button"
                class="flex h-7 items-center justify-between rounded-full px-2.5 text-meta transition-colors hover:bg-surface-2"
                :class="findModel(modelMenu.providerId, modelMenu.modelId)?.reasoning?.enabled && findModel(modelMenu.providerId, modelMenu.modelId)?.reasoning?.effort === effort ? 'bg-accent-subtle text-accent' : 'text-text-secondary'"
                @click="applyReasoningEffort(modelMenu.providerId, modelMenu.modelId, effort)"
              >
                <span>{{ tr(EFFORT_LABELS[effort]) }}</span>
                <span v-if="findModel(modelMenu.providerId, modelMenu.modelId)?.reasoning?.enabled && findModel(modelMenu.providerId, modelMenu.modelId)?.reasoning?.effort === effort" class="text-accent">✓</span>
              </button>
            </div>
            <button
              type="button"
              class="mt-1 flex h-7 w-full items-center rounded-full px-2.5 text-meta text-text-secondary transition-colors hover:bg-surface-2"
              @click="applyReasoningOff(modelMenu.providerId, modelMenu.modelId)"
            >
              {{ tr('Reasoning off') }}
            </button>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
