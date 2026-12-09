<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import draggable from 'vuedraggable'
import { ClipboardList, Sparkles } from 'lucide-vue-next'
import { useAppFacade } from '../app/facade/useAppFacade'
import { useAppRuntime } from '../app/runtime'
import { useTaskDragAutoScroll } from '../composables/useTaskDragAutoScroll'
import { FOCUS_SEARCH_EVENT } from '../composables/useHotkeys'
import { useContextMenu } from '../composables/useContextMenu'
import { useTaskMoveDrag } from '../composables/useTaskMoveDrag'
import { useGlobalSearchStore } from '../store/globalSearch'
import { useTaskStore } from '../store/task'
import type { Task } from '../../../shared/types/models'
import { getCategoryDisplayName } from '../utils/taskNavigation'
import ArchiveView from './ArchiveView.vue'
import TaskMoveContextMenu from './TaskMoveContextMenu.vue'
import TaskPanelHeader from './TaskPanelHeader.vue'
import TodoInput from './TodoInput.vue'
import TodoItem from './TodoItem.vue'

const app = useAppFacade()
const { tasks, isLoading, selectedTaskView, isArchiveTaskViewActive } = app
const { confirm } = useAppRuntime().confirm
const taskStore = useTaskStore()
const globalSearchStore = useGlobalSearchStore()
useTaskDragAutoScroll()

const dragStartOrder = ref<number[]>([])
const searchQuery = ref('')
const isSearchExpanded = ref(false)
const taskPanelHeader = ref<{ focusSearch: () => void } | null>(null)
const {
  menu: taskContextMenu,
  menuRef: taskContextMenuRef,
  open: openTaskContextMenu,
  close: closeTaskContextMenu,
  reposition: repositionTaskContextMenu
} = useContextMenu<{ taskId: number }>()
const { dragTaskId, dropHandled, dropCategoryId, startTaskMoveDrag, clearTaskMoveDrag } =
  useTaskMoveDrag()

const isArchivePane = computed(() => isArchiveTaskViewActive.value)
const currentViewTitle = computed(() => app.currentTaskViewLabel.value)
const isAllTasksView = computed(() => app.isAllTasksView.value)
const isSystemTaskView = computed(() => app.isSystemTaskViewActive.value)
const hasTaskScope = computed(() => app.currentTaskScopeKey.value !== null)
const normalizedSearchQuery = computed(() => searchQuery.value.trim().toLocaleLowerCase())
const hasActiveSearch = computed(() => normalizedSearchQuery.value.length > 0)
const canDragSortTasks = computed(() => !hasActiveSearch.value && !isSystemTaskView.value)
const currentPendingCount = computed(() => {
  if (isAllTasksView.value) {
    return app.allPendingCount.value
  }

  return tasks.value.filter((task) => !task.is_completed && task.parent_id === null).length
})
const completedCount = computed(() => tasks.value.filter((task) => task.is_completed).length)
const filteredTasks = computed(() => {
  if (!normalizedSearchQuery.value) {
    return tasks.value
  }

  return tasks.value.filter((task) =>
    task.content.toLocaleLowerCase().includes(normalizedSearchQuery.value)
  )
})
const taskContextMenuTask = computed(() => {
  const taskId = taskContextMenu.value.data?.taskId
  if (taskId === undefined) {
    return null
  }

  return tasks.value.find((task) => task.id === taskId) ?? null
})
const taskMoveTargets = computed(() => {
  const task = taskContextMenuTask.value
  if (!task) {
    return []
  }

  return app.categories.value
    .filter((category) => category.id !== task.category_id)
    .map((category) => ({
      id: category.id,
      label: getCategoryDisplayName(category)
    }))
})
const archiveCompletedTitle = computed(() =>
  isSystemTaskView.value ? `归档“${currentViewTitle.value}”视图中的已完成任务` : '归档当前分类中的已完成任务'
)
const archiveCompletedLabel = computed(() =>
  isSystemTaskView.value
    ? `归档全部已完成 (${completedCount.value})`
    : `归档已完成 (${completedCount.value})`
)
const archiveCompletedConfirmText = computed(() =>
  isSystemTaskView.value
    ? `确认归档“${currentViewTitle.value}”视图中的 ${completedCount.value} 个已完成待办吗？`
    : `确认归档当前分类中的 ${completedCount.value} 个已完成待办吗？`
)
const taskContextMenuStyle = computed(() => ({
  left: `${taskContextMenu.value.x}px`,
  top: `${taskContextMenu.value.y}px`,
  maxHeight:
    taskContextMenu.value.maxHeight === null ? undefined : `${taskContextMenu.value.maxHeight}px`,
  maxWidth:
    taskContextMenu.value.maxWidth === null ? undefined : `${taskContextMenu.value.maxWidth}px`
}))

