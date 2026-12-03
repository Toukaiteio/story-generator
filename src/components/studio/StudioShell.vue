<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import StudioHeaderRow from './StudioHeaderRow.vue'
import { provideStudioHeader } from './studioHeaderContext'
import WorkspaceSidebar from './WorkspaceSidebar.vue'
import AgentView from './AgentView.vue'
import StoryView from './StoryView.vue'
import CanvasView from './CanvasView.vue'
import ManuscriptView from './ManuscriptView.vue'
import ElementsView from './ElementsView.vue'
import FocusView from './FocusView.vue'
import CopilotDrawer from './CopilotDrawer.vue'
import PlanDiffCard from './PlanDiffCard.vue'
import StorySettingsDialog from './StorySettingsDialog.vue'
import { useCanvasGraph, useStoryProject, useStudioActions, useStoryEngine, useWorkspaceUi } from '@/app'
import { useStudioAgent } from '@/composables/useStudioAgent'
import { useChapterReview } from '@/stores/chapterReview'
import { useToast } from '@/composables/useToast'
import { useCanvasPipeline } from './useCanvasPipeline'
import { formatChapterLabel, translatePhrase } from '@/i18n'
import type { ChapterPlanDraft } from '@/app'
import type { CanvasNode } from '@/types/canvas'
import type { Chapter } from '@/types/chapter'

const tr = translatePhrase

const projectStore = useStoryProject()
const actions = useStudioActions()
const engine = useStoryEngine()
const ui = useWorkspaceUi()
const reviewStore = useChapterReview()
const toast = useToast()
const canvasStore = useCanvasGraph()
const agent = useStudioAgent()
provideStudioHeader(() => ui.workspaceView)

const copilotOpen = computed({
  get: () => ui.workspaceCopilotOpen,
  set: value => { ui.workspaceCopilotOpen = value },
})
const planDraft = ref<{ chapterId: string | null; draft: ChapterPlanDraft } | null>(null)
const planBusy = ref(false)
/** Resolves when the user accepts/discards the plan a running pipeline proposed. */
let planGateResolver: ((accepted: boolean) => void) | null = null
const runLabel = ref<string | null>(null)

const busy = computed(() => engine.isGenerating)
const chapters = computed(() => projectStore.activeProject?.chapters ?? [])
const activeChapterId = computed(() => {
  const stored = ui.workspaceChapterId
  if (stored && chapters.value.some(item => item.id === stored)) return stored
  return chapters.value[0]?.id ?? null
})
const activeElementId = computed(() => ui.workspaceElementId)

watch(chapters, list => {
  if (!list.length) {
    ui.workspaceChapterId = null
    return
  }
  if (!ui.workspaceChapterId || !list.some(item => item.id === ui.workspaceChapterId)) {
    ui.workspaceChapterId = list[0].id
  }
}, { immediate: true })

function openChapter(id: string) {
  ui.workspaceChapterId = id
  // Chapter navigation opens the minimal editor; editor views keep their mode.
  if (ui.workspaceView !== 'focus' && ui.workspaceView !== 'manuscript') {
    ui.workspaceView = 'focus'
  }
}

function selectSession(id: string) {
  ui.workspaceView = 'agent'
  void agent.selectSession(id)
}

function createSession() {
  ui.workspaceView = 'agent'
  void agent.newSession()
}

function removeSession(id: string) {
  void agent.removeSession(id)
}

function openElement(id: string) {
  ui.workspaceElementId = id
  ui.workspaceCharacterId = null
  ui.workspaceView = 'elements'
}

function openCharacter(id: string) {
  ui.workspaceElementId = null
  ui.workspaceCharacterId = id
  ui.workspaceView = 'elements'
}

async function planExisting(chapterId: string) {
  if (busy.value || planBusy.value) return
  planBusy.value = true
  try {
    planDraft.value = { chapterId, draft: await actions.proposeChapterPlan({ chapterId }) }
  } catch (error: any) {
    toast.error(error?.message || 'Planning failed')
  } finally {
    planBusy.value = false
  }
}

async function planNext(afterChapterId?: string) {
  if (busy.value || planBusy.value) return
  planBusy.value = true
  try {
    planDraft.value = { chapterId: null, draft: await actions.proposeChapterPlan(afterChapterId ? { afterChapterId } : {}) }
  } catch (error: any) {
    toast.error(error?.message || 'Planning failed')
  } finally {
    planBusy.value = false
  }
}

