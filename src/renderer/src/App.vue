<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { useAppFacade } from './app/facade/useAppFacade'
import { useAppBootstrap } from './app/useAppBootstrap'
import { useAppRuntime } from './app/runtime'
import AppTooltip from './components/AppTooltip.vue'
import CategoryList from './components/CategoryList.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import GlobalSearchDialog from './components/GlobalSearchDialog.vue'
import PomodoroView from './components/PomodoroView.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import ToastMessage from './components/ToastMessage.vue'
import TodoList from './components/TodoList.vue'
import { useHotkeys } from './composables/useHotkeys'
import { useSidebarResize } from './composables/useSidebarResize'
import TitleBar from './layout/TitleBar.vue'
import {
  MIN_MAIN_WINDOW_WIDTH,
  MIN_SIDEBAR_WIDTH,
  MIN_TODO_WIDTH
} from '../../shared/constants/layout'
import { useAppSessionStore } from './store/appSession'
import { useGlobalSearchStore } from './store/globalSearch'
import { usePomodoroStore } from './store/pomodoro'
import { useSettingsStore } from './store/settings'

const runtime = useAppRuntime()
const app = useAppFacade()
const { current, handleConfirm, handleCancel, confirm } = runtime.confirm
const pomodoroStore = usePomodoroStore()
const settingsStore = useSettingsStore()
const appSessionStore = useAppSessionStore()
const globalSearchStore = useGlobalSearchStore()
const INTERACTIVE_FOCUS_SELECTOR = [
  'input',
  'textarea',
  'select',
  'button',
  'a[href]',
  'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="combobox"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="tab"]',
  '[role="textbox"]',
  '[tabindex]:not([tabindex="-1"])'
].join(', ')

useAppBootstrap()
useHotkeys()
const { sidebarWidth, startResize } = useSidebarResize()

const currentMainView = computed(() => appSessionStore.currentMainView)

function isInteractiveElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false

  return target.matches(INTERACTIVE_FOCUS_SELECTOR) || !!target.closest(INTERACTIVE_FOCUS_SELECTOR)
}

function shouldHideWindowOnEscape(event: KeyboardEvent): boolean {
  if (!runtime.window.isAvailable) return false
  if (event.defaultPrevented) return false
  if (event.key !== 'Escape') return false
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
  if (current.value !== null) return false
  if (globalSearchStore.isOpen) return false
  if (currentMainView.value === 'settings') return false
  if (isInteractiveElement(event.target)) return false
  if (isInteractiveElement(document.activeElement)) return false

  return true
}

function handleWindowKeydown(event: KeyboardEvent): void {
  if (!shouldHideWindowOnEscape(event)) return

  event.preventDefault()
  event.stopPropagation()
  runtime.window.hideToTray()
}

async function confirmQuitIfNeeded(): Promise<boolean> {
  if (!pomodoroStore.activeSession) return true

  const confirmed = await confirm('退出将终止当前番茄钟，且不会记录本次专注。确认继续退出吗？')
  if (!confirmed) return false

  await settingsStore.setPomodoroActiveSession(null)
  return true
}

async function handleCloseRequest() {
  if (!runtime.window.isAvailable) return

  if (settingsStore.settings.closeToTray || !pomodoroStore.activeSession) {
    runtime.window.close()
    return
  }

  const confirmed = await confirmQuitIfNeeded()
  if (!confirmed) return

  runtime.window.quit()
}

async function handleQuitRequested() {
  if (!runtime.window.isAvailable) return

  const confirmed = await confirmQuitIfNeeded()
  if (!confirmed) return

  runtime.window.quit()
}

let stopQuitRequestedListener: (() => void) | null = null
let stopQuickAddCommittedListener: (() => void) | null = null
let stopExternalDataChangedListener: (() => void) | null = null

onMounted(() => {
  window.addEventListener('keydown', handleWindowKeydown)

  if (runtime.window.isAvailable) {
    stopQuitRequestedListener = runtime.window.onQuitRequested(() => {
      void handleQuitRequested()
    })
    stopQuickAddCommittedListener = runtime.window.onQuickAddCommitted(() => {
      void app.fetchCategories()
    })
    stopExternalDataChangedListener = runtime.window.onExternalDataChanged(() => {
      void app.fetchCategories()
    })
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleWindowKeydown)
  stopQuitRequestedListener?.()
  stopQuickAddCommittedListener?.()
  stopExternalDataChangedListener?.()
})
</script>

<template>
  <div class="app-container">
    <div class="app-shell" :style="{ minWidth: `${MIN_MAIN_WINDOW_WIDTH}px` }">
      <CategoryList
        class="app-shell__sidebar"
        :style="{ width: `${sidebarWidth}px`, minWidth: `${MIN_SIDEBAR_WIDTH}px` }"
      />
      <div
        class="app-shell__resizer"
        :style="{ left: `${sidebarWidth}px` }"
        @mousedown="startResize"
      ></div>
      <main class="app-shell__main" :style="{ minWidth: `${MIN_TODO_WIDTH}px` }">
        <TodoList v-if="currentMainView === 'tasks'" />
        <PomodoroView v-else-if="currentMainView === 'pomodoro'" />
        <SettingsPanel v-else-if="currentMainView === 'settings'" />
      </main>
    </div>
    <TitleBar @close-request="handleCloseRequest" />
    <ConfirmDialog
      :visible="current !== null"
      :message="current?.message ?? ''"
      @confirm="handleConfirm"
      @cancel="handleCancel"
    />
    <GlobalSearchDialog />
    <ToastMessage />
    <AppTooltip />
  </div>
</template>

<style scoped lang="scss">
@use './styles/variables' as *;

.app-container {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: $bg-primary;
  color: $text-primary;
}

.app-shell {
  position: relative;
  display: flex;
  flex: 1;
  height: 100%;
  overflow: hidden;
}

.app-shell__sidebar {
  height: 100%;
  flex-shrink: 0;
}

.app-shell__resizer {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 10px;
  cursor: col-resize;
  background: transparent;
  z-index: 99;
  transform: translateX(-50%);

  &::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 1px;
    background: transparent;
    transition: background-color $transition-normal;
  }

  &:hover::after {
    background: rgba(24, 24, 27, 0.22);
  }
}

.app-shell__main {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  overflow: hidden;
  background: $bg-primary;
}
</style>
