import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { Category } from '../../../shared/types/models'
import { useAppRuntime } from '../app/runtime'
import { clearStoredValue, readStoredNumber, writeStoredNumber } from '../utils/localStorage'
import {
  buildPendingOperationKey,
  hasPendingOperation,
  pendingOperations,
  runAsyncAction
} from '../services/runAsyncAction'

// ─── localStorage 持久化封装 ──────────────────────────────────────
// 统一使用 lf-todo: 前缀（与 useSidebarResize.ts、subtask store 保持一致的命名规范）
const CURRENT_CATEGORY_STORAGE_KEY = 'lf-todo:current-category-id'

const persistence = {
  get: () => readStoredNumber(CURRENT_CATEGORY_STORAGE_KEY),
  set: (id: number) => writeStoredNumber(CURRENT_CATEGORY_STORAGE_KEY, id),
  clear: () => clearStoredValue(CURRENT_CATEGORY_STORAGE_KEY)
}
// ─────────────────────────────────────────────────────────────────

function categoryError(e: unknown, fallback: string) {
  const message =
    e instanceof Error
      ? e.message.replace(/^(?:Error invoking remote method '[^']+': )?(?:Error: )?/, '')
      : ''
  return /^(已存在同名的(待办|便签)分类「.*」|「暂存区」为系统保留分类名，请换一个名称)$/.test(
    message
  )
    ? message
    : fallback
}
const CATEGORY_OPERATION_TYPES = {
  reorder: 'category:reorder'
} as const

/**
 * 分类 Store（Pinia setup store）
 *
 * 选用 setup store 而非 options store，原因：
 * 1. 与 Vue 3 Composition API 保持一致的编码风格
 * 2. 规避 options store 中 this 绑定在某些场景下的歧义
 * 3. ref / computed 天然没有解构丢失响应性的问题
 */
export const useCategoryStore = defineStore('category', () => {
  const categories = ref<Category[]>([])
  const lastCustomCategoryId = ref(persistence.get())
  const customCategories = computed(() =>
    categories.value.filter((category) => !category.is_system)
  )
  const preferredCategoryId = computed(
    () =>
      findCustomCategory(lastCustomCategoryId.value)?.id ?? customCategories.value[0]?.id ?? null
  )

  const { repositories, toast } = useAppRuntime()
  const categoryRepository = repositories.category
  const isReorderingCategories = computed(() =>
    hasPendingOperation({ type: CATEGORY_OPERATION_TYPES.reorder })
  )

  async function _loadList() {
    try {
      categories.value = await categoryRepository.getCategories()
    } catch (e) {
      console.error('[categoryStore] _loadList 失败:', e)
      throw e
    }
  }

  function findCustomCategory(id: number | null): Category | null {
    return customCategories.value.find((category) => category.id === id) ?? null
  }

  function clearMissingCustomCategory() {
    if (lastCustomCategoryId.value !== null && !findCustomCategory(lastCustomCategoryId.value)) {
      lastCustomCategoryId.value = null
      persistence.clear()
    }
  }

  async function fetchCategories() {
    try {
      await _loadList()
      clearMissingCustomCategory()
    } catch (e) {
      console.error('[categoryStore] fetchCategories 失败:', e)
      toast.show('加载分类列表失败，请重试')
      throw e
    }
  }

  async function addCategory(name: string, kind: Category['kind'] = 'todo') {
    try {
      const category = await categoryRepository.createCategory(name, kind)
      await _loadList()
      return category
    } catch (e) {
      console.error('[categoryStore] addCategory 失败:', e)
      toast.show(categoryError(e, '创建分类失败，请重试'))
      throw e
    }
  }

  async function deleteCategory(id: number) {
    try {
      await categoryRepository.deleteCategory(id)
      await _loadList()
      clearMissingCustomCategory()
    } catch (e) {
      console.error('[categoryStore] deleteCategory 失败:', e)
      toast.show('删除分类失败，请重试')
      throw e
    }
  }

  async function updateCategory(id: number, name: string) {
    try {
      await categoryRepository.updateCategory(id, name)
      await _loadList()
    } catch (e) {
      console.error('[categoryStore] updateCategory 失败:', e)
      toast.show(categoryError(e, '更新分类失败，请重试'))
      throw e
    }
  }

  function restoreCategoryOrder(previousOrderedIds: number[]) {
    const categoriesById = new Map(categories.value.map((category) => [category.id, category]))
    const orderedCategories = previousOrderedIds
      .map((id) => categoriesById.get(id))
      .filter((category): category is Category => Boolean(category))
    const systemCategories = categories.value.filter((category) => category.is_system)
    const customCategories = categories.value.filter((category) => !category.is_system)

    if (orderedCategories.length === customCategories.length) {
      categories.value = [...systemCategories, ...orderedCategories]
    }
  }

  async function reorderCategories(previousOrderedIds: number[]) {
    const orderedIds = categories.value
      .filter((category) => !category.is_system)
      .map((category) => category.id)

    if (
      previousOrderedIds.length === orderedIds.length &&
      previousOrderedIds.every((categoryId, index) => categoryId === orderedIds[index])
    ) {
      return true
    }

    return runAsyncAction({
      key: buildPendingOperationKey(CATEGORY_OPERATION_TYPES.reorder, 'custom'),
      type: CATEGORY_OPERATION_TYPES.reorder,
      entityId: 'custom',
      execute: () => categoryRepository.reorderCategories(orderedIds),
      rollback: () => {
        restoreCategoryOrder(previousOrderedIds)
      },
      errorMessage: '保存分类排序失败，请重试',
      notifyError: toast.show,
      logPrefix: '[categoryStore] reorderCategories 失败'
    })
  }

  function rememberCustomCategory(category: Category) {
    if (!category.is_system && lastCustomCategoryId.value !== category.id) {
      lastCustomCategoryId.value = category.id
      persistence.set(category.id)
    }
  }

  return {
    categories,
    customCategories,
    findCustomCategory,
    preferredCategoryId,
    pendingOperations,
    isReorderingCategories,
    fetchCategories,
    addCategory,
    deleteCategory,
    updateCategory,
    reorderCategories,
    rememberCustomCategory
  }
})