async function acceptPlan() {
  if (!planDraft.value) return
  try {
    if (planDraft.value.chapterId) {
      await actions.applyChapterPlan(planDraft.value.chapterId, planDraft.value.draft)
    } else {
      await actions.acceptChapterPlan(planDraft.value.draft)
    }
    planDraft.value = null
    planGateResolver?.(true)
    planGateResolver = null
    toast.success('Chapter plan saved')
  } catch (error: any) {
    toast.error(error?.message || 'Failed to save plan')
  }
}

function discardPlan() {
  planDraft.value = null
  planGateResolver?.(false)
  planGateResolver = null
}

async function proposePlanForRun(chapterId: string, auto: boolean, instruction = ''): Promise<boolean> {
  try {
    const draft = await actions.proposeChapterPlan({ chapterId, instruction })
    if (auto) {
      await actions.applyChapterPlan(chapterId, draft)
      return true
    }
    planDraft.value = { chapterId, draft }
    return await new Promise<boolean>(resolve => { planGateResolver = resolve })
  } catch (error: any) {
    toast.error(error?.message || 'Planning failed')
    throw error
  }
}

/** Opens the existing inline review and waits until the user settles it. */
async function polishForRun(chapterId: string, auto: boolean, instruction = '') {
  if (auto) {
    const project = projectStore.activeProject
    const chapter = chapters.value.find(item => item.id === chapterId)
    if (!project || !chapter) return
    await engine.polishChapter(project.id, chapterId, chapter.proofreadingIssues, instruction)
    return
  }
  await polish(chapterId, instruction)
  if (reviewStore.active?.chapterId !== chapterId) return
  await new Promise<void>(resolve => {
    const stop = watch(() => reviewStore.active, active => {
      if (active && active.chapterId === chapterId) return
      stop()
      resolve()
    })
  })
}

async function patchChapter(chapterId: string, patch: (chapter: Chapter) => Chapter) {
  const project = projectStore.activeProject
  if (!project) throw new Error('No active project.')
  const chapters = project.chapters.map(item => (item.id === chapterId ? patch(item) : item))
  await projectStore.updateProject(project.id, { chapters })
}

function appendToChapter(chapterId: string, text: string) {
  const addition = text.trim()
  if (!addition) return Promise.resolve()
  return patchChapter(chapterId, chapter => ({
    ...chapter,
    content: chapter.content.trim() ? `${chapter.content}\n\n${addition}` : addition,
    updatedAt: new Date().toISOString(),
  }))
}

