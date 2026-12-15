import { ipcMain } from 'electron'
import { parseCategoryKind } from '../shared/contracts/entities'
import * as db from './db/database'
import {
  parseArchiveCompletedTaskIdsRequest,
  parseArchiveTaskRequest,
  parseCreateSubTaskRequest,
  parseCreateTaskRequest,
  parseNoteId,
  parseCreateNoteRequest,
  parseUpdateNoteRequest,
  parseMoveTaskToCategoryRequest,
  parseQuickAddSubmitRequest,
  parseReorderCategoriesRequest,
  parseReorderTasksRequest,
  parseRestoreArchivedTasksRequest,
  parseSearchTasksRequest,
  parseSetTaskCompletedRequest,
  parseUpdateTaskRequest
} from '../shared/contracts/db'
import { DEFAULT_TASK_PRIORITY } from '../shared/constants/task'
import { expectInteger, expectString } from '../shared/contracts/utils'
import type { QuickAddCommittedEvent } from '../shared/types/models'

interface RegisterIpcHandlersOptions {
  onQuickAddCommitted?: (payload: QuickAddCommittedEvent) => void
}

export function registerIpcHandlers(options: RegisterIpcHandlersOptions = {}): void {
  ipcMain.handle('db:get-categories', () => db.getAllCategories())
  ipcMain.handle('db:get-notes', (_event, value: unknown) => {
    const input = parseNoteId(value, 'db:get-notes.request')
    return db.getNotes(input)
  })
  ipcMain.handle('db:create-note', (_event, value: unknown) => {
    const input = parseCreateNoteRequest(value, 'db:create-note.request')
    return db.createNote(input)
  })
  ipcMain.handle('db:update-note', (_event, value: unknown) => {
    const input = parseUpdateNoteRequest(value, 'db:update-note.request')
    return db.updateNote(input)
  })
  ipcMain.handle('db:delete-note', (_event, value: unknown) => {
    const input = parseNoteId(value, 'db:delete-note.request')
    return db.deleteNote(input)
  })
  ipcMain.handle('db:restore-deleted-note', (_event, value: unknown) => {
    const input = parseNoteId(value, 'db:restore-deleted-note.request')
    return db.restoreDeletedNote(input)
  })
  ipcMain.handle('db:move-note-to-category', (_event, value: unknown) => {
    const input = parseMoveTaskToCategoryRequest(value, 'db:move-note-to-category.request')
    return db.moveNoteToCategory(input.id, input.targetCategoryId)
  })
  ipcMain.handle('db:reorder-notes', (_event, value: unknown) => {
    const input = parseReorderTasksRequest(value, 'db:reorder-notes.request')
    return db.reorderNotes(input.orderedIds)
  })
  ipcMain.handle('db:search-notes', (_event, value: unknown) => {
    const input = parseSearchTasksRequest(value, 'db:search-notes.request')
    return db.searchNotes(input)
  })
  ipcMain.handle('db:create-category', (_event, name: unknown, kind: unknown) =>
    db.createCategory(
      expectString(name, 'db:create-category.request.name', { trim: true, minLength: 1 }),
      parseCategoryKind(kind)
    )
  )
  ipcMain.handle('db:update-category', (_event, id: unknown, name: unknown) =>
    db.updateCategory(
      expectInteger(id, 'db:update-category.request.id', { min: 1 }),
      expectString(name, 'db:update-category.request.name', { trim: true, minLength: 1 })
    )
  )
  ipcMain.handle('db:delete-category', (_event, id: unknown) =>
    db.deleteCategory(expectInteger(id, 'db:delete-category.request.id', { min: 1 }))
  )
  ipcMain.handle('db:reorder-categories', (_event, payload: unknown) => {
    const request = parseReorderCategoriesRequest(payload, 'db:reorder-categories.request')
    return db.reorderCategories(request.orderedIds)
  })

  ipcMain.handle('db:get-tasks', (_event, categoryId: unknown) =>
    db.getTasksByCategory(expectInteger(categoryId, 'db:get-tasks.request.categoryId', { min: 1 }))
  )
  ipcMain.handle('db:get-all-tasks', () => db.getAllTasks())
  ipcMain.handle('db:get-archived-task-groups', () => db.getArchivedTaskGroups())
  ipcMain.handle('db:search-tasks', (_event, payload: unknown) => {
    const request = parseSearchTasksRequest(payload, 'db:search-tasks.request')
    return db.searchTasks(request, { customCategoriesOnly: true })
  })
  ipcMain.handle('db:create-task', (_event, payload: unknown) => {
    const request = parseCreateTaskRequest(payload, 'db:create-task.request')
    return db.createTask(request)
  })
  ipcMain.handle('quick-add:submit', (_event, payload: unknown) => {
    const request = parseQuickAddSubmitRequest(payload, 'quick-add:submit.request')
    const normalizedCategoryName = request.categoryName?.trim().toLocaleLowerCase() ?? null

    const category =
      request.categoryId !== null
        ? db.getCategoryById(request.categoryId)
        : db
            .getAllCategories()
            .find(
              (item) =>
                !item.is_system && item.name.trim().toLocaleLowerCase() === normalizedCategoryName
            )
    if (request.categoryId !== null && !category) {
      throw new Error('quick-add:submit.request.categoryId does not exist')
    }
    if (category?.kind === 'note') throw new Error('快速添加暂不支持便签分类')
    if (category?.is_system) {
      throw new Error('快速添加只支持自定义分类')
    }

    const resolvedCategory =
      category ??
      db.createCategory(
        expectString(request.categoryName, 'quick-add:submit.request.categoryName', {
          trim: true,
          minLength: 1,
          maxLength: 64
        }),
        'todo'
      )
    const task = db.createTask({
      content: request.content,
      categoryId: resolvedCategory.id,
      due_at: null,
      due_precision: null,
      priority: DEFAULT_TASK_PRIORITY
    })
    const categoryCreated = request.categoryId === null && category === undefined

    options.onQuickAddCommitted?.({
      categoryId: resolvedCategory.id,
      categoryCreated
    })

    return {
      task,
      category: resolvedCategory,
      categoryCreated
    }
  })
  ipcMain.handle('db:update-task', (_event, payload: unknown) => {
    const request = parseUpdateTaskRequest(payload, 'db:update-task.request')
    return db.updateTask(request.id, request.updates)
  })
  ipcMain.handle('db:move-task-to-category', (_event, payload: unknown) => {
    const request = parseMoveTaskToCategoryRequest(payload, 'db:move-task-to-category.request')
    return db.moveTaskToCategory(request.id, request.targetCategoryId)
  })
  ipcMain.handle('db:delete-task', (_event, id: unknown) =>
    db.deleteTask(expectInteger(id, 'db:delete-task.request.id', { min: 1 }))
  )
  ipcMain.handle('db:restore-deleted-task', (_event, id: unknown) =>
    db.restoreDeletedTask(expectInteger(id, 'db:restore-deleted-task.request.id', { min: 1 }))
  )
  ipcMain.handle('db:toggle-task', (_event, id: unknown) =>
    db.toggleTaskComplete(expectInteger(id, 'db:toggle-task.request.id', { min: 1 }))
  )
  ipcMain.handle('db:set-task-completed', (_event, payload: unknown) => {
    const request = parseSetTaskCompletedRequest(payload, 'db:set-task-completed.request')
    return db.setTaskCompleted(request.id, request.completed)
  })
  ipcMain.handle('db:get-pending-counts', () => db.getPendingTaskCounts())
  ipcMain.handle('db:archive-completed-tasks', (_event, categoryId: unknown) =>
    db.archiveCompletedTasks(
      expectInteger(categoryId, 'db:archive-completed-tasks.request.categoryId', { min: 1 })
    )
  )
  ipcMain.handle('db:archive-all-completed-tasks', () => db.archiveAllCompletedTasks())
  ipcMain.handle('db:archive-completed-task-ids', (_event, payload: unknown) => {
    const request = parseArchiveCompletedTaskIdsRequest(
      payload,
      'db:archive-completed-task-ids.request'
    )
    return db.archiveCompletedTaskIds(request.ids)
  })
  ipcMain.handle('db:archive-task', (_event, payload: unknown) => {
    const request = parseArchiveTaskRequest(payload, 'db:archive-task.request')
    return db.archiveTask(request.id)
  })
  ipcMain.handle('db:restore-archived-tasks', (_event, payload: unknown) => {
    const request = parseRestoreArchivedTasksRequest(payload, 'db:restore-archived-tasks.request')
    return db.restoreArchivedTasks(request.ids)
  })
  ipcMain.handle('db:reorder-tasks', (_event, payload: unknown) => {
    const request = parseReorderTasksRequest(payload, 'db:reorder-tasks.request')
    return db.reorderTasks(request.orderedIds)
  })
  ipcMain.handle('db:reorder-subtasks', (_event, payload: unknown) => {
    const request = parseReorderTasksRequest(payload, 'db:reorder-subtasks.request')
    return db.reorderSubTasks(request.orderedIds)
  })

  ipcMain.handle('db:get-subtasks', (_event, parentId: unknown) =>
    db.getSubTasks(expectInteger(parentId, 'db:get-subtasks.request.parentId', { min: 1 }))
  )
  ipcMain.handle('db:create-subtask', (_event, payload: unknown) => {
    const request = parseCreateSubTaskRequest(payload, 'db:create-subtask.request')
    return db.createSubTask(request.content, request.parentId)
  })
  ipcMain.handle('db:batch-complete-subtasks', (_event, parentId: unknown) =>
    db.batchCompleteSubTasks(
      expectInteger(parentId, 'db:batch-complete-subtasks.request.parentId', { min: 1 })
    )
  )
}
