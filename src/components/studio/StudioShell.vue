<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import StudioHeaderRow from './StudioHeaderRow.vue'
import { provideStudioHeader } from './studioHeaderContext'
import WorkspaceSidebar from './WorkspaceSidebar.vue'
import AgentView from './AgentView.vue'
import AgentSidePanel from './agent/AgentSidePanel.vue'
import WriteView from './WriteView.vue'
import StoryView from './StoryView.vue'
import ElementsView from './ElementsView.vue'
import PlanDiffCard from './PlanDiffCard.vue'
import StorySettingsDialog from './StorySettingsDialog.vue'
import BatchChaptersDialog from './BatchChaptersDialog.vue'
import { useStoryProject, useStudioActions, useStoryEngine, useWorkspaceUi } from '@/app'
import { useStudioAgent } from '@/composables/useStudioAgent'
import { useToast } from '@/composables/useToast'
import type { ChapterPlanDraft } from '@/app'
import type { StudioView } from '@/types/studio'

const router = useRouter()
const projectStore = useStoryProject()
const actions = useStudioActions()
const engine = useStoryEngine()
const ui = useWorkspaceUi()
const toast = useToast()
const agent = useStudioAgent()
const hasProject = computed(() => Boolean(projectStore.activeProject))
const effectiveView = computed<StudioView>(() => (hasProject.value ? ui.workspaceView : 'agent'))
provideStudioHeader(() => effectiveView.value)

const planDraft = ref<{ chapterId: string | null; draft: ChapterPlanDraft } | null>(null)
const planBusy = ref(false)
const batchOpen = ref(false)
const mobileSidebarOpen = ref(false)
const sidePanelOpen = ref(false)

const busy = computed(() => engine.isGenerating)
const chapters = computed(() => projectStore.activeProject?.chapters ?? [])
const activeChapterId = computed(() => {
  const stored = ui.workspaceChapterId
  if (stored && chapters.value.some(item => item.id === stored)) return stored
  return chapters.value[0]?.id ?? null
})
const activeElementId = computed(() => ui.workspaceElementId)
const isFocusActive = computed(() => hasProject.value && ui.workspaceView === 'write' && ui.focusMode)
const pendingProposalId = computed(() =>
  agent.proposalLog.value.find(entry => entry.status === 'pending')?.id ?? null,
)
const pendingProposalCount = computed(() =>
  agent.proposalLog.value.filter(entry => entry.status === 'pending').length,
)
const showDesktopSidePanel = computed(() =>
  !isFocusActive.value && (sidePanelOpen.value || (hasProject.value && agent.proposalLog.value.length > 0)),
)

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
  mobileSidebarOpen.value = false
  ui.workspaceView = 'write'
}

function selectSession(projectId: string | null, sessionId: string) {
  ui.workspaceView = 'agent'
  mobileSidebarOpen.value = false
  void agent.selectProjectSession(projectId, sessionId).then(() => {
    const target = projectId ? `/workspace/${projectId}` : '/workspace'
    if (router.currentRoute.value.path !== target) void router.replace(target)
  })
}

function createSession(projectId: string | null) {
  ui.workspaceView = 'agent'
  mobileSidebarOpen.value = false
  void agent.newProjectSession(projectId).then(() => {
    const target = projectId ? `/workspace/${projectId}` : '/workspace'
    if (router.currentRoute.value.path !== target) void router.replace(target)
  })
}

function toggleSidebar() {
  if (typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches) {
    if (isFocusActive.value) {
      ui.focusMode = false
      ui.studioSidebarOpen = true
      return
    }
    ui.studioSidebarOpen = !ui.studioSidebarOpen
    return
  }
  mobileSidebarOpen.value = !mobileSidebarOpen.value
}

function toggleChanges() {
  if (isFocusActive.value) {
    ui.focusMode = false
    sidePanelOpen.value = true
    return
  }
  sidePanelOpen.value = !sidePanelOpen.value
}

function openView(view: StudioView) {
  if (!hasProject.value && view !== 'agent') return
  ui.workspaceView = view
  mobileSidebarOpen.value = false
}

