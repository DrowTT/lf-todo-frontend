<script setup lang="ts">
import {
  computed,
  markRaw,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  watch,
  type ComponentPublicInstance
} from 'vue'
import { storeToRefs } from 'pinia'
import draggable from 'vuedraggable'
import { Archive, Clock3, Inbox, ListTodo, Plus, Search, Settings } from 'lucide-vue-next'
import type { Category, CodexControlStatusEvent } from '../../../shared/types/models'
import { useAppFacade } from '../app/facade/useAppFacade'
import { useAppRuntime } from '../app/runtime'
import { useContextMenu } from '../composables/useContextMenu'
import { useHotkeys } from '../composables/useHotkeys'
import { useTaskMoveDrag } from '../composables/useTaskMoveDrag'
import { useAppSessionStore } from '../store/appSession'
import { useGlobalSearchStore } from '../store/globalSearch'
import { usePomodoroStore } from '../store/pomodoro'
import { isPlainEnterKey, isPlainEscapeKey } from '../utils/ime'
import {
  ARCHIVE_TASK_VIEW_DESCRIPTION,
  ARCHIVE_TASK_VIEW_LABEL,
  INBOX_CAPTURE_DESCRIPTION,
  INBOX_CAPTURE_LABEL,
  ALL_TASKS_VIEW_DESCRIPTION,
  ALL_TASKS_VIEW_LABEL
} from '../utils/taskNavigation'

const app = useAppFacade()
const appSessionStore = useAppSessionStore()
const globalSearchStore = useGlobalSearchStore()
const pomodoroStore = usePomodoroStore()
const { isRunning: isPomodoroRunning, formattedRemaining: pomodoroRemaining } =
  storeToRefs(pomodoroStore)
const { hotkeyConfig } = useHotkeys()
const runtime = useAppRuntime()
const windowService = runtime.window

const {
  categories,
  activeTaskCategoryId,
  currentMainView,
  pendingCounts,
  inboxCategory,
  isArchiveTaskViewActive,
  isAllTasksView
} = app
const { confirm } = runtime.confirm
const {
  menu: contextMenu,
  menuRef: contextMenuRef,
  open: openContextMenu,
  close: closeContextMenu,
  reposition: repositionContextMenu
} = useContextMenu<number>()
const {
  dragTaskId,
  dragSourceCategoryId,
  hoverCategoryId,
  isDraggingTask,
  setHoverCategory,
  markDropHandled
} = useTaskMoveDrag()

const isMac = computed(() => navigator.platform.toLowerCase().includes('mac'))
const globalSearchShortcutLabel = computed(() => hotkeyConfig.openGlobalSearch.label)

// Codex 外部控制状态提示
const stopCodexControlStatusListener = ref<(() => void) | null>(null)
const codexStatus = ref<CodexControlStatusEvent | null>(null)
let codexStatusTimer: ReturnType<typeof setTimeout> | null = null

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

const newCategoryName = ref('')
const isAdding = ref(false)
const inputRef = ref<HTMLInputElement | null>(null)
const categoryDragStartOrder = ref<number[]>([])

const editingCategoryId = ref<number | null>(null)
const editingName = ref('')
const editInputRef = ref<HTMLInputElement | null>(null)
const setEditInputRef = (element: Element | ComponentPublicInstance | null) => {
  editInputRef.value = element instanceof HTMLInputElement ? element : null
}

const isArchiveActive = computed(
  () => currentMainView.value === 'tasks' && isArchiveTaskViewActive.value
)
const systemEntryIcons = {
  all: markRaw(ListTodo),
  inbox: markRaw(Inbox),
  archive: markRaw(Archive)
}

const customCategories = computed(() => categories.value.filter((category) => !category.is_system))
const draggableCustomCategories = computed({
  get: () => customCategories.value,
  set: (value: Category[]) => {
    const systemCategories = categories.value.filter((category) => category.is_system)
    categories.value = [...systemCategories, ...value]
  }
})
const isCategoryDragDisabled = computed(
  () =>
    editingCategoryId.value !== null || isAdding.value || app.categoryStore.isReorderingCategories
)

