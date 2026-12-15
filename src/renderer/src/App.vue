<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { useAppFacade } from './app/facade/useAppFacade'
import { useAppBootstrap } from './app/useAppBootstrap'
import { useAppRuntime } from './app/runtime'
import AppTooltip from './components/AppTooltip.vue'
import CategoryList from './components/CategoryList.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import GlobalSearchDialog from './components/GlobalSearchDialog.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import ToastMessage from './components/ToastMessage.vue'
import NoteList from './components/NoteList.vue'
import TodoList from './components/TodoList.vue'
import { useHotkeys } from './composables/useHotkeys'
import TitleBar from './layout/TitleBar.vue'
import { MIN_MAIN_WINDOW_WIDTH, MIN_TODO_WIDTH } from '../../shared/constants/layout'
import { useAppSessionStore } from './store/appSession'
import { useGlobalSearchStore } from './store/globalSearch'
import { useSettingsStore } from './store/settings'

const runtime = useAppRuntime()
const app = useAppFacade()
const { current, handleConfirm, handleCancel } = runtime.confirm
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

function handleCloseRequest() {
  if (!runtime.window.isAvailable) return

  if (settingsStore.settings.closeToTray) {
    runtime.window.close()
    return
  }

  runtime.window.quit()
}

function handleQuitRequested() {
  if (!runtime.window.isAvailable) return
  runtime.window.quit()
}

let stopQuitRequestedListener: (() => void) | null = null
let stopQuickAddCommittedListener: (() => void) | null = null
let stopExternalDataChangedListener: (() => void) | null = null

onMounted(() => {
  window.addEventListener('keydown', handleWindowKeydown)

  if (runtime.window.isAvailable) {
    stopQuitRequestedListener = runtime.window.onQuitRequested(() => {
      handleQuitRequested()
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
  <div class="notebook-shell" :style="{ minWidth: `${MIN_MAIN_WINDOW_WIDTH}px` }">
    <!-- 左侧通顶纸页 -->
    <main class="notebook-sheet" :style="{ minWidth: `${MIN_TODO_WIDTH}px` }">
      <TitleBar @close-request="handleCloseRequest" />
      <div class="notebook-sheet__content">
        <NoteList
          v-if="currentMainView === 'tasks' && app.currentCategory.value?.kind === 'note'"
          :key="app.currentCategory.value.id"
          :category="app.currentCategory.value"
        />
        <TodoList v-else-if="currentMainView === 'tasks'" />
        <SettingsPanel v-else />
      </div>
    </main>

    <!-- 右侧活页索引槽 -->
    <CategoryList />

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

.notebook-shell {
  position: relative;
  display: flex;
  height: 100vh;
  background: var(--surface-shell);
  color: $text-primary;
  overflow: hidden;
}

.notebook-sheet {
  position: relative;
  z-index: 2;
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: $bg-primary;
}

.notebook-sheet__content {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
</style>
