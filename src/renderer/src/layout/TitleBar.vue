<template>
  <header class="sheet-topbar" :class="{ 'sheet-topbar--mac': isMac }">
    <div class="sheet-topbar__left">
      <div v-if="!isMac" class="sheet-topbar__brand">
        <span class="sheet-topbar__brand-dot"></span>
        <span>极简待办</span>
      </div>
      <div
        v-if="codexStatusVisible"
        v-tooltip="codexStatusTitle"
        class="sheet-topbar__codex"
        :class="`sheet-topbar__codex--${codexStatusVariant}`"
      >
        <span class="sheet-topbar__codex-dot"></span>
        <span>{{ codexStatusLabel }}</span>
      </div>
    </div>

    <div class="sheet-topbar__tools">
      <button
        v-tooltip="isAlwaysOnTop ? '取消置顶' : '窗口置顶'"
        type="button"
        class="sheet-topbar__icon-btn sheet-topbar__pin"
        :class="{ 'sheet-topbar__icon-btn--active': isAlwaysOnTop }"
        aria-label="窗口置顶"
        :aria-pressed="isAlwaysOnTop"
        @click="handleTogglePin"
      >
        <Pin :size="14" :stroke-width="1.8" />
      </button>

      <button
        v-tooltip="`全局搜索 (${globalSearchShortcutLabel})`"
        type="button"
        class="sheet-topbar__icon-btn"
        aria-label="全局搜索"
        @click="handleOpenGlobalSearch"
      >
        <Search :size="14" :stroke-width="1.8" />
      </button>

      <button
        v-tooltip="isArchiveActive ? '返回待办' : '已归档'"
        type="button"
        class="sheet-topbar__icon-btn"
        :class="{ 'sheet-topbar__icon-btn--active': isArchiveActive }"
        aria-label="已归档"
        :aria-pressed="isArchiveActive"
        @click="app.toggleArchivePane()"
      >
        <Archive :size="14" :stroke-width="1.8" />
      </button>

      <button
        v-tooltip="isSettingsActive ? '返回待办' : '设置'"
        type="button"
        class="sheet-topbar__icon-btn"
        :class="{ 'sheet-topbar__icon-btn--active': isSettingsActive }"
        aria-label="设置"
        @click="handleToggleSettings"
      >
        <Settings :size="14" :stroke-width="1.8" />
      </button>

      <template v-if="!isMac">
        <span class="sheet-topbar__divider" aria-hidden="true"></span>
        <button
          v-tooltip="'最小化'"
          type="button"
          class="sheet-topbar__win-btn"
          aria-label="最小化"
          @click="handleMinimize"
        >
          <Minus :size="13" />
        </button>
        <button
          v-tooltip="'关闭'"
          type="button"
          class="sheet-topbar__win-btn sheet-topbar__win-btn--close"
          aria-label="关闭"
          @click="handleClose"
        >
          <X :size="13" />
        </button>
      </template>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Archive, Minus, Pin, Search, Settings, X } from 'lucide-vue-next'
import { useAppFacade } from '../app/facade/useAppFacade'
import { useAppRuntime } from '../app/runtime'
import { useHotkeys } from '../composables/useHotkeys'
import { useAppSessionStore } from '../store/appSession'
import { useGlobalSearchStore } from '../store/globalSearch'
import type { CodexControlStatusEvent } from '../../../shared/types/models'

const emit = defineEmits<{
  'close-request': []
}>()

const app = useAppFacade()
const { isArchiveTaskViewActive: isArchiveActive } = app
const appSessionStore = useAppSessionStore()
const globalSearchStore = useGlobalSearchStore()
const windowService = useAppRuntime().window
const { hotkeyConfig } = useHotkeys()

const isAlwaysOnTop = ref(false)
let stopAlwaysOnTopListener: (() => void) | undefined
const stopCodexControlStatusListener = ref<(() => void) | null>(null)
const codexStatus = ref<CodexControlStatusEvent | null>(null)
let codexStatusTimer: ReturnType<typeof setTimeout> | null = null

const isMac = computed(() => navigator.platform.toLowerCase().includes('mac'))
const globalSearchShortcutLabel = computed(() => hotkeyConfig.openGlobalSearch.label)
const isSettingsActive = computed(() => appSessionStore.currentMainView === 'settings')

const codexStatusVisible = computed(() => codexStatus.value !== null)
const codexStatusVariant = computed(() =>
  codexStatus.value?.status === 'changed' ? 'changed' : 'running'
)
const codexStatusLabel = computed(() =>
  codexStatus.value?.status === 'changed' ? '已更新' : '操作中'
)
const codexStatusTitle = computed(() => {
  const current = codexStatus.value
  if (!current) return ''
  const action =
    current.method === 'applyTaskOperations'
      ? current.operationCount > 0
        ? `整理 ${current.operationCount} 项`
        : '整理待办'
      : '读取待办'
  const prefix = current.status === 'changed' ? 'Codex 已更新' : 'Codex 正在操作'
  return `${prefix}：${action}`
})