function onStoryCreated(id: string) {
  ui.workspaceView = 'agent'
  void router.replace(`/workspace/${id}`)
}

function removeSession(projectId: string | null, sessionId: string) {
  void agent.removeProjectSession(projectId, sessionId)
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
    toast.success('Chapter plan saved')
  } catch (error: any) {
    toast.error(error?.message || 'Failed to save plan')
  }
}

function discardPlan() {
  planDraft.value = null
}

async function proofread(chapterId: string) {
  if (busy.value) return
  try {
    await actions.proofreadChapter(chapterId)
    toast.success('Proofreading finished')
    ui.workspaceChapterId = chapterId
    ui.workspaceView = 'write'
  } catch (error: any) {
    toast.error(error?.message || 'Proofreading failed')
  }
}

async function polish(chapterId: string) {
  if (busy.value) return
  ui.workspaceChapterId = chapterId
  ui.workspaceView = 'write'
  toast.info('Open Write view tools to polish this chapter')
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
  if (event.key === 'Escape') {
    if (mobileSidebarOpen.value) mobileSidebarOpen.value = false
    if (planDraft.value) discardPlan()
  }
}

function runPendingCommand() {
  const command = ui.consumeCommand()
  if (!command) return
  if (command.name === 'plan-next') void planNext(activeChapterId.value ?? undefined)
  if (command.name === 'proofread' && activeChapterId.value) void proofread(activeChapterId.value)
  if (command.name === 'polish' && activeChapterId.value) void polish(activeChapterId.value)
  if (command.name === 'sync-elements' && activeChapterId.value) void syncElements(activeChapterId.value)
  if (command.name === 'batch-chapters') batchOpen.value = true
  if (command.name === 'story-settings') ui.storyConfigOpen = true
  if (command.name === 'view:agent') ui.workspaceView = 'agent'
  if (command.name === 'view:write') ui.workspaceView = 'write'
  if (command.name === 'view:story') ui.workspaceView = 'story'
  if (command.name === 'view:elements') ui.workspaceView = 'elements'
  if (command.name === 'view:focus') {
    ui.workspaceView = 'write'
    ui.focusMode = !ui.focusMode
  }
}

