import { afterEach, describe, expect, it, vi } from 'vitest'
import { QUICK_ADD_NO_CATEGORY_HINT, useQuickAddComposer } from './useQuickAddComposer'
import { createCategory, createTask } from '../test/factories'
import type { Category } from '../../../shared/types/models'

const systemCategory = createCategory()
const workCategory = createCategory({ id: 2, name: '工作', is_system: false })

function setupQuickAdd(categories: Category[]) {
  const submit = vi.fn().mockImplementation(async ({ categoryId, categoryName, content }) => {
    const category = categoryName
      ? createCategory({ id: 4, name: categoryName, is_system: false })
      : categories.find((item) => item.id === categoryId)!
    return {
      task: createTask({ id: 9, content, category_id: category.id }),
      category,
      categoryCreated: categoryName !== null
    }
  })

  vi.stubGlobal('window', {
    api: {
      db: { getCategories: vi.fn().mockResolvedValue(categories) },
      quickAdd: { submit }
    },
    localStorage
  })

  return { composer: useQuickAddComposer(), submit }
}

afterEach(() => vi.unstubAllGlobals())

describe('useQuickAddComposer 自定义分类', () => {
  it('无分类前缀时提交到第一个自定义分类', async () => {
    const { composer, submit } = setupQuickAdd([
      systemCategory,
      workCategory,
      createCategory({ id: 3, name: '生活', is_system: false })
    ])
    await composer.loadCategories()
    composer.draft.value = '快速捕获'

    expect(composer.categories.value.map((category) => category.id)).toEqual([2, 3])
    expect(composer.defaultCategoryLabel.value).toBe('工作')
    expect((await composer.submit())?.task.category_id).toBe(workCategory.id)
    expect(submit).toHaveBeenCalledWith({
      content: '快速捕获',
      categoryId: workCategory.id,
      categoryName: null
    })
  })

  it('没有自定义分类时保留待办内容并提示如何创建分类', async () => {
    const { composer, submit } = setupQuickAdd([systemCategory])
    await composer.loadCategories()
    composer.draft.value = '尚未选择分类'

    expect(composer.defaultCategory.value).toBeNull()
    expect(await composer.submit()).toBeNull()
    expect(composer.errorMessage.value).toBe(QUICK_ADD_NO_CATEGORY_HINT)
    expect(composer.draft.value).toBe('尚未选择分类')
    expect(submit).not.toHaveBeenCalled()
  })

  it('系统分类名称不会成为匹配、新分类或提交目标', async () => {
    const legacyCategory = createCategory({ name: '全部' })
    const { composer, submit } = setupQuickAdd([legacyCategory, workCategory])
    await composer.loadCategories()

    for (const name of ['暂存区', '全部']) {
      composer.draft.value = `#${name} 新待办`
      expect(composer.previewMatches.value).toEqual([])
      expect(composer.resolution.value.kind).toBe('unavailable')
      expect(await composer.submit()).toBeNull()
    }
    expect(submit).not.toHaveBeenCalled()
  })

  it('没有自定义分类时可以用前缀创建分类并提交', async () => {
    const { composer, submit } = setupQuickAdd([systemCategory])
    await composer.loadCategories()
    composer.draft.value = '#项目 推进自动化测试'

    expect((await composer.submit())?.categoryCreated).toBe(true)
    expect(composer.selectedCategory.value?.name).toBe('项目')
    expect(submit).toHaveBeenCalledWith({
      content: '推进自动化测试',
      categoryId: null,
      categoryName: '项目'
    })
  })
})

it('快速添加拒绝已被便签占用的分类名', async () => {
  const { composer, submit } = setupQuickAdd([
    { ...workCategory, name: 'Memo', id: 9, kind: 'note' },
    workCategory
  ])
  await composer.loadCategories()
  expect(composer.categories.value).toEqual([workCategory])
  composer.draft.value = '#MEMO 记录'
  expect(await composer.submit()).toBeNull()
  expect(composer.errorMessage.value).toBe('快速添加暂不支持便签分类')
  expect(submit).not.toHaveBeenCalled()
})
