import { describe, expect, it, vi } from 'vitest'
import { useAppSessionStore } from './appSession'
import { useCategoryStore } from './category'
import { useGlobalSearchStore } from './globalSearch'
import { createCategoryTaskView } from '../utils/taskNavigation'
import {
  createCategory,
  createCategoryRepository,
  createTask,
  createTaskRepository,
  installTestRuntime
} from '../test/factories'

describe('global search store 自动化主链', () => {
  it('搜索请求会按当前分类作用域传递 categoryId', async () => {
    const taskRepository = createTaskRepository({
      searchTasks: vi
        .fn()
        .mockResolvedValue([createTask({ id: 3, content: '搜索命中', category_id: 9 })])
    })
    const categoryRepository = createCategoryRepository({
      getCategories: vi.fn().mockResolvedValue([createCategory({ id: 9, is_system: false })])
    })
    installTestRuntime({ taskRepository, categoryRepository })
    await useCategoryStore().fetchCategories()
    useAppSessionStore().setSelectedTaskView(createCategoryTaskView(9))

    const store = useGlobalSearchStore()
    store.open('current')
    const results = await store.search({ query: '搜索', categoryId: 9 })

    expect(taskRepository.searchTasks).toHaveBeenCalledWith({
      query: '搜索',
      categoryId: 9,
      limit: 24
    })
    expect(results.map((task) => task.id)).toEqual([3])
    expect(store.selectedTask?.id).toBe(3)
  })

  it('搜索结果只包含有效自定义分类，旧系统分类无法成为当前搜索范围', async () => {
    const system = createCategory()
    const work = createCategory({ id: 7, name: '工作', is_system: false })
    const taskRepository = createTaskRepository({
      searchTasks: vi
        .fn()
        .mockResolvedValue([
          createTask({ id: 1, category_id: system.id }),
          createTask({ id: 2, category_id: work.id }),
          createTask({ id: 3, category_id: 10 })
        ])
    })
    const categoryRepository = createCategoryRepository({
      getCategories: vi.fn().mockResolvedValue([system, work])
    })
    installTestRuntime({ taskRepository, categoryRepository })
    await useCategoryStore().fetchCategories()
    useAppSessionStore().setSelectedTaskView(createCategoryTaskView(system.id))

    const store = useGlobalSearchStore()
    store.open('current')
    expect(store.scope).toBe('all')
    expect(await store.search({ query: '待办', categoryId: system.id })).toEqual([])
    expect(taskRepository.searchTasks).not.toHaveBeenCalled()

    await store.search({ query: '待办' })
    expect(store.results.map((task) => task.id)).toEqual([2])
    expect(store.selectedTask?.category_id).toBe(work.id)

    useCategoryStore().categories = [system]
    expect(store.results).toEqual([])
    expect(store.selectedTask).toBeNull()
  })

  it('搜索跳转状态可以标记、清理并短暂高亮目标任务', () => {
    vi.useFakeTimers()
    installTestRuntime()

    const store = useGlobalSearchStore()
    store.markTaskForReveal(8)
    store.highlightTask(8)

    expect(store.pendingRevealTaskId).toBe(8)
    expect(store.activeHighlightTaskId).toBe(8)

    store.clearPendingReveal(7)
    expect(store.pendingRevealTaskId).toBe(8)

    store.clearPendingReveal(8)
    vi.advanceTimersByTime(1800)

    expect(store.pendingRevealTaskId).toBeNull()
    expect(store.activeHighlightTaskId).toBeNull()
  })
})