const inboxEntry = computed(() => {
  const inboxId = inboxCategory.value?.id ?? null

  return {
    key: 'inbox',
    label: INBOX_CAPTURE_LABEL,
    description: INBOX_CAPTURE_DESCRIPTION,
    icon: systemEntryIcons.inbox,
    badge: inboxId === null ? 0 : (pendingCounts.value[inboxId] ?? 0),
    dropCategoryId: inboxId,
    active: currentMainView.value === 'tasks' && activeTaskCategoryId.value === inboxId,
    onClick: () => {
      if (inboxId !== null) {
        void app.selectCategory(inboxId)
      }
    }
  }
})

const systemEntries = computed(() => [
  {
    key: 'all',
    label: ALL_TASKS_VIEW_LABEL,
    description: ALL_TASKS_VIEW_DESCRIPTION,
    icon: systemEntryIcons.all,
    badge: app.allPendingCount.value,
    dropCategoryId: null,
    active: currentMainView.value === 'tasks' && isAllTasksView.value,
    onClick: () => {
      void app.selectAllTasksView()
    }
  },
  inboxEntry.value,
  {
    key: 'archive',
    label: ARCHIVE_TASK_VIEW_LABEL,
    description: ARCHIVE_TASK_VIEW_DESCRIPTION,
    icon: systemEntryIcons.archive,
    badge: 0,
    dropCategoryId: null,
    active: isArchiveActive.value,
    onClick: () => {
      void handleSelectArchive()
    }
  }
])
const contextMenuStyle = computed(() => ({
  left: `${contextMenu.value.x}px`,
  top: `${contextMenu.value.y}px`,
  maxHeight:
    contextMenu.value.maxHeight === null ? undefined : `${contextMenu.value.maxHeight}px`,
  maxWidth: contextMenu.value.maxWidth === null ? undefined : `${contextMenu.value.maxWidth}px`
}))

const handleOpenGlobalSearch = () => {
  globalSearchStore.open({ scope: 'all' })
}

const switchToPomodoro = () => {
  appSessionStore.setCurrentMainView('pomodoro')
}

const switchToSettings = () => {
  appSessionStore.setCurrentMainView('settings')
}

const handleAddCategory = async () => {
  const trimmed = newCategoryName.value.trim()
  if (!trimmed) {
    cancelAddCategory()
    return
  }

  await app.addCategory(trimmed)
  newCategoryName.value = ''
  isAdding.value = false
}

const startAdding = async () => {
  isAdding.value = true
  await nextTick()
  inputRef.value?.focus()
}

const cancelAddCategory = () => {
  isAdding.value = false
  newCategoryName.value = ''
}

const handleSelectCategory = (categoryId: number) => {
  if (isDraggingTask.value) {
    return
  }

  void app.selectCategory(categoryId)
}

const handleSelectArchive = async () => {
  if (isDraggingTask.value) {
    return
  }

  if (isArchiveActive.value) {
    return
  }

  await app.selectArchivePane()
}

function handleSelectSystemEntry(onClick: () => void) {
  if (isDraggingTask.value) {
    return
  }

  onClick()
}

const handleDeleteCategory = async () => {
  if (contextMenu.value.data === null) return

  const category = categories.value.find((item) => item.id === contextMenu.value.data)
  if (!category || category.is_system) {
    closeContextMenu()
    return
  }

  const confirmed = await confirm('确认删除该分类及其所有待办吗？')
  if (confirmed) {
    await app.deleteCategory(contextMenu.value.data)
  }

  closeContextMenu()
}

