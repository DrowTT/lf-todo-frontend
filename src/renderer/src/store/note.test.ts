import { it, expect, vi } from 'vitest'
import { installTestRuntime, createCategory, createTask } from '../test/factories'
import { useCategoryStore } from './category'
import { useGlobalSearchStore } from './globalSearch'
import { useNoteStore } from './note'
import { useUndoStore } from './undo'
it.each([
  '已存在同名的便签分类「工作」',
  '已存在同名的待办分类「工作」',
  '「暂存区」为系统保留分类名，请换一个名称'
])('分类提示保留中文原因 %s', async (reason) => {
  const { runtime, categoryRepository } = installTestRuntime()
  vi.mocked(categoryRepository.createCategory).mockRejectedValue(
    new Error("Error invoking remote method 'db:create-category': Error: " + reason)
  )
  await expect(useCategoryStore().addCategory('工作', 'note')).rejects.toThrow(reason)
  expect(runtime.toast.show).toHaveBeenCalledWith(reason)
})
it('同编号便签与任务共存，当前便签分类仅搜索便签', async () => {
  const { runtime, taskRepository } = installTestRuntime()
  useCategoryStore().categories = [
    createCategory({ id: 2, is_system: false }),
    createCategory({ id: 3, is_system: false, kind: 'note' })
  ]
  const task = createTask({ id: 1, category_id: 2 })
  const note = {
    id: 1,
    category_id: 3,
    content: '工作',
    is_pinned: false,
    order_index: 1,
    created_at: 1,
    updated_at: 1
  }
  vi.mocked(taskRepository.searchTasks!).mockResolvedValue([task])
  vi.mocked(runtime.repositories.note.searchNotes).mockResolvedValue([note])
  const search = useGlobalSearchStore()
  expect(await search.search({ query: '工作' })).toEqual([task, note])
  expect(await search.search({ query: '工作', categoryId: 3 })).toEqual([note])
  expect(taskRepository.searchTasks).toHaveBeenCalledTimes(1)
  const store = useNoteStore()
  await store.load(3)
  await store.remove(1)
  await useUndoStore().runUndo()
  expect(runtime.repositories.note.restoreDeletedNote).toHaveBeenCalledWith(1)
})
