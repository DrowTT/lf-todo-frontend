import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { useAppFacade } from '../app/facade/useAppFacade'
import CategoryList from '../components/CategoryList.vue'
import TodoList from '../components/TodoList.vue'
import TitleBar from '../layout/TitleBar.vue'
import { useGlobalSearchStore } from '../store/globalSearch'
import {
  createCategory,
  createCategoryRepository,
  createTask,
  createTaskRepository,
  installTestRuntime
} from '../test/factories'
import {
  ARCHIVE_TASK_VIEW,
  createCategoryTaskView,
  getTaskViewLabel,
  normalizeTaskView
} from './taskNavigation'

const sessionKey = 'lf-todo:app-session'
const savedCategoryKey = 'lf-todo:current-category-id'
const inbox = createCategory()
const firstCategory = createCategory({ id: 2, name: '工作', is_system: false })
const secondCategory = createCategory({ id: 3, name: '生活', is_system: false })

function setupNavigation(categories = [inbox, firstCategory, secondCategory]) {
  const categoryRepository = createCategoryRepository({
    getCategories: vi.fn(async () => categories),
    deleteCategory: vi.fn(async (id) => {
      categories = categories.filter((category) => category.id !== id)
    })
  })
  const taskRepository = createTaskRepository({
    getTasks: vi.fn(async (categoryId) => [createTask({ id: categoryId, category_id: categoryId })])
  })
  const { pinia } = installTestRuntime({ categoryRepository, taskRepository })

  const app = useAppFacade()
  app.appSessionStore.hydrate()
  return { app, taskRepository, pinia }
}