const handleRenameClick = async () => {
  if (contextMenu.value.data === null) return

  const category = categories.value.find((item) => item.id === contextMenu.value.data)
  if (!category || category.is_system) {
    closeContextMenu()
    return
  }

  editingCategoryId.value = category.id
  editingName.value = category.name
  closeContextMenu()
  await nextTick()
  requestAnimationFrame(() => {
    editInputRef.value?.focus()
    editInputRef.value?.select()
  })
}

const handleRenameConfirm = async () => {
  if (editingCategoryId.value !== null && editingName.value.trim()) {
    await app.updateCategory(editingCategoryId.value, editingName.value.trim())
  }

  cancelRename()
}

const handleRenameKeydown = (event: KeyboardEvent) => {
  if (isPlainEnterKey(event)) {
    event.preventDefault()
    void handleRenameConfirm()
    return
  }

  if (isPlainEscapeKey(event)) {
    event.preventDefault()
    cancelRename()
  }
}

const handleCreateKeydown = (event: KeyboardEvent) => {
  if (isPlainEnterKey(event)) {
    event.preventDefault()
    void handleAddCategory()
    return
  }

  if (isPlainEscapeKey(event)) {
    event.preventDefault()
    cancelAddCategory()
  }
}

function handleCategoryDragStart() {
  categoryDragStartOrder.value = customCategories.value.map((category) => category.id)
}

async function handleCategoryDragEnd() {
  const previousOrderedIds = categoryDragStartOrder.value
  categoryDragStartOrder.value = []

  const orderedIds = customCategories.value.map((category) => category.id)
  if (
    previousOrderedIds.length === orderedIds.length &&
    previousOrderedIds.every((id, index) => id === orderedIds[index])
  ) {
    return
  }

  await app.reorderCategories(previousOrderedIds)
}

const cancelRename = () => {
  editingCategoryId.value = null
  editingName.value = ''
}

function handleCategoryContextMenu(event: MouseEvent, category: Category) {
  if (category.is_system) {
    return
  }

  openContextMenu(event, category.id)
}

function canAcceptTaskDrop(categoryId: number | null): categoryId is number {
  return (
    categoryId !== null &&
    isDraggingTask.value &&
    dragTaskId.value !== null &&
    dragSourceCategoryId.value !== categoryId
  )
}

function handleTaskDragEnter(event: DragEvent, categoryId: number | null) {
  if (!canAcceptTaskDrop(categoryId)) {
    return
  }

  event.preventDefault()
  setHoverCategory(categoryId)
}

function handleTaskDragOver(event: DragEvent, categoryId: number | null) {
  if (!canAcceptTaskDrop(categoryId)) {
    return
  }

  event.preventDefault()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move'
  }
  setHoverCategory(categoryId)
}

function handleTaskDragLeave(event: DragEvent, categoryId: number | null) {
  if (!canAcceptTaskDrop(categoryId) || hoverCategoryId.value !== categoryId) {
    return
  }

  const currentTarget = event.currentTarget
  if (!(currentTarget instanceof HTMLElement)) {
    setHoverCategory(null)
    return
  }

  const nextTarget = document.elementFromPoint(event.clientX, event.clientY)
  if (nextTarget && currentTarget.contains(nextTarget)) {
    return
  }

  setHoverCategory(null)
}

function handleTaskDrop(event: DragEvent, categoryId: number | null) {
  if (!canAcceptTaskDrop(categoryId)) {
    return
  }

  event.preventDefault()
  setHoverCategory(null)
  markDropHandled(categoryId)
}

watch(isDraggingTask, (dragging) => {
  if (!dragging) {
    setHoverCategory(null)
  }
})

watch(contextMenuRef, (element) => {
  if (element && contextMenu.value.visible) {
    repositionContextMenu()
  }
})

onMounted(() => {
  if (windowService.isAvailable) {
    stopCodexControlStatusListener.value =
      windowService.onCodexControlStatusChanged(handleCodexControlStatus)
  }
})

