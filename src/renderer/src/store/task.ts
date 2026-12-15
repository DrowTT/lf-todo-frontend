import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { DEFAULT_TASK_PRIORITY } from '../../../shared/constants/task'
import type { Task, TaskDueState, TaskPriority } from '../../../shared/types/models'
import { useAppRuntime } from '../app/runtime'
import {
  buildPendingOperationKey,
  hasPendingOperation,
  pendingOperations,
  runAsyncAction
} from '../services/runAsyncAction'
import { isResolvedCategoryTaskView, type TaskView } from '../utils/taskNavigation'
import { useSubTaskStore } from './subtask'

const TASK_OPERATION_TYPES = {
  create: 'task:create',
  toggle: 'task:toggle',
  delete: 'task:delete',
  update: 'task:update',
  move: 'task:move',
  archive: 'task:archive',
  archiveCompleted: 'task:archive-completed',
  reorder: 'task:reorder'
} as const

const EMPTY_TASK_DUE_STATE: TaskDueState = {
  due_at: null,
  due_precision: null
}

export function isArchivable(task: Task): boolean {
  return task.parent_id === null && task.is_completed && task.subtask_done === task.subtask_total
}

export interface ArchivedCompletedSnapshot {
  categoryId: number
  taskIds: number[]
}

export interface ArchivedTaskSnapshot {
  categoryId: number
  taskId: number
}