const draggableTasks = computed({
  get: () => taskStore.tasks,
  set: (value) => {
    taskStore.tasks = value
  }
})

const handleArchiveCompleted = async () => {
  const confirmed = await confirm(archiveCompletedConfirmText.value)
  if (confirmed) {
    await app.archiveCompletedTasks()
  }
}

function resolveDraggedTask(oldIndex?: number): Task | null {
  if (oldIndex === undefined || oldIndex < 0) {
    return null
  }

  return taskStore.tasks[oldIndex] ?? null
}

const onDragStart = (event: { oldIndex?: number }) => {
  dragStartOrder.value = taskStore.tasks.map((task) => task.id)

  const draggedTask = resolveDraggedTask(event.oldIndex)
  if (draggedTask) {
    startTaskMoveDrag(draggedTask)
    return
  }

  clearTaskMoveDrag()
}

const onDragEnd = async () => {
  const wasDroppedToCategory = dropHandled.value
  const draggedTaskId = dragTaskId.value
  const targetCategoryId = dropCategoryId.value

  if (!wasDroppedToCategory && !isSystemTaskView.value) {
    await app.reorderTasks(dragStartOrder.value)
  }

  clearTaskMoveDrag()
  dragStartOrder.value = []

  if (wasDroppedToCategory && draggedTaskId !== null && targetCategoryId !== null) {
    await app.moveTaskToCategory(draggedTaskId, targetCategoryId)
  }
}

function handleTaskDragSetData(dataTransfer: DataTransfer) {
  dataTransfer.effectAllowed = 'move'
  dataTransfer.setData('text/plain', 'lf-todo-task')
}

function handleFocusSearchRequested() {
  taskPanelHeader.value?.focusSearch()
}

function handleTaskContextMenu(event: MouseEvent, task: Task) {
  openTaskContextMenu(event, { taskId: task.id })
}

async function handleMoveTaskToCategory(targetCategoryId: number) {
  const taskId = taskContextMenu.value.data?.taskId
  closeTaskContextMenu()

  if (taskId === undefined) {
    return
  }

  await app.moveTaskToCategory(taskId, targetCategoryId)
}

watch(selectedTaskView, () => {
  searchQuery.value = ''
  isSearchExpanded.value = false
  closeTaskContextMenu()
})

watch(taskContextMenuTask, (task) => {
  if (!task && taskContextMenu.value.visible) {
    closeTaskContextMenu()
  }
})

watch(taskContextMenuRef, (element) => {
  if (element && taskContextMenu.value.visible) {
    repositionTaskContextMenu()
  }
})

watch(
  [() => globalSearchStore.pendingRevealTaskId, tasks, isArchiveTaskViewActive],
  async ([pendingRevealTaskId, , archivePaneActive]) => {
    if (archivePaneActive) return
    if (!pendingRevealTaskId) return
    if (!tasks.value.some((task) => task.id === pendingRevealTaskId)) return

    await nextTick()

    let target = document.querySelector<HTMLElement>(`[data-task-id="${pendingRevealTaskId}"]`)

    if (!target && hasActiveSearch.value) {
      searchQuery.value = ''
      isSearchExpanded.value = false
      await nextTick()
      target = document.querySelector<HTMLElement>(`[data-task-id="${pendingRevealTaskId}"]`)
    }

    if (!target) return

    target.scrollIntoView({
      block: 'center',
      behavior: 'smooth'
    })
    target.focus({ preventScroll: true })

    globalSearchStore.clearPendingReveal(pendingRevealTaskId)
    globalSearchStore.highlightTask(pendingRevealTaskId)
  },
  { flush: 'post' }
)

onMounted(() => {
  window.addEventListener(FOCUS_SEARCH_EVENT, handleFocusSearchRequested)
})

onUnmounted(() => {
  window.removeEventListener(FOCUS_SEARCH_EVENT, handleFocusSearchRequested)
  clearTaskMoveDrag()
  closeTaskContextMenu()
})
</script>