onUnmounted(() => {
  stopCodexControlStatusListener.value?.()
  clearCodexStatusTimer()
})
</script>

<template>
  <aside class="sidebar">
    <!-- 通顶窗口拖拽安全区（macOS 预留红绿灯空间，Windows 展示轻量品牌名） -->
    <div class="sidebar__chrome" :class="{ 'sidebar__chrome--mac': isMac }">
      <div v-if="!isMac" class="sidebar__brand">
        <span class="sidebar__brand-dot"></span>
        <span>极简待办</span>
      </div>
      <div
        v-if="codexStatusVisible"
        class="sidebar__codex"
        :class="`sidebar__codex--${codexStatusVariant}`"
        :title="codexStatusTitle"
      >
        <span class="sidebar__codex-dot"></span>
        <span>{{ codexStatusLabel }}</span>
      </div>
    </div>

    <!-- 全局搜索触发条（跨分类、跨归档） -->
    <div class="sidebar__search-wrap">
      <button
        type="button"
        class="sidebar__search"
        :title="`全局搜索（${globalSearchShortcutLabel}）`"
        @click="handleOpenGlobalSearch"
      >
        <Search :size="14" class="sidebar__search-icon" />
        <span class="sidebar__search-text">全局搜索</span>
        <kbd class="sidebar__search-key">{{ globalSearchShortcutLabel }}</kbd>
      </button>
    </div>

    <!-- 中部导航滚区（去外层白框套娃，呼吸感排布） -->
    <div class="sidebar__scroll">
      <section class="sidebar__section">
        <div class="sidebar__section-header">
          <span class="sidebar__section-label">视图</span>
        </div>
        <ul class="sidebar__list">
          <li
            v-for="entry in systemEntries"
            :key="entry.key"
            class="nav-item nav-item--system"
            :class="{
              'nav-item--active': entry.active,
              'nav-item--drop-target':
                entry.dropCategoryId !== null && hoverCategoryId === entry.dropCategoryId,
              'nav-item--drop-disabled':
                isDraggingTask &&
                entry.dropCategoryId !== null &&
                dragSourceCategoryId === entry.dropCategoryId
            }"
            :data-category-drop-id="entry.dropCategoryId ?? undefined"
            @click="handleSelectSystemEntry(entry.onClick)"
            @dragenter="handleTaskDragEnter($event, entry.dropCategoryId)"
            @dragover="handleTaskDragOver($event, entry.dropCategoryId)"
            @dragleave="handleTaskDragLeave($event, entry.dropCategoryId)"
            @drop="handleTaskDrop($event, entry.dropCategoryId)"
          >
            <component
              :is="entry.icon"
              class="nav-item__icon"
              :size="15"
              :stroke-width="entry.active ? 2 : 1.75"
            />
            <span class="nav-item__name" :title="entry.description">{{ entry.label }}</span>
            <span v-if="entry.badge" class="nav-item__count">{{ entry.badge }}</span>
          </li>
        </ul>
      </section>

      <section class="sidebar__section">
        <div class="sidebar__section-header">
          <span class="sidebar__section-label">分类</span>
          <button
            v-tooltip="'新建分类'"
            type="button"
            class="sidebar__add-btn"
            aria-label="新建分类"
            @click="startAdding"
          >
            <Plus :size="14" :stroke-width="2" />
          </button>
        </div>

        <draggable
          v-model="draggableCustomCategories"
          tag="ul"
          item-key="id"
          class="sidebar__list"
          ghost-class="nav-item--ghost"
          drag-class="nav-item--dragging"
          :animation="180"
          :disabled="isCategoryDragDisabled"
          @start="handleCategoryDragStart"
          @end="handleCategoryDragEnd"
        >
          <template #item="{ element: category }">
            <li
              class="nav-item nav-item--category"
              :class="{
                'nav-item--active':
                  currentMainView === 'tasks' &&
                  activeTaskCategoryId === category.id &&
                  editingCategoryId !== category.id,
                'nav-item--editing': editingCategoryId === category.id,
                'nav-item--drop-target': hoverCategoryId === category.id,
                'nav-item--drop-disabled':
                  isDraggingTask && dragSourceCategoryId === category.id,
                'nav-item--reordering': app.categoryStore.isReorderingCategories
              }"
              :data-category-drop-id="category.id"
              @click="editingCategoryId !== category.id && handleSelectCategory(category.id)"
              @contextmenu="handleCategoryContextMenu($event, category)"
              @dragenter="handleTaskDragEnter($event, category.id)"
              @dragover="handleTaskDragOver($event, category.id)"
              @dragleave="handleTaskDragLeave($event, category.id)"
              @drop="handleTaskDrop($event, category.id)"
            >
              <span class="nav-item__dot" aria-hidden="true"></span>
              <input
                v-if="editingCategoryId === category.id"
                :ref="setEditInputRef"
                v-model="editingName"
                class="nav-item__input"
                maxlength="6"
                @keydown="handleRenameKeydown"
                @blur="cancelRename"
                @click.stop
              />
              <template v-else>
                <span class="nav-item__name">{{ category.name }}</span>
                <span v-if="pendingCounts[category.id]" class="nav-item__count">
                  {{ pendingCounts[category.id] }}
                </span>
              </template>
            </li>
          </template>

          <template #footer>
            <li v-if="isAdding" class="nav-item nav-item--category nav-item--editing">
              <span class="nav-item__dot" aria-hidden="true"></span>
              <input
                ref="inputRef"
                v-model="newCategoryName"
                class="nav-item__input"
                placeholder="输入分类名称..."
                maxlength="6"
                autofocus
                @keydown="handleCreateKeydown"
                @blur="handleAddCategory"
              />
            </li>
          </template>
        </draggable>
      </section>
    </div>

    <!-- 底部功能工具栏（吸收原独立 ActivityBar） -->
    <footer class="sidebar__footer">
      <button
        type="button"
        class="sidebar__tool"
        :class="{ 'sidebar__tool--active': currentMainView === 'pomodoro' }"
        title="番茄钟"
        @click="switchToPomodoro"
      >
        <Clock3 :size="15" :stroke-width="currentMainView === 'pomodoro' ? 2 : 1.75" />
        <span class="sidebar__tool-label">番茄钟</span>
        <span v-if="isPomodoroRunning" class="sidebar__pomo-live">
          <span class="sidebar__pomo-dot"></span>
          <span class="sidebar__pomo-time">{{ pomodoroRemaining }}</span>
        </span>
      </button>

      <button
        v-tooltip="'设置'"
        type="button"
        class="sidebar__icon-tool"
        :class="{ 'sidebar__icon-tool--active': currentMainView === 'settings' }"
        aria-label="设置"
        @click="switchToSettings"
      >
        <Settings :size="15" :stroke-width="currentMainView === 'settings' ? 2 : 1.75" />
      </button>
    </footer>

    <Teleport to="body">
      <div
        v-if="contextMenu.visible"
        ref="contextMenuRef"
        class="context-menu"
        :style="contextMenuStyle"
        @click.stop
      >
        <button class="context-menu__item" @click="handleRenameClick">重命名</button>
        <div class="context-menu__divider"></div>
        <button class="context-menu__item context-menu__item--danger" @click="handleDeleteCategory">
          删除分类
        </button>
      </div>
    </Teleport>
  </aside>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.sidebar {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: $bg-sidebar;
  border-right: 1px solid $border-subtle;
  user-select: none;
  box-sizing: border-box;
}