watch(() => ui.pendingCommand?.nonce, runPendingCommand, { immediate: true })

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  runPendingCommand()
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-surface-0">
    <StudioHeaderRow
      host
      :view="effectiveView"
      show-changes
      :sidebar-open="!isFocusActive && (ui.studioSidebarOpen || mobileSidebarOpen)"
      :changes-active="showDesktopSidePanel || (!isFocusActive && sidePanelOpen)"
      :pending-changes-count="pendingProposalCount"
      @update:view="openView"
      @toggle-sidebar="toggleSidebar"
      @toggle-changes="toggleChanges"
    />

    <div class="flex min-h-0 flex-1 md:gap-2 md:px-2 md:pb-2">
      <Transition name="studio-sidebar">
        <div
          v-if="!isFocusActive && ui.studioSidebarOpen"
          class="hidden shrink-0 overflow-hidden md:flex"
        >
          <WorkspaceSidebar
            :busy="agent.busy.value"
            :plan-busy="planBusy"
            :has-project="hasProject"
            :active-view="effectiveView"
            :projects="projectStore.sortedProjects"
            :active-project-id="projectStore.activeProject?.id ?? null"
            :sessions-by-project="agent.sessionsByProject.value"
            :creation-sessions="agent.creationSessions.value"
            :active-session-id="agent.activeSessionId.value"
            :chapters="chapters"
            :active-chapter-id="activeChapterId"
            @open-view="openView"
            @open-chapter="openChapter"
            @plan-chapter="planExisting"
            @select-session="selectSession"
            @create-session="createSession"
            @remove-session="removeSession"
            @open-batch="batchOpen = true"
          />
        </div>
      </Transition>

      <Teleport to="body">
        <Transition name="backdrop">
          <div
            v-if="mobileSidebarOpen"
            class="fixed inset-0 z-[75] flex bg-black/30 backdrop-blur-sm md:hidden"
            @mousedown.self="mobileSidebarOpen = false"
          >
            <div class="flex h-full w-[min(280px,82vw)] rounded-r-2xl border-r border-[var(--app-border-panel)] bg-surface-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-ios-lg">
              <WorkspaceSidebar
                class="w-full"
                :busy="agent.busy.value"
                :plan-busy="planBusy"
                :has-project="hasProject"
                :active-view="effectiveView"
                :projects="projectStore.sortedProjects"
                :active-project-id="projectStore.activeProject?.id ?? null"
                :sessions-by-project="agent.sessionsByProject.value"
                :creation-sessions="agent.creationSessions.value"
                :active-session-id="agent.activeSessionId.value"
                :chapters="chapters"
                :active-chapter-id="activeChapterId"
                @open-view="openView"
                @open-chapter="openChapter"
                @plan-chapter="planExisting"
                @select-session="selectSession"
                @create-session="createSession"
                @remove-session="removeSession"
                @open-batch="batchOpen = true; mobileSidebarOpen = false"
              />
            </div>
          </div>
        </Transition>
      </Teleport>

      <div class="flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-t-[18px] border-t border-[var(--app-border-panel)] bg-surface-1 md:rounded-2xl md:border md:shadow-[var(--app-canvas-shadow)]">
        <div class="min-h-0 min-w-0 flex-1 overflow-hidden">
          <AgentView v-if="effectiveView === 'agent'" @created="onStoryCreated" />
          <WriteView
            v-else-if="effectiveView === 'write'"
            :chapter-id="activeChapterId"
            @open-element="openElement"
            @switch-view="openView"
            @open-batch="batchOpen = true"
          />
          <StoryView
            v-else-if="effectiveView === 'story'"
            @open-chapter="openChapter"
            @open-character="openCharacter"
            @open-element="openElement"
            @switch-view="openView"
          />
          <ElementsView
            v-else-if="effectiveView === 'elements'"
            :active-element-id="activeElementId"
            @open-element="openElement"
            @open-chapter="openChapter"
            @switch-view="openView"
          />
        </div>
      </div>

      <AgentSidePanel
        v-if="showDesktopSidePanel"
        class="hidden xl:flex"
        :entries="agent.proposalLog.value"
        :pending-id="pendingProposalId"
        @accept="agent.decideProposal($event, true)"
        @decline="agent.decideProposal($event, false)"
        @open-view="openView"
        @open-chapter="openChapter"
      />

      <Teleport to="body">
        <Transition name="backdrop">
          <div
            v-if="sidePanelOpen && !isFocusActive"
            class="fixed inset-0 z-[80] flex justify-end bg-black/30 backdrop-blur-sm xl:hidden"
            @mousedown.self="sidePanelOpen = false"
          >
            <div class="flex h-full w-[min(340px,90vw)] rounded-l-2xl border-l border-[var(--app-border-panel)] bg-surface-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-ios-lg">
              <AgentSidePanel
                class="w-full"
                closable
                :entries="agent.proposalLog.value"
                :pending-id="pendingProposalId"
                @close="sidePanelOpen = false"
                @accept="agent.decideProposal($event, true)"
                @decline="agent.decideProposal($event, false)"
                @open-view="view => { openView(view); sidePanelOpen = false }"
                @open-chapter="id => { openChapter(id); sidePanelOpen = false }"
              />
            </div>
          </div>
        </Transition>
      </Teleport>
    </div>

    <StorySettingsDialog v-if="hasProject" v-model="ui.storyConfigOpen" />
    <BatchChaptersDialog v-if="hasProject" v-model="batchOpen" />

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
  </div>
</template>

<style scoped>
.studio-sidebar-enter-active,
.studio-sidebar-leave-active {
  transition:
    width 220ms cubic-bezier(0.22, 1, 0.36, 1),
    margin-right 220ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 180ms ease,
    transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: width, opacity, transform;
}

.studio-sidebar-enter-from,
.studio-sidebar-leave-to {
  width: 0;
  margin-right: -0.5rem;
  opacity: 0;
  transform: translateX(-10px);
}

.studio-sidebar-enter-to,
.studio-sidebar-leave-from {
  width: 228px;
  margin-right: 0;
  opacity: 1;
  transform: translateX(0);
}
</style>
