import type { Category } from '../../../shared/types/models'

export type CategoryTaskView = {
  kind: 'category'
  categoryId: number | null
}
export type HistoryTaskView = {
  kind: 'history'
  view: 'archive'
}
export type TaskView = CategoryTaskView | HistoryTaskView

export const ARCHIVE_TASK_VIEW: HistoryTaskView = {
  kind: 'history',
  view: 'archive'
}

export function createCategoryTaskView(categoryId: number | null): CategoryTaskView {
  return {
    kind: 'category',
    categoryId
  }
}

export function normalizeTaskView(value: unknown, fallback: TaskView): TaskView {
  if (!value || typeof value !== 'object') {
    return fallback
  }

  const record = value as Record<string, unknown>

  if (record.kind === 'history' && record.view === 'archive') {
    return ARCHIVE_TASK_VIEW
  }

  if (record.kind === 'category') {
    return createCategoryTaskView(typeof record.categoryId === 'number' ? record.categoryId : null)
  }

  return fallback
}

export function isResolvedCategoryTaskView(
  view: TaskView
): view is CategoryTaskView & { categoryId: number } {
  return view.kind === 'category' && view.categoryId !== null
}

export function isArchiveTaskView(view: TaskView): view is HistoryTaskView {
  return view.kind === 'history'
}

export function getTaskViewLabel(
  view: TaskView,
  category: Pick<Category, 'name' | 'is_system'> | null
): string {
  if (isArchiveTaskView(view)) return '已归档'
  return category && !category.is_system ? category.name : ''
}