.sidebar__chrome {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 40px;
  padding: 0 14px;
  flex-shrink: 0;
  -webkit-app-region: drag;

  &--mac {
    height: 44px;
    padding-left: 78px;
    justify-content: flex-end;
  }
}

.sidebar__brand {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.03em;
  color: $text-secondary;
}

.sidebar__brand-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: $text-primary;
  flex-shrink: 0;
}

.sidebar__codex {
  -webkit-app-region: no-drag;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  border: 1px solid $border-color;
  color: $text-secondary;
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;

  &--changed {
    border-color: rgba($success-color, 0.24);
    background: rgba($success-color, 0.08);
    color: $success-color;
  }
}

.sidebar__codex-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: $signal-color;
  flex-shrink: 0;

  .sidebar__codex--changed & {
    background: $success-color;
  }
}

.sidebar__search-wrap {
  padding: 2px 10px 10px;
  flex-shrink: 0;
}

.sidebar__search {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 32px;
  padding: 0 9px 0 10px;
  border: 1px solid rgba(24, 24, 27, 0.07);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.72);
  color: $text-muted;
  font-size: $font-sm;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    border-color $transition-fast,
    color $transition-fast,
    box-shadow $transition-fast;

  &:hover {
    background: $bg-elevated;
    border-color: rgba(24, 24, 27, 0.12);
    color: $text-secondary;
    box-shadow: $shadow-sm;
  }
}