function clearCodexStatusTimer(): void {
  if (!codexStatusTimer) return
  clearTimeout(codexStatusTimer)
  codexStatusTimer = null
}

function scheduleCodexStatusClear(delayMs: number): void {
  clearCodexStatusTimer()
  codexStatusTimer = setTimeout(() => {
    codexStatus.value = null
    codexStatusTimer = null
  }, delayMs)
}

function handleCodexControlStatus(payload: CodexControlStatusEvent): void {
  if (payload.status === 'running') {
    clearCodexStatusTimer()
    codexStatus.value = payload
    return
  }

  if (payload.status === 'changed') {
    codexStatus.value = payload
    scheduleCodexStatusClear(3200)
    return
  }

  scheduleCodexStatusClear(700)
}

function handleOpenGlobalSearch() {
  globalSearchStore.open({ scope: 'all' })
}

function handleToggleSettings() {
  if (isSettingsActive.value) {
    appSessionStore.setCurrentMainView('tasks')
    return
  }

  appSessionStore.setCurrentMainView('settings')
}

function handleTogglePin() {
  if (windowService.isAvailable) {
    windowService.toggleAlwaysOnTop()
  }
}

function handleMinimize() {
  if (windowService.isAvailable) {
    windowService.minimize()
  }
}

function handleClose() {
  emit('close-request')
}

onMounted(() => {
  if (windowService.isAvailable) {
    let receivedPinChange = false
    stopAlwaysOnTopListener = windowService.onAlwaysOnTopChanged((flag) => {
      receivedPinChange = true
      isAlwaysOnTop.value = flag
    })
    void windowService
      .getAlwaysOnTop()
      .then((flag) => {
        if (stopAlwaysOnTopListener && !receivedPinChange) isAlwaysOnTop.value = flag
      })
      .catch((error) => console.warn('读取窗口置顶状态失败', error))
    stopCodexControlStatusListener.value =
      windowService.onCodexControlStatusChanged(handleCodexControlStatus)
  }
})

onUnmounted(() => {
  stopAlwaysOnTopListener?.()
  stopAlwaysOnTopListener = undefined
  stopCodexControlStatusListener.value?.()
  clearCodexStatusTimer()
})
</script>

<style scoped lang="scss">
@use '../styles/variables' as *;

/* 无底线、融于纯白纸页顶部的极简拖拽工具条 */
.sheet-topbar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 36px;
  padding: 2px 14px 0 22px;
  background: transparent;
  user-select: none;
  flex-shrink: 0;
  -webkit-app-region: drag;

  &--mac {
    height: 38px;
    padding: 4px 14px 0 74px;
  }

  @media (max-width: 320px) {
    &:not(.sheet-topbar--mac) {
      padding-inline: 10px 8px;
    }
  }
}

.sheet-topbar__left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
}

.sheet-topbar__brand {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: $text-muted;
  white-space: nowrap;
}

.sheet-topbar__brand-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: $text-secondary;
  flex-shrink: 0;
}

.sheet-topbar__codex {
  -webkit-app-region: no-drag;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 8px;
  border-radius: 999px;
  background: $bg-subtle;
  border: 1px solid $border-subtle;
  color: $text-secondary;
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;

  &--changed {
    border-color: rgba(var(--status-success-rgb), 0.24);
    background: rgba(var(--status-success-rgb), 0.08);
    color: $success-color;
  }
}

.sheet-topbar__codex-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: $signal-color;
  flex-shrink: 0;

  .sheet-topbar__codex--changed & {
    background: $success-color;
  }
}

.sheet-topbar__tools {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
}

.sheet-topbar__icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: $text-muted;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast;

  &:hover {
    background: $bg-subtle;
    color: $text-primary;
  }

  &--active {
    background: rgba(var(--ink-rgb), 0.08);
    color: $text-primary;

    &:hover {
      background: rgba(var(--ink-rgb), 0.12);
    }
  }
}

.sheet-topbar__divider {
  width: 1px;
  height: 13px;
  margin: 0 3px;
  background: $border-subtle;
}

.sheet-topbar__pin:not(.sheet-topbar__icon-btn--active) svg {
  transform: rotate(45deg);
}

.sheet-topbar__win-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: $text-muted;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast;

  &:hover {
    background: $bg-subtle;
    color: $text-primary;
  }

  &--close:hover {
    background: $danger-color;
    color: var(--accent-on-ink);
  }
}
</style>
