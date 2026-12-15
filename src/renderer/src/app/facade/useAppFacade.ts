import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { DEFAULT_TASK_PRIORITY } from '../../../../shared/constants/task'
import type { TaskDueState, TaskPriority } from '../../../../shared/types/models'
import { useNoteStore } from '../../store/note'
import { useArchiveStore } from '../../store/archive'
import { useAppSessionStore } from '../../store/appSession'
import { useCategoryStore } from '../../store/category'
import { useGlobalSearchStore } from '../../store/globalSearch'
import { useSubTaskStore } from '../../store/subtask'
import { useTaskStore } from '../../store/task'
import { useUndoStore } from '../../store/undo'
import {
  ARCHIVE_TASK_VIEW,
  createCategoryTaskView,
  getTaskViewLabel,
  isArchiveTaskView,
  type TaskView
} from '../../utils/taskNavigation'

const UNDO_LABEL = '撤销'

export function useAppFacade() {
  const appSessionStore = useAppSessionStore()
  const categoryStore = useCategoryStore()
  const noteStore = useNoteStore()
  const taskStore = useTaskStore()
  const archiveStore = useArchiveStore()
  const globalSearchStore = useGlobalSearchStore()
  const subTaskStore = useSubTaskStore()
  const undoStore = useUndoStore()

  const { currentMainView, selectedTaskView } = storeToRefs(appSessionStore)
  const { categories, customCategories } = storeToRefs(categoryStore)
  const { tasks, isLoading, pendingCounts } = storeToRefs(taskStore)
  const { groups: archivedTaskGroups, isLoading: isArchiveLoading } = storeToRefs(archiveStore)
  const { subTasksMap, expandedTaskIds } = storeToRefs(subTaskStore)

  const currentCategory = computed(() =>
    selectedTaskView.value.kind === 'category'
      ? categoryStore.findCustomCategory(selectedTaskView.value.categoryId)
      : null
  )
  const activeTaskCategoryId = computed(() => currentCategory.value?.id ?? null)
  const isArchiveTaskViewActive = computed(
    () => currentMainView.value === 'tasks' && isArchiveTaskView(selectedTaskView.value)
  )
  const currentTaskScopeKey = activeTaskCategoryId
  const currentTaskViewLabel = computed(() =>
    getTaskViewLabel(selectedTaskView.value, currentCategory.value)
  )

  function registerUndo(text: string, undo: () => Promise<boolean>) {
    undoStore.register({
      label: UNDO_LABEL,
      text,
      undo
    })
  }

  function isCurrentActiveTaskView(): boolean {
    return activeTaskCategoryId.value !== null && currentCategory.value?.kind !== 'note'
  }

  function selectTaskView(view: TaskView) {
    appSessionStore.setCurrentMainView('tasks')
    appSessionStore.setSelectedTaskView(view)
  }

  function reconcileCategoryTaskViewAfterCategoryLoad() {
    const view = selectedTaskView.value
    if (isArchiveTaskView(view)) {
      return
    }

    const categoryId = currentCategory.value?.id ?? categoryStore.preferredCategoryId
    if (categoryId !== view.categoryId) {
      appSessionStore.setSelectedTaskView(createCategoryTaskView(categoryId))
    }

    if (currentCategory.value) {
      categoryStore.rememberCustomCategory(currentCategory.value)
    }
  }

  async function fetchCurrentTaskPane() {
    const view = appSessionStore.selectedTaskView

    const categoryId = activeTaskCategoryId.value
    if (categoryId !== null && currentCategory.value?.kind === 'note') {
      taskStore.clearTasks()
      subTaskStore.reset()
      await noteStore.load(categoryId)
      return
    }
    noteStore.clear()
    if (isArchiveTaskView(view)) {
      taskStore.clearTasks()
      subTaskStore.reset()
      await archiveStore.fetchGroups()
      return
    }

    if (categoryId === null) {
      taskStore.clearTasks()
      subTaskStore.reset()
      return
    }

    await fetchTasks(categoryId)
  }

  async function ensureTaskTargetReady(categoryId: number) {
    if (currentMainView.value !== 'tasks' || activeTaskCategoryId.value !== categoryId) {
      return await selectCategory(categoryId)
    }
    return true
  }

  async function fetchCategories() {
    await categoryStore.fetchCategories()
    await taskStore.initPendingCounts()
    reconcileCategoryTaskViewAfterCategoryLoad()

    await fetchCurrentTaskPane()
  }

  async function addCategory(name: string, kind: 'todo' | 'note' = 'todo') {
    const category = await categoryStore.addCategory(name, kind)
    await selectCategory(category.id)
  }

  async function deleteCategory(id: number) {
    taskStore.removePendingCount(id)
    await categoryStore.deleteCategory(id)
    await taskStore.initPendingCounts()
    reconcileCategoryTaskViewAfterCategoryLoad()

    await fetchCurrentTaskPane()
  }

  async function updateCategory(id: number, name: string) {
    await categoryStore.updateCategory(id, name)
    if (isArchiveTaskView(appSessionStore.selectedTaskView)) {
      await archiveStore.fetchGroups()
    }
  }

  async function reorderCategories(previousOrderedIds: number[]) {
    return await categoryStore.reorderCategories(previousOrderedIds)
  }

  async function selectCategory(categoryId: number | null) {
    const category = categoryStore.findCustomCategory(categoryId)
    if (categoryId !== null && !category) return false

    if (category) {
      categoryStore.rememberCustomCategory(category)
    }
    selectTaskView(createCategoryTaskView(categoryId))
    archiveStore.clearSelection()
    subTaskStore.reset()
    await fetchCurrentTaskPane()
    return true
  }

  async function toggleArchivePane() {
    if (isArchiveTaskViewActive.value) {
      await selectCategory(categoryStore.preferredCategoryId)
      return
    }

    selectTaskView(ARCHIVE_TASK_VIEW)
    archiveStore.clearSelection()
    await fetchCurrentTaskPane()
  }

  async function fetchTasks(categoryId: number) {
    const loaded = await taskStore.fetchTasks(categoryId)
    if (!loaded || activeTaskCategoryId.value !== categoryId) return

    subTaskStore.loadExpandedForScope(categoryId)
    await subTaskStore.fetchExpandedSubTasks(subTaskStore.expandedTaskIds)
  }

  async function addTask(
    content: string,
    options?: {
      dueState?: TaskDueState
      priority?: TaskPriority
    }
  ) {
    const categoryId = activeTaskCategoryId.value
    if (categoryId === null) return false

    return await taskStore.addTask(
      content,
      categoryId,
      options?.dueState,
      options?.priority ?? DEFAULT_TASK_PRIORITY
    )
  }

  async function toggleTask(id: number) {
    if (!isCurrentActiveTaskView()) return false

    return await taskStore.toggleTask(id)
  }

  async function deleteTask(id: number) {
    const categoryId = activeTaskCategoryId.value
    if (categoryId === null) return false

    const wasExpanded = expandedTaskIds.value.has(id)
    const deleted = await taskStore.deleteTask(id)
    if (!deleted) return false

    subTaskStore.removeTask(id, categoryId)

    registerUndo('任务已删除', async () => {
      await taskStore.restoreDeletedTask(id)
      if (!(await selectCategory(categoryId))) return false
      if (
        wasExpanded &&
        activeTaskCategoryId.value === categoryId &&
        !expandedTaskIds.value.has(id)
      ) {
        await subTaskStore.toggleExpand(id, categoryId)
      }
      return true
    })

    return deleted
  }

  async function updateTaskContent(id: number, content: string) {
    if (!isCurrentActiveTaskView()) return false
    return await taskStore.updateTaskContent(id, content)
  }

  async function undoArchive(ids: number[], categoryId: number) {
    const count = await archiveStore.restoreTasks(ids)
    await categoryStore.fetchCategories()
    await taskStore.initPendingCounts()
    if (categoryStore.findCustomCategory(categoryId)) {
      await selectCategory(categoryId)
    } else {
      reconcileCategoryTaskViewAfterCategoryLoad()
      await fetchCurrentTaskPane()
    }
    return count === ids.length
  }

  async function archiveCompletedTasks() {
    const categoryId = activeTaskCategoryId.value
    if (categoryId === null) {
      return undefined
    }

    const archived = await taskStore.archiveCompletedTasks(categoryId)
    if (!archived) {
      return undefined
    }

    subTaskStore.removeCompletedTasks(archived.taskIds, categoryId)

    registerUndo(`已归档 ${archived.taskIds.length} 个已完成任务`, () =>
      undoArchive(archived.taskIds, categoryId)
    )

    return archived
  }

  async function archiveTask(id: number) {
    const categoryId = activeTaskCategoryId.value
    if (categoryId === null) {
      return undefined
    }

    const archived = await taskStore.archiveTask(id)
    if (!archived) {
      return undefined
    }

    subTaskStore.removeTask(id, categoryId)

    registerUndo('任务已归档', () => undoArchive([id], categoryId))

    return archived
  }

  async function fetchArchivedTaskGroups() {
    await archiveStore.fetchGroups()
  }

  async function restoreArchivedTasks(ids: number[]) {
    if (ids.length === 0) {
      return 0
    }

    const restoredCount = await archiveStore.restoreTasks(ids)
    await categoryStore.fetchCategories()
    await taskStore.initPendingCounts()
    await fetchCurrentTaskPane()

    return restoredCount
  }

  async function revealTask(taskId: number, categoryId: number) {
    if (!categoryStore.findCustomCategory(categoryId)) return

    globalSearchStore.markTaskForReveal(taskId)

    await ensureTaskTargetReady(categoryId)
  }

  async function reorderTasks(previousOrderedIds: number[]) {
    if (activeTaskCategoryId.value === null) return false

    return await taskStore.reorderTasks(previousOrderedIds)
  }

  async function moveTaskToCategory(id: number, targetCategoryId: number) {
    if (!isCurrentActiveTaskView() || !categoryStore.findCustomCategory(targetCategoryId)) {
      return false
    }

    return await taskStore.moveTaskToCategory(id, targetCategoryId, {
      taskView: appSessionStore.selectedTaskView,
      scopeKey: currentTaskScopeKey.value
    })
  }

  async function toggleExpand(taskId: number) {
    const scopeKey = currentTaskScopeKey.value
    if (scopeKey === null || !isCurrentActiveTaskView()) return false

    return await subTaskStore.toggleExpand(taskId, scopeKey)
  }

  async function addSubTask(content: string, parentId: number) {
    if (!isCurrentActiveTaskView()) return false
    return await subTaskStore.addSubTask(content, parentId)
  }

  async function toggleSubTask(id: number, parentId: number) {
    if (!isCurrentActiveTaskView()) return false
    return await subTaskStore.toggleSubTask(id, parentId)
  }

  async function deleteSubTask(id: number, parentId: number) {
    const categoryId = activeTaskCategoryId.value
    if (categoryId === null) return false

    const deleted = await subTaskStore.deleteSubTask(id, parentId)
    if (!deleted) return false

    registerUndo('子任务已删除', async () => {
      await taskStore.restoreDeletedTask(id)
      return await selectCategory(categoryId)
    })

    return deleted
  }

  async function updateSubTaskContent(id: number, parentId: number, content: string) {
    if (!isCurrentActiveTaskView()) return false
    return await subTaskStore.updateSubTaskContent(id, parentId, content)
  }

  return {
    appSessionStore,
    categoryStore,
    taskStore,
    archiveStore,
    subTaskStore,
    undoStore,
    currentMainView,
    selectedTaskView,
    categories,
    customCategories,
    activeTaskCategoryId,
    currentCategory,
    isArchiveTaskViewActive,
    currentTaskScopeKey,
    currentTaskViewLabel,
    tasks,
    archivedTaskGroups,
    isLoading,
    isArchiveLoading,
    pendingCounts,
    subTasksMap,
    expandedTaskIds,
    fetchCategories,
    fetchCurrentTaskPane,
    addCategory,
    deleteCategory,
    updateCategory,
    reorderCategories,
    selectCategory,
    toggleArchivePane,
    addTask,
    toggleTask,
    deleteTask,
    updateTaskContent,
    archiveTask,
    archiveCompletedTasks,
    fetchArchivedTaskGroups,
    restoreArchivedTasks,
    revealTask,
    reorderTasks,
    moveTaskToCategory,
    toggleExpand,
    addSubTask,
    toggleSubTask,
    deleteSubTask,
    updateSubTaskContent
  }
}