.sidebar__search-icon {
  flex-shrink: 0;
  color: $text-muted;
}

.sidebar__search-text {
  flex: 1;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sidebar__search-key {
  flex-shrink: 0;
  padding: 2px 5px;
  border-radius: 5px;
  background: rgba(24, 24, 27, 0.05);
  color: $text-muted;
  font-family: inherit;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.1;
}

.sidebar__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  padding: 2px 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.sidebar__section {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sidebar__section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 8px 4px;
}

.sidebar__section-label {
  font-size: 11px;
  font-weight: 600;
  color: $text-muted;
  letter-spacing: 0.04em;
}

.sidebar__add-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: $text-muted;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast;

  &:hover {
    background: rgba(24, 24, 27, 0.06);
    color: $text-primary;
  }
}

.sidebar__list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 32px;
  padding: 6px 9px;
  border-radius: 8px;
  background: transparent;
  color: $text-secondary;
  font-size: $font-md;
  font-weight: 450;
  cursor: pointer;
  box-sizing: border-box;
  transition:
    background-color $transition-fast,
    color $transition-fast,
    box-shadow $transition-fast;

  &:hover {
    background: rgba(24, 24, 27, 0.045);
    color: $text-primary;
  }

  &--active {
    background: rgba(255, 255, 255, 0.94);
    color: $text-primary;
    font-weight: 600;
    box-shadow:
      0 1px 2px rgba(24, 24, 27, 0.05),
      inset 0 0 0 1px rgba(24, 24, 27, 0.05);

    &:hover {
      background: rgba(255, 255, 255, 0.98);
    }

    .nav-item__icon {
      color: $text-primary;
    }

    .nav-item__dot {
      background: $text-primary;
      opacity: 1;
    }

    .nav-item__count {
      color: $text-secondary;
    }
  }

  &--editing {
    background: $bg-elevated;
    box-shadow:
      inset 0 0 0 1px rgba(24, 24, 27, 0.22),
      $shadow-sm;
    cursor: text;

    &:hover {
      background: $bg-elevated;
    }
  }

  &--drop-target {
    background: $signal-soft;
    color: $text-primary;
    box-shadow: inset 0 0 0 1px $signal-border;
  }

  &--drop-disabled {
    opacity: 0.65;
  }

  &--reordering {
    cursor: wait;
  }

  &--dragging {
    opacity: 0.96;
    background: $bg-elevated;
    box-shadow:
      inset 0 0 0 1px rgba(24, 24, 27, 0.1),
      $shadow-md;
    z-index: 5;
  }

  &--ghost {
    opacity: 0.35;
    background: $accent-soft;
  }

  &__icon {
    flex-shrink: 0;
    color: $text-muted;
    transition: color $transition-fast;
  }

  &__dot {
    width: 5px;
    height: 5px;
    margin: 0 5px;
    border-radius: 50%;
    background: $text-muted;
    opacity: 0.5;
    flex-shrink: 0;
    transition:
      background-color $transition-fast,
      opacity $transition-fast;
  }

  &__name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: 1.4;
  }

  &__count {
    flex-shrink: 0;
    font-size: $font-xs;
    font-weight: 500;
    color: $text-muted;
    font-variant-numeric: tabular-nums;
    padding-left: 4px;
  }

  &__input {
    flex: 1;
    min-width: 0;
    height: 20px;
    padding: 0;
    border: none;
    background: transparent;
    color: $text-primary;
    font-size: inherit;
    font-family: inherit;
    font-weight: 500;
    line-height: 20px;
    outline: none;

    &::placeholder {
      color: $text-muted;
      font-weight: 400;
    }
  }
}