export const useTaskStore = defineStore('task', () => {
  const tasks = ref<Task[]>([])
  const isLoading = ref(false)
  const pendingCounts = ref<Record<number, number>>({})
  let latestFetchRequestId = 0

  const { repositories, toast } = useAppRuntime()
  const taskRepository = repositories.task
  const notifyError = (message: string) => toast.show(message)

  function runTaskAction<T>(options: Parameters<typeof runAsyncAction<T>>[0]) {
    return runAsyncAction({
      ...options,
      notifyError
    })
  }

  const isCreatingTask = computed(() => hasPendingOperation({ type: TASK_OPERATION_TYPES.create }))
  const isArchivingCompleted = computed(() =>
    hasPendingOperation({ type: TASK_OPERATION_TYPES.archiveCompleted })
  )
  const isReorderingTasks = computed(() =>
    hasPendingOperation({ type: TASK_OPERATION_TYPES.reorder })
  )

  function _adjustPendingCount(categoryId: number, delta: number) {
    const current = pendingCounts.value[categoryId] ?? 0
    pendingCounts.value[categoryId] = Math.max(0, current + delta)
  }

  function adjustPendingCountForTask(task: Pick<Task, 'category_id'>, delta: number) {
    _adjustPendingCount(task.category_id, delta)
  }

  function restorePendingCount(
    categoryId: number,
    previousPendingCount: number,
    hadPendingCount: boolean
  ) {
    if (hadPendingCount) {
      pendingCounts.value[categoryId] = previousPendingCount
      return
    }

    delete pendingCounts.value[categoryId]
  }

  function restoreTaskOrder(orderedIds: number[]) {
    const tasksById = new Map(tasks.value.map((task) => [task.id, task]))
    const restoredTasks = orderedIds
      .map((id) => tasksById.get(id))
      .filter((task): task is Task => Boolean(task))

    if (restoredTasks.length === tasks.value.length) {
      tasks.value = restoredTasks
    }
  }

  function isTaskDeleting(id: number) {
    return hasPendingOperation({ type: TASK_OPERATION_TYPES.delete, entityId: id })
  }

  function isTaskSaving(id: number) {
    return hasPendingOperation({ type: TASK_OPERATION_TYPES.update, entityId: id })
  }

  function isTaskToggling(id: number) {
    return hasPendingOperation({ type: TASK_OPERATION_TYPES.toggle, entityId: id })
  }

  function isTaskBusy(id: number) {
    return (
      isTaskDeleting(id) ||
      isTaskSaving(id) ||
      isTaskToggling(id) ||
      hasPendingOperation({ type: TASK_OPERATION_TYPES.move, entityId: id }) ||
      hasPendingOperation({ type: TASK_OPERATION_TYPES.archive, entityId: id })
    )
  }

  async function initPendingCounts() {
    try {
      pendingCounts.value = await taskRepository.getPendingTaskCounts()
    } catch (error) {
      console.error('[taskStore] initPendingCounts failed', error)
    }
  }

  async function fetchTasks(categoryId: number) {
    const requestId = ++latestFetchRequestId
    isLoading.value = true
    if (tasks.value[0]?.category_id !== categoryId) tasks.value = []

    try {
      const nextTasks = await taskRepository.getTasks(categoryId)

      if (requestId !== latestFetchRequestId) return false

      tasks.value = nextTasks
      const pending = nextTasks.filter(
        (task) => !task.is_completed && task.parent_id === null
      ).length
      pendingCounts.value[categoryId] = pending
      return true
    } catch (error) {
      if (requestId !== latestFetchRequestId) return false
      console.error('[taskStore] fetchTasks failed', error)
      toast.show('加载任务列表失败，请重试')
      throw error
    } finally {
      if (requestId === latestFetchRequestId) {
        isLoading.value = false
      }
    }
  }

  function clearTasks() {
    latestFetchRequestId++
    tasks.value = []
    isLoading.value = false
  }

  async function addTask(
    content: string,
    categoryId: number,
    dueState: TaskDueState = EMPTY_TASK_DUE_STATE,
    priority: TaskPriority = DEFAULT_TASK_PRIORITY
  ) {
    const requestId = latestFetchRequestId
    return runTaskAction({
      key: buildPendingOperationKey(TASK_OPERATION_TYPES.create, categoryId),
      type: TASK_OPERATION_TYPES.create,
      entityId: categoryId,
      execute: () =>
        taskRepository.createTask({
          content,
          categoryId,
          due_at: dueState.due_at,
          due_precision: dueState.due_precision,
          priority
        }),
      onSuccess: (newTask) => {
        if (requestId === latestFetchRequestId) tasks.value.unshift(newTask)
        adjustPendingCountForTask(newTask, 1)
      },
      errorMessage: '创建任务失败，请重试',
      logPrefix: '[taskStore] addTask failed'
    })
  }

  async function toggleTask(id: number) {
    const task = tasks.value.find((item) => item.id === id)
    if (!task) return false

    const subTaskStore = useSubTaskStore()
    const subTasks = subTaskStore.subTasksMap[id]
    const nextCompleted = !task.is_completed
    const previousTaskCompleted = task.is_completed
    const previousSubtaskDone = task.subtask_done
    const previousPendingCounts = {
      taskCategoryId: task.category_id,
      taskCategoryCount: pendingCounts.value[task.category_id] ?? 0,
      hadTaskCategoryCount: task.category_id in pendingCounts.value
    }
    const previousSubTaskStates = subTasks?.map((subTask) => ({
      id: subTask.id,
      is_completed: subTask.is_completed
    }))

    return runTaskAction({
      key: buildPendingOperationKey(TASK_OPERATION_TYPES.toggle, id),
      type: TASK_OPERATION_TYPES.toggle,
      entityId: id,
      before: () => {
        task.is_completed = nextCompleted
        adjustPendingCountForTask(task, nextCompleted ? -1 : 1)

        if (nextCompleted) task.subtask_done = task.subtask_total
        if (nextCompleted && subTasks) {
          subTasks.forEach((subTask) => {
            subTask.is_completed = true
          })
          subTaskStore.syncParentTaskStats(id)
        }
      },
      execute: async () => {
        await taskRepository.setTaskCompleted(id, nextCompleted)

        if (nextCompleted) {
          await taskRepository.batchCompleteSubTasks(id)
        }
      },
      rollback: () => {
        task.is_completed = previousTaskCompleted
        restorePendingCount(
          previousPendingCounts.taskCategoryId,
          previousPendingCounts.taskCategoryCount,
          previousPendingCounts.hadTaskCategoryCount
        )

        if (subTasks && previousSubTaskStates) {
          const stateById = new Map(
            previousSubTaskStates.map((subTask) => [subTask.id, subTask.is_completed])
          )

          subTasks.forEach((subTask) => {
            const previousSubTaskCompleted = stateById.get(subTask.id)
            if (previousSubTaskCompleted !== undefined) {
              subTask.is_completed = previousSubTaskCompleted
            }
          })

          subTaskStore.syncParentTaskStats(id)
        } else {
          task.subtask_done = previousSubtaskDone
        }
      },
      onError: async () => {
        try {
          await taskRepository.setTaskCompleted(id, previousTaskCompleted)

          if (previousSubTaskStates) {
            await Promise.all(
              previousSubTaskStates.map((subTask) =>
                taskRepository.setTaskCompleted(subTask.id, subTask.is_completed)
              )
            )
          }
        } catch (error) {
          console.error('[taskStore] toggleTask compensation failed', error)
        }
      },
      errorMessage: '更新任务状态失败，请重试',
      logPrefix: '[taskStore] toggleTask failed'
    })
  }

  async function deleteTask(id: number) {
    const index = tasks.value.findIndex((task) => task.id === id)
    if (index === -1) return false

    const task = tasks.value[index]
    const requestId = latestFetchRequestId
    const previousTasks = tasks.value.slice()
    const previousPendingCount = pendingCounts.value[task.category_id] ?? 0
    const hadPendingCount = task.category_id in pendingCounts.value
    return runTaskAction({
      key: buildPendingOperationKey(TASK_OPERATION_TYPES.delete, id),
      type: TASK_OPERATION_TYPES.delete,
      entityId: id,
      before: () => {
        if (!task.is_completed) {
          adjustPendingCountForTask(task, -1)
        }

        tasks.value.splice(index, 1)
      },
      execute: () => taskRepository.deleteTask(id),
      rollback: () => {
        if (requestId === latestFetchRequestId) tasks.value = previousTasks
        restorePendingCount(task.category_id, previousPendingCount, hadPendingCount)
      },
      errorMessage: '删除任务失败，请重试',
      logPrefix: '[taskStore] deleteTask failed'
    })
  }

  async function restoreDeletedTask(id: number) {
    await taskRepository.restoreDeletedTask(id)
  }

  async function updateTaskContent(id: number, content: string) {
    const task = tasks.value.find((item) => item.id === id)
    if (!task) return false

    const previousContent = task.content

    return runTaskAction({
      key: buildPendingOperationKey(TASK_OPERATION_TYPES.update, id),
      type: TASK_OPERATION_TYPES.update,
      entityId: id,
      before: () => {
        task.content = content
      },
      execute: () => taskRepository.updateTask(id, { content }),
      rollback: () => {
        task.content = previousContent
      },
      errorMessage: '保存任务失败，请重试',
      logPrefix: '[taskStore] updateTaskContent failed'
    })
  }

  async function updateTaskDescription(id: number, description: string | null) {
    const task = tasks.value.find((item) => item.id === id)
    if (!task) return false

    const previousDescription = task.description
    if (previousDescription === description) {
      return true
    }

    return runTaskAction({
      key: buildPendingOperationKey(TASK_OPERATION_TYPES.update, id),
      type: TASK_OPERATION_TYPES.update,
      entityId: id,
      before: () => {
        task.description = description
      },
      execute: () => taskRepository.updateTask(id, { description }),
      rollback: () => {
        task.description = previousDescription
      },
      errorMessage: '保存任务备注失败，请重试',
      logPrefix: '[taskStore] updateTaskDescription failed'
    })
  }

  async function updateTaskDue(id: number, dueState: TaskDueState) {
    const task = tasks.value.find((item) => item.id === id)
    if (!task) return false

    const previousDueAt = task.due_at
    const previousDuePrecision = task.due_precision

    if (previousDueAt === dueState.due_at && previousDuePrecision === dueState.due_precision) {
      return true
    }

    return runTaskAction({
      key: buildPendingOperationKey(TASK_OPERATION_TYPES.update, id),
      type: TASK_OPERATION_TYPES.update,
      entityId: id,
      before: () => {
        task.due_at = dueState.due_at
        task.due_precision = dueState.due_precision
      },
      execute: () =>
        taskRepository.updateTask(id, {
          due_at: dueState.due_at,
          due_precision: dueState.due_precision
        }),
      rollback: () => {
        task.due_at = previousDueAt
        task.due_precision = previousDuePrecision
      },
      errorMessage: '保存截止日期失败，请重试',
      logPrefix: '[taskStore] updateTaskDue failed'
    })
  }

  async function updateTaskPriority(id: number, priority: TaskPriority) {
    const task = tasks.value.find((item) => item.id === id)
    if (!task) return false

    const previousPriority = task.priority
    if (previousPriority === priority) {
      return true
    }

    return runTaskAction({
      key: buildPendingOperationKey(TASK_OPERATION_TYPES.update, id),
      type: TASK_OPERATION_TYPES.update,
      entityId: id,
      before: () => {
        task.priority = priority
      },
      execute: () => taskRepository.updateTask(id, { priority }),
      rollback: () => {
        task.priority = previousPriority
      },
      errorMessage: '保存优先级失败，请重试',
      logPrefix: '[taskStore] updateTaskPriority failed'
    })
  }

  async function moveTaskToCategory(
    id: number,
    targetCategoryId: number,
    options: {
      taskView: TaskView
      scopeKey: string | number | null
    }
  ) {
    const task = tasks.value.find((item) => item.id === id)
    if (!task) return false

    const sourceCategoryId = task.category_id
    if (sourceCategoryId === targetCategoryId) {
      return true
    }

    const subTaskStore = useSubTaskStore()
    const requestId = latestFetchRequestId
    const previousTasks = tasks.value.map((item) => ({ ...item }))
    const previousPendingCounts = { ...pendingCounts.value }
    const previousSubTasks =
      subTaskStore.subTasksMap[id]?.map((subTask) => ({ ...subTask })) ?? null
    const hadSubTasks = id in subTaskStore.subTasksMap
    const shouldRemoveFromCurrentList =
      isResolvedCategoryTaskView(options.taskView) &&
      options.taskView.categoryId === sourceCategoryId

    return runTaskAction({
      key: buildPendingOperationKey(TASK_OPERATION_TYPES.move, id),
      type: TASK_OPERATION_TYPES.move,
      entityId: id,
      before: () => {
        if (!task.is_completed) {
          _adjustPendingCount(sourceCategoryId, -1)
          _adjustPendingCount(targetCategoryId, 1)
        }

        if (shouldRemoveFromCurrentList) {
          tasks.value = tasks.value.filter((item) => item.id !== id)
          return
        }

        task.category_id = targetCategoryId

        if (previousSubTasks) {
          subTaskStore.subTasksMap[id] = previousSubTasks.map((subTask) => ({
            ...subTask,
            category_id: targetCategoryId
          }))
        }
      },
      execute: () => taskRepository.moveTaskToCategory(id, targetCategoryId),
      rollback: () => {
        if (requestId !== latestFetchRequestId) return
        tasks.value = previousTasks
        pendingCounts.value = previousPendingCounts

        if (hadSubTasks && previousSubTasks) {
          subTaskStore.subTasksMap[id] = previousSubTasks
          return
        }

        if (!hadSubTasks) {
          delete subTaskStore.subTasksMap[id]
        }
      },
      onSuccess: () => {
        if (shouldRemoveFromCurrentList && options.scopeKey !== null) {
          subTaskStore.removeTask(id, options.scopeKey)
        }
      },
      errorMessage: '移动任务失败，请重试',
      logPrefix: '[taskStore] moveTaskToCategory failed'
    })
  }

  async function archiveCompletedTasks(categoryId: number) {
    const completedIds = tasks.value
      .filter((task) => task.category_id === categoryId && isArchivable(task))
      .map((task) => task.id)
    if (completedIds.length === 0) {
      return undefined
    }

    const completedIdSet = new Set(completedIds)
    const success = await runTaskAction({
      key: buildPendingOperationKey(TASK_OPERATION_TYPES.archiveCompleted, 'current'),
      type: TASK_OPERATION_TYPES.archiveCompleted,
      entityId: 'current',
      execute: () => taskRepository.archiveCompletedTaskIds(completedIds),
      onSuccess: () => {
        tasks.value = tasks.value.filter((task) => !completedIdSet.has(task.id))
      },
      errorMessage: '归档已完成任务失败，请重试',
      logPrefix: '[taskStore] archiveCompletedTasks failed'
    })

    if (!success) {
      return undefined
    }

    return {
      categoryId,
      taskIds: completedIds
    } satisfies ArchivedCompletedSnapshot
  }

  async function archiveTask(id: number) {
    if (typeof taskRepository.archiveTask !== 'function') {
      toast.show('当前环境暂不支持单个归档')
      return false
    }

    const index = tasks.value.findIndex((task) => task.id === id)
    if (index === -1) {
      return false
    }

    const task = tasks.value[index]
    const requestId = latestFetchRequestId
    const previousTasks = tasks.value.slice()

    const success = await runTaskAction({
      key: buildPendingOperationKey(TASK_OPERATION_TYPES.archive, id),
      type: TASK_OPERATION_TYPES.archive,
      entityId: id,
      before: () => {
        tasks.value.splice(index, 1)
      },
      execute: () => taskRepository.archiveTask!(id),
      rollback: () => {
        if (requestId === latestFetchRequestId) tasks.value = previousTasks
      },
      errorMessage: '归档任务失败，请重试',
      logPrefix: '[taskStore] archiveTask failed'
    })

    if (!success) {
      return false
    }

    return {
      categoryId: task.category_id,
      taskId: task.id
    } satisfies ArchivedTaskSnapshot
  }

  function removePendingCount(id: number) {
    delete pendingCounts.value[id]
  }

  async function reorderTasks(previousOrderedIds: number[], options: { persist?: boolean } = {}) {
    const orderedIds = tasks.value.map((task) => task.id)

    if (
      previousOrderedIds.length === orderedIds.length &&
      previousOrderedIds.every((taskId, index) => taskId === orderedIds[index])
    ) {
      return true
    }

    return runTaskAction({
      key: buildPendingOperationKey(TASK_OPERATION_TYPES.reorder, 'current'),
      type: TASK_OPERATION_TYPES.reorder,
      entityId: 'current',
      execute: async () => {
        if (options.persist === false) {
          return
        }
        await taskRepository.reorderTasks(orderedIds)
      },
      rollback: () => {
        restoreTaskOrder(previousOrderedIds)
      },
      errorMessage: '保存排序失败，请重试',
      logPrefix: '[taskStore] reorderTasks failed'
    })
  }

  return {
    tasks,
    isLoading,
    pendingCounts,
    pendingOperations,
    isCreatingTask,
    isArchivingCompleted,
    isReorderingTasks,
    _adjustPendingCount,
    initPendingCounts,
    fetchTasks,
    clearTasks,
    addTask,
    toggleTask,
    deleteTask,
    restoreDeletedTask,
    updateTaskContent,
    updateTaskDescription,
    updateTaskDue,
    updateTaskPriority,
    moveTaskToCategory,
    archiveTask,
    archiveCompletedTasks,
    removePendingCount,
    reorderTasks,
    isTaskDeleting,
    isTaskSaving,
    isTaskToggling,
    isTaskBusy
  }
})