async function fetchUrlText(url: string): Promise<string> {
  const trimmed = url.trim()
  if (!/^https?:\/\//i.test(trimmed)) throw new Error('Only http(s) URLs are allowed')
  const fetchViaMain = window.electronAPI?.net?.fetch
  const text = fetchViaMain
    ? await fetchViaMain(trimmed)
    : await (await fetch(trimmed)).text()
  if (!text) throw new Error('The URL returned no text')
  return text
}

const gatePrompt = ref<CanvasNode | null>(null)
let gateResolver: ((continueRun: boolean) => void) | null = null

function waitForGate(node: CanvasNode): Promise<boolean> {
  gatePrompt.value = node
  return new Promise<boolean>(resolve => { gateResolver = resolve })
}

function resolveGate(continueRun: boolean) {
  gatePrompt.value = null
  gateResolver?.(continueRun)
  gateResolver = null
}

const pipeline = useCanvasPipeline({
  graph: () => canvasStore.canvas,
  resolveChapter: chapterId => chapters.value.find(item => item.id === chapterId),
  chaptersInOrder: () => [...chapters.value].sort((a, b) => a.index - b.index),
  actions: {
    plan: proposePlanForRun,
    write: (chapterId, instruction) => {
      const project = projectStore.activeProject
      if (!project) throw new Error('No active project.')
      return engine.writeChapterDraft(project.id, chapterId, instruction)
    },
    proofread: (chapterId, instruction) => actions.proofreadChapter(chapterId, instruction),
    polish: polishForRun,
    sync: async (chapterId, _instruction) => {
      const proposals = await actions.proposeElementStates(chapterId)
      if (proposals.length) await actions.applyElementProposals(proposals)
    },
    continueChapter: async (chapterId, _instruction) => {
      const text = await actions.continueChapter(chapterId)
      await appendToChapter(chapterId, text)
    },
    humanize: async (chapterId, _instruction) => {
      const { text } = await actions.humanizeChapter(chapterId)
      if (!text.trim()) return
      await patchChapter(chapterId, chapter => ({
        ...chapter,
        content: text,
        updatedAt: new Date().toISOString(),
      }))
    },
    summary: async (chapterId, _instruction) => {
      const text = await actions.askCopilot(
        'Summarize this chapter in two sentences. Return only the summary.',
        { chapterId },
      )
      if (!text.trim()) return
      await patchChapter(chapterId, chapter => ({ ...chapter, summary: text.trim() }))
    },
    custom: async (node, chapterId) => {
      const prompt = node.config?.prompt?.trim()
      if (!prompt) throw new Error('The custom node has no instruction')
      const text = await actions.askCopilot(prompt, { chapterId })
      canvasStore.setNodeContent(node.id, text)
      if (node.config?.append) await appendToChapter(chapterId, text)
    },
    web: async node => {
      const url = node.config?.url?.trim()
      if (!url) throw new Error('The web node has no URL')
      const text = await fetchUrlText(url)
      canvasStore.setNodeContent(node.id, text)
    },
  },
  onNodeState: (nodeId, state) => canvasStore.setNodeState(nodeId, state),
  onProgress: label => { runLabel.value = label },
  onToast: (message, type = 'info') => toast[type](tr(message)),
  waitForGate,
  label: (chapter, position, total) => total > 1
    ? `${formatChapterLabel(chapter.index)} · ${position}/${total}`
    : formatChapterLabel(chapter.index),
})

const { running: pipelineRunning, runNode, stop: stopPipeline } = pipeline

async function runWorkflow(nodeId: string) {
  try {
    const ok = await runNode(nodeId)
    if (ok) toast.success('Workflow finished')
  } catch (error: any) {
    toast.error(error?.message || 'Workflow run failed')
  }
}

function cancelPipelineRun() {
  stopPipeline()
  engine.cancel()
  if (planDraft.value) discardPlan()
  if (reviewStore.active) reviewStore.clear()
  if (gatePrompt.value) resolveGate(false)
}

async function proofread(chapterId: string) {
  if (busy.value) return
  try {
    await actions.proofreadChapter(chapterId)
    toast.success('Proofreading finished')
    ui.workspaceChapterId = chapterId
    ui.workspaceView = 'manuscript'
  } catch (error: any) {
    toast.error(error?.message || 'Proofreading failed')
  }
}

async function polish(chapterId: string, instruction = '') {
  if (busy.value) return
  const chapter = chapters.value.find(item => item.id === chapterId)
  if (!chapter) return
  const before = chapter.content
  try {
    const polished = await actions.polishChapter(chapterId, instruction)
    const current = chapters.value.find(item => item.id === chapterId)?.content
    if (current !== before) {
      toast.info('Chapter changed while polishing; run it again')
      return
    }
    if (!polished.trim() || polished === before) {
      toast.info('Polish produced no changes')
      return
    }
    const changed = reviewStore.propose({
      chapterId,
      label: 'Polish',
      base: before,
      original: before,
      revised: polished,
      start: 0,
      end: before.length,
      inline: true,
    })
    if (!changed) {
      toast.info('Polish produced no changes')
      return
    }
    ui.workspaceChapterId = chapterId
    ui.workspaceView = 'manuscript'
  } catch (error: any) {
    toast.error(error?.message || 'Polishing failed')
  }
}

async function syncElements(chapterId: string) {
  if (busy.value) return
  try {
    const proposals = await actions.proposeElementStates(chapterId)
    if (!proposals.length) {
      toast.info('No element changes found in that chapter')
      return
    }
    await actions.applyElementProposals(proposals)
    toast.success(`Applied ${proposals.length} element updates`)
  } catch (error: any) {
    toast.error(error?.message || 'Element sync failed')
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && planDraft.value) discardPlan()
}

function runPendingCommand() {
  const command = ui.consumeCommand()
  if (!command) return
  if (command.name === 'plan-next') void planNext(activeChapterId.value ?? undefined)
  if (command.name === 'proofread' && activeChapterId.value) void proofread(activeChapterId.value)
  if (command.name === 'polish' && activeChapterId.value) void polish(activeChapterId.value)
  if (command.name === 'sync-elements' && activeChapterId.value) void syncElements(activeChapterId.value)
  if (command.name === 'story-settings') ui.storyConfigOpen = true
  if (command.name === 'view:agent') ui.workspaceView = 'agent'
  if (command.name === 'view:canvas') ui.workspaceView = 'canvas'
  if (command.name === 'view:manuscript') ui.workspaceView = 'manuscript'
  if (command.name === 'view:story') ui.workspaceView = 'story'
  if (command.name === 'view:elements') ui.workspaceView = 'elements'
  if (command.name === 'view:focus') toggleFocusMode()
}

function toggleFocusMode() {
  ui.workspaceView = ui.workspaceView === 'focus' ? ui.lastStudioView : 'focus'
}

watch(() => ui.pendingCommand?.nonce, runPendingCommand, { immediate: true })

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  runPendingCommand()
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div v-if="projectStore.activeProject" class="flex h-full min-h-0 flex-col bg-surface-0">
    <StudioHeaderRow
      host
      :view="ui.workspaceView"
      @update:view="ui.workspaceView = $event"
      @toggle-focus="toggleFocusMode"
    />

    <div class="flex min-h-0 flex-1 gap-2 p-2">
      <div class="flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-ios-lg bg-surface-1 shadow-ios-pill">
        <WorkspaceSidebar
          v-if="ui.workspaceView !== 'canvas'"
          :collapsed="!ui.studioSidebarOpen"
          :busy="agent.busy.value"
          :plan-busy="planBusy"
          :sessions="agent.sessions.value"
          :active-session-id="agent.activeSessionId.value"
          :chapters="chapters"
          :active-chapter-id="activeChapterId"
          @toggle-collapse="ui.studioSidebarOpen = !ui.studioSidebarOpen"
          @open-chapter="openChapter"
          @plan-chapter="planExisting"
          @select-session="selectSession"
          @create-session="createSession"
          @remove-session="removeSession"
        />

        <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <div class="min-h-0 flex-1 overflow-hidden">
            <AgentView
              v-if="ui.workspaceView === 'agent'"
              @open-chapter="openChapter"
              @open-element="openElement"
            />
            <CanvasView
              v-if="ui.workspaceView === 'canvas'"
              :chapters="chapters"
              :busy="busy || planBusy"
              :running="pipelineRunning"
              :run-label="runLabel"
              @open="openChapter"
              @plan="planExisting"
              @plan-next="planNext(activeChapterId ?? undefined)"
              @proofread="proofread"
              @polish="polish"
              @sync-elements="syncElements"
              @run="runWorkflow"
              @cancel-run="cancelPipelineRun"
              @switch-view="ui.workspaceView = $event"
            />
            <ManuscriptView
              v-if="ui.workspaceView === 'manuscript'"
              :chapter-id="activeChapterId"
              @open-element="openElement"
              @switch-view="ui.workspaceView = $event"
            />
            <FocusView
              v-if="ui.workspaceView === 'focus'"
              :chapter-id="activeChapterId"
              @open-element="openElement"
              @switch-view="ui.workspaceView = $event"
            />
            <StoryView
              v-show="ui.workspaceView === 'story'"
              :inert="ui.workspaceView !== 'story'"
              @open-chapter="openChapter"
              @open-character="openCharacter"
              @switch-view="ui.workspaceView = $event"
            />
            <ElementsView
              v-show="ui.workspaceView === 'elements'"
              :inert="ui.workspaceView !== 'elements'"
              :active-element-id="activeElementId"
              @open-element="openElement"
              @open-chapter="openChapter"
              @switch-view="ui.workspaceView = $event"
            />
          </div>
        </div>
      </div>

      <CopilotDrawer
        :open="copilotOpen"
        :chapter-id="activeChapterId"
        @close="copilotOpen = false"
        @open-chapter="openChapter"
        @plan-next="planNext(activeChapterId ?? undefined)"
        @plan-draft="planDraft = { chapterId: $event.chapterId, draft: $event.draft }"
      />
    </div>

    <StorySettingsDialog v-model="ui.storyConfigOpen" />

    <Transition name="slide-up">
      <div v-if="planDraft" class="fixed bottom-8 left-1/2 z-[90] w-[min(680px,calc(100vw-2rem))] -translate-x-1/2">
        <PlanDiffCard
          :draft="planDraft.draft"
          :existing="!!planDraft.chapterId"
          :busy="planBusy"
          @accept="acceptPlan"
          @discard="discardPlan"
        />
      </div>
    </Transition>

    <Transition name="slide-up">
      <div
        v-if="gatePrompt"
        class="fixed bottom-8 left-1/2 z-[90] flex w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-ios-lg bg-surface-1 p-4 shadow-ios-lg"
      >
        <p class="flex-1 text-body font-medium text-text-primary">{{ tr('Review gate') }}</p>
        <button class="capsule h-9 px-4 text-caption" @click="resolveGate(false)">{{ tr('Stop') }}</button>
        <button class="app-key-action h-9 px-4 text-caption" @click="resolveGate(true)">{{ tr('Proceed') }}</button>
      </div>
    </Transition>
  </div>
</template>