.sidebar__footer {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px 10px 10px;
  border-top: 1px solid $border-subtle;
  flex-shrink: 0;
}

.sidebar__tool {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 9px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: $text-secondary;
  font-size: $font-sm;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast,
    box-shadow $transition-fast;

  &:hover {
    background: rgba(24, 24, 27, 0.045);
    color: $text-primary;
  }

  &--active {
    background: rgba(255, 255, 255, 0.94);
    color: $text-primary;
    font-weight: 600;
    box-shadow:
      0 1px 2px rgba(24, 24, 27, 0.05),
      inset 0 0 0 1px rgba(24, 24, 27, 0.05);

    &:hover {
      background: rgba(255, 255, 255, 0.98);
    }
  }
}

.sidebar__tool-label {
  flex: 1;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sidebar__pomo-live {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  color: $success-color;
  font-variant-numeric: tabular-nums;
}

.sidebar__pomo-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: $success-color;
  animation: sidebar-pomo-pulse 1.8s ease-in-out infinite;
}

@keyframes sidebar-pomo-pulse {
  0%,
  100% {
    opacity: 0.55;
    box-shadow: 0 0 0 0 rgba($success-color, 0.35);
  }
  50% {
    opacity: 1;
    box-shadow: 0 0 0 4px rgba($success-color, 0);
  }
}

.sidebar__icon-tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: $text-muted;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast,
    box-shadow $transition-fast;

  &:hover {
    background: rgba(24, 24, 27, 0.045);
    color: $text-primary;
  }

  &--active {
    background: rgba(255, 255, 255, 0.94);
    color: $text-primary;
    box-shadow:
      0 1px 2px rgba(24, 24, 27, 0.05),
      inset 0 0 0 1px rgba(24, 24, 27, 0.05);

    &:hover {
      background: rgba(255, 255, 255, 0.98);
    }
  }
}

.context-menu {
  position: fixed;
  z-index: $z-context-menu;
  -webkit-app-region: no-drag;
  min-width: 140px;
  max-width: calc(100vw - 24px);
  max-height: calc(100vh - 24px);
  padding: $spacing-xs;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  border: $glass-border;
  border-radius: $radius-lg;
  background: $glass-bg;
  backdrop-filter: $glass-blur;
  -webkit-backdrop-filter: $glass-blur;
  box-shadow: $shadow-popover;

  &__item {
    display: block;
    width: 100%;
    padding: $spacing-sm $spacing-md;
    border: none;
    border-radius: $radius-sm;
    background: transparent;
    color: $text-primary;
    font-size: $font-sm;
    text-align: left;
    cursor: pointer;
    transition: background-color $transition-fast;

    &:hover {
      background: $bg-subtle;
    }

    &--danger {
      color: $danger-color;

      &:hover {
        background: rgba($danger-color, 0.1);
      }
    }
  }

  &__divider {
    height: 1px;
    margin: $spacing-xs 0;
    background: $border-subtle;
  }
}
</style>