describe('任务视图恢复', () => {
  it.each(['all', 'today', 'upcoming', 'open', 'highPriority', 'recent'])(
    '旧系统视图 %s 使用分类回退值',
    (view) => {
      const fallback = createCategoryTaskView(null)
      expect(normalizeTaskView({ kind: 'system', view }, fallback)).toEqual(fallback)
    }
  )

  it('恢复归档会话，系统分类没有列表标题', () => {
    expect(normalizeTaskView(ARCHIVE_TASK_VIEW, createCategoryTaskView(null))).toEqual(
      ARCHIVE_TASK_VIEW
    )
    expect(getTaskViewLabel(createCategoryTaskView(inbox.id), inbox)).toBe('')
  })

  it('首次启动加载第一个自定义分类的任务', async () => {
    const { app, taskRepository } = setupNavigation()
    await app.fetchCategories()

    expect(app.selectedTaskView.value).toEqual(createCategoryTaskView(firstCategory.id))
    expect(taskRepository.getTasks).toHaveBeenCalledWith(firstCategory.id)
    expect(app.tasks.value.map((task) => task.category_id)).toEqual([firstCategory.id])
  })

  it.each([
    { selectedTaskView: { kind: 'system', view: 'all' } },
    { taskListView: 'all' },
    { selectedTaskView: createCategoryTaskView(inbox.id) },
    { selectedTaskView: { kind: 'system', view: 'today' } }
  ])('迁移旧会话 %j 时跳过旧的系统分类编号', async (legacySnapshot) => {
    localStorage.setItem(sessionKey, JSON.stringify(legacySnapshot))
    localStorage.setItem(savedCategoryKey, String(inbox.id))
    const { app } = setupNavigation()
    await app.fetchCategories()

    expect(app.selectedTaskView.value).toEqual(createCategoryTaskView(firstCategory.id))
    expect(JSON.parse(localStorage.getItem(sessionKey) ?? '{}')).toMatchObject({
      selectedTaskView: createCategoryTaskView(firstCategory.id)
    })
  })

  it.each([{ taskListView: 'all' }, { selectedTaskView: createCategoryTaskView(inbox.id) }])(
    '迁移旧会话 %j 时优先恢复记住的自定义分类',
    async (legacySnapshot) => {
      localStorage.setItem(sessionKey, JSON.stringify(legacySnapshot))
      localStorage.setItem(savedCategoryKey, String(secondCategory.id))
      const { app } = setupNavigation()
      await app.fetchCategories()

      expect(app.activeTaskCategoryId.value).toBe(secondCategory.id)
    }
  )

  it('没有自定义分类时清除旧选择，退出归档后显示空状态并隐藏输入框', async () => {
    localStorage.setItem(
      sessionKey,
      JSON.stringify({
        selectedTaskView: createCategoryTaskView(inbox.id)
      })
    )
    const { app, pinia, taskRepository } = setupNavigation([inbox])
    await app.fetchCategories()

    expect(app.selectedTaskView.value).toEqual(createCategoryTaskView(null))
    expect(taskRepository.getTasks).not.toHaveBeenCalled()
    expect(await app.addTask('待办')).toBe(false)
    expect(taskRepository.createTask).not.toHaveBeenCalled()

    await app.toggleArchivePane()
    await app.toggleArchivePane()
    expect(app.selectedTaskView.value).toEqual(createCategoryTaskView(null))

    const list = mount(TodoList, { global: { plugins: [pinia] } })
    try {
      expect(list.get('.todo-panel__empty-title').text()).toBe('暂无分类')
      expect(list.text()).toContain('点击右侧「+」新建分类')
      expect(list.find('textarea').exists()).toBe(false)
    } finally {
      list.unmount()
    }
  })

  it('重启后退出归档回到最近选择的自定义分类', async () => {
    const { app } = setupNavigation()
    await app.fetchCategories()
    await app.selectCategory(secondCategory.id)
    await app.toggleArchivePane()

    const { app: restartedApp } = setupNavigation()
    await restartedApp.fetchCategories()
    expect(restartedApp.isArchiveTaskViewActive.value).toBe(true)
    await restartedApp.toggleArchivePane()
    expect(restartedApp.activeTaskCategoryId.value).toBe(secondCategory.id)
  })

  it('删除当前分类后优先切换到其他自定义分类，最后清空选择', async () => {
    const { app } = setupNavigation()
    await app.fetchCategories()
    await app.selectCategory(secondCategory.id)
    await app.deleteCategory(secondCategory.id)
    expect(app.activeTaskCategoryId.value).toBe(firstCategory.id)

    await app.deleteCategory(firstCategory.id)
    expect(app.activeTaskCategoryId.value).toBeNull()
    expect(app.tasks.value).toEqual([])
  })

  it('拒绝查看、添加或移动任务到系统分类，并允许自定义分类内操作', async () => {
    const { app, taskRepository } = setupNavigation()
    await app.fetchCategories()
    expect(await app.selectCategory(inbox.id)).toBe(false)
    await app.revealTask(1, inbox.id)
    expect(useGlobalSearchStore().pendingRevealTaskId).toBeNull()
    expect(app.activeTaskCategoryId.value).toBe(firstCategory.id)

    expect(await app.moveTaskToCategory(firstCategory.id, inbox.id)).toBe(false)
    expect(taskRepository.moveTaskToCategory).not.toHaveBeenCalled()

    app.appSessionStore.setSelectedTaskView(createCategoryTaskView(inbox.id))
    expect(await app.addTask('旧会话中的待办')).toBe(false)
    expect(taskRepository.createTask).not.toHaveBeenCalled()

    await app.selectCategory(firstCategory.id)
    await app.addTask('工作待办')
    expect(taskRepository.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ content: '工作待办', categoryId: firstCategory.id })
    )
    expect(await app.moveTaskToCategory(firstCategory.id, secondCategory.id)).toBe(true)
    expect(taskRepository.moveTaskToCategory).toHaveBeenCalledWith(
      firstCategory.id,
      secondCategory.id
    )
  })

  it('右栏和移动菜单只显示自定义分类，顶栏可打开全局搜索和切换归档', async () => {
    const { app, pinia } = setupNavigation()
    await app.fetchCategories()
    await app.selectCategory(secondCategory.id)
    const options = { global: { plugins: [pinia], directives: { tooltip: () => {} } } }
    const rail = mount(CategoryList, options)
    const titleBar = mount(TitleBar, options)
    const list = mount(TodoList, options)

    try {
      expect(rail.findAll('.index-tab').map((tab) => tab.text())).toEqual(['工作', '生活'])
      expect(rail.find('button[aria-label="新建分类"]').exists()).toBe(true)
      expect(
        titleBar.findAll('.sheet-topbar__icon-btn').map((button) => button.attributes('aria-label'))
      ).toEqual(['窗口置顶', '全局搜索', '已归档', '设置'])

      await list.get('.card').trigger('contextmenu')
      expect(
        Array.from(document.querySelectorAll('.task-move-menu__item'), (item) =>
          item.textContent?.trim()
        )
      ).toEqual(['工作'])

      const globalSearch = useGlobalSearchStore()
      await titleBar.get('button[aria-label="全局搜索"]').trigger('click')
      expect(globalSearch.isOpen).toBe(true)
      expect(globalSearch.scope).toBe('all')
      globalSearch.close()

      const archiveButton = titleBar.get('button[aria-label="已归档"]')
      await archiveButton.trigger('click')
      await flushPromises()
      expect(archiveButton.attributes('aria-pressed')).toBe('true')
      await archiveButton.trigger('click')
      await flushPromises()
      expect(archiveButton.attributes('aria-pressed')).toBe('false')
      expect(app.activeTaskCategoryId.value).toBe(secondCategory.id)
    } finally {
      list.unmount()
      titleBar.unmount()
      rail.unmount()
    }
  })
})

describe('窗口置顶', () => {
  it.each([
    { platform: 'MacIntel', windowControls: [] },
    { platform: 'Win32', windowControls: ['最小化', '关闭'] }
  ])('$platform 的顶栏顺序、初始置顶和切换状态', async ({ platform, windowControls }) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    const { pinia, runtime } = installTestRuntime()
    vi.mocked(runtime.window.getAlwaysOnTop).mockResolvedValue(true)
    const titleBar = mount(TitleBar, {
      global: { plugins: [pinia], directives: { tooltip: () => {} } }
    })

    try {
      expect(
        titleBar
          .findAll('.sheet-topbar__tools button')
          .map((button) => button.attributes('aria-label'))
      ).toEqual(['窗口置顶', '全局搜索', '已归档', '设置', ...windowControls])

      const pin = titleBar.get('button[aria-label="窗口置顶"]')
      await flushPromises()
      expect(pin.attributes('aria-pressed')).toBe('true')
      expect(pin.classes()).toContain('sheet-topbar__icon-btn--active')

      await pin.trigger('click')
      expect(runtime.window.toggleAlwaysOnTop).toHaveBeenCalledOnce()
      const [[onPinChanged]] = vi.mocked(runtime.window.onAlwaysOnTopChanged).mock.calls
      onPinChanged(false)
      await flushPromises()
      expect(pin.attributes('aria-pressed')).toBe('false')
    } finally {
      titleBar.unmount()
    }
  })
})