<template>
  <div class="todo-layout">
    <ArchiveView v-if="isArchivePane" />

    <div v-else class="todo-panel">
      <TaskPanelHeader
        ref="taskPanelHeader"
        v-model:search-query="searchQuery"
        v-model:search-expanded="isSearchExpanded"
        :title="currentViewTitle"
        :has-task-scope="hasTaskScope"
        :pending-count="currentPendingCount"
        :is-reordering="taskStore.isReorderingTasks"
        :completed-count="completedCount"
        :is-archiving-completed="taskStore.isArchivingCompleted"
        :archive-title="archiveCompletedTitle"
        :archive-label="archiveCompletedLabel"
        @archive-completed="handleArchiveCompleted"
      />

      <TodoInput v-if="hasTaskScope" />

      <div class="todo-panel__body">
        <div v-if="isLoading" class="todo-panel__loading">
          <div class="todo-panel__spinner">
            <div class="todo-panel__dot"></div>
            <div class="todo-panel__dot"></div>
            <div class="todo-panel__dot"></div>
          </div>
        </div>
        <template v-else>
          <div v-if="!hasTaskScope" class="todo-panel__empty">
            <div class="todo-panel__empty-glow">
              <ClipboardList class="todo-panel__empty-svg" :size="32" />
            </div>
            <div class="todo-panel__empty-title">请选择暂存区、全部或一个分类</div>
            <div class="todo-panel__empty-hint">左侧导航会把视图、分类和归档明确分开</div>
          </div>
          <div v-else-if="tasks.length === 0" class="todo-panel__empty">
            <div class="todo-panel__empty-glow todo-panel__empty-glow--spark">
              <Sparkles class="todo-panel__empty-svg" :size="32" />
            </div>
            <div class="todo-panel__empty-title">暂无任务</div>
            <div class="todo-panel__empty-hint">
              {{
                isSystemTaskView
                  ? `这里会展示符合“${currentViewTitle}”条件的待办`
                  : '在上方输入框添加你的第一个待办吧'
              }}
            </div>
          </div>
          <div v-else-if="filteredTasks.length === 0" class="todo-panel__empty">
            <div class="todo-panel__empty-glow">
              <ClipboardList class="todo-panel__empty-svg" :size="32" />
            </div>
            <div class="todo-panel__empty-title">没有匹配结果</div>
            <div class="todo-panel__empty-hint">试试更短的关键词，或者换一个说法</div>
          </div>

          <draggable
            v-else-if="canDragSortTasks"
            v-model="draggableTasks"
            item-key="id"
            handle=".card__drag-handle"
            ghost-class="card--ghost"
            drag-class="card--dragging"
            :animation="200"
            :disabled="taskStore.isReorderingTasks"
            :sort="true"
            :set-data="handleTaskDragSetData"
            class="todo-panel__cards"
            @start="onDragStart"
            @end="onDragEnd"
          >
            <template #item="{ element }">
              <TodoItem
                :task="element"
                :highlight-query="searchQuery"
                @task-contextmenu="handleTaskContextMenu"
              />
            </template>
          </draggable>
          <div v-else class="todo-panel__cards">
            <TodoItem
              v-for="task in filteredTasks"
              :key="task.id"
              :task="task"
              :highlight-query="searchQuery"
              @task-contextmenu="handleTaskContextMenu"
            />
          </div>
        </template>
      </div>
    </div>

    <TaskMoveContextMenu
      v-model:menu-ref="taskContextMenuRef"
      :visible="taskContextMenu.visible"
      :targets="taskMoveTargets"
      :menu-style="taskContextMenuStyle"
      @move="handleMoveTaskToCategory"
    />
  </div>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.todo-layout {
  display: flex;
  flex: 1;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  position: relative;
  background: $bg-primary;
}

.todo-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  flex: 1;
  min-width: 0;
  background: $bg-primary;
  overflow: hidden;
}

.todo-panel__body {
  flex: 1;
  overflow-y: auto;
  scrollbar-gutter: stable;
  background: $bg-primary;
}

.todo-panel__cards {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 32px 40px;
}

.todo-panel__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 280px;
  gap: $spacing-md;
}

.todo-panel__empty-glow {
  width: 68px;
  height: 68px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 18px;
  background: $bg-elevated;
  border: 1px solid $border-color;
  box-shadow: $shadow-sm;
  color: $text-secondary;

  &--spark {
    background: $bg-elevated;
    border-color: $border-color;
    box-shadow: $shadow-md;
    color: $text-primary;
  }
}

.todo-panel__empty-title {
  color: $text-primary;
  font-size: $font-lg;
  font-weight: 600;
}

.todo-panel__empty-hint {
  color: $text-muted;
  font-size: $font-sm;
}

.todo-panel__loading {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 240px;
}

.todo-panel__spinner {
  display: flex;
  gap: 8px;
}

.todo-panel__dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: $accent-color;
  animation: pulse 1s infinite ease-in-out;

  &:nth-child(2) {
    animation-delay: 0.1s;
  }

  &:nth-child(3) {
    animation-delay: 0.2s;
  }
}

@keyframes pulse {
  0%,
  80%,
  100% {
    opacity: 0.35;
    transform: scale(0.9);
  }

  40% {
    opacity: 1;
    transform: scale(1);
  }
}
</style>
