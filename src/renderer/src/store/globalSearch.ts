import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { Note, Task } from '../../../shared/types/models'
import { useAppRuntime } from '../app/runtime'
import type { SearchTasksInput } from '../services/repositories/taskRepository'
import type { TaskView } from '../utils/taskNavigation'
import { useAppSessionStore } from './appSession'
import { useCategoryStore } from './category'

export type GlobalSearchScope = 'all' | 'current'

const SEARCH_RESULT_LIMIT = 24
const TASK_HIGHLIGHT_DURATION_MS = 1800

interface ScopeContext {
  taskView: TaskView
}

type OpenOptions = Partial<ScopeContext> & {
  scope?: GlobalSearchScope
  preserveQuery?: boolean
}

export const useGlobalSearchStore = defineStore('globalSearch', () => {
  const { repositories, toast } = useAppRuntime()
  const appSessionStore = useAppSessionStore()
  const categoryStore = useCategoryStore()

  const isOpen = ref(false)
  const query = ref('')
  const scope = ref<GlobalSearchScope>('all')
  const pendingRevealNoteId = ref<number | null>(null)
  const matchedTasks = ref<(Task | Note)[]>([])
  const results = computed(() =>
    matchedTasks.value.filter((task) => categoryStore.findCustomCategory(task.category_id))
  )
  const isLoading = ref(false)
  const selectedIndex = ref(0)
  const pendingRevealTaskId = ref<number | null>(null)
  const activeHighlightTaskId = ref<number | null>(null)

  const selectedTask = computed(() => results.value[selectedIndex.value] ?? null)

  let latestSearchRequestId = 0
  let highlightTimer: ReturnType<typeof setTimeout> | null = null

  function getCurrentTaskView(): TaskView {
    return appSessionStore.selectedTaskView
  }

  function normalizeScope(nextScope: GlobalSearchScope, taskView: TaskView): GlobalSearchScope {
    if (
      nextScope === 'current' &&
      taskView.kind === 'category' &&
      categoryStore.findCustomCategory(taskView.categoryId)
    ) {
      return 'current'
    }

    return 'all'
  }

  function resolveOpenOptions(
    nextScopeOrOptions: GlobalSearchScope | OpenOptions,
    options?: ScopeContext & {
      preserveQuery?: boolean
    }
  ) {
    if (typeof nextScopeOrOptions === 'string') {
      return {
        scope: nextScopeOrOptions,
        taskView: options?.taskView ?? getCurrentTaskView(),
        preserveQuery: options?.preserveQuery ?? false
      }
    }

    return {
      scope: nextScopeOrOptions.scope ?? 'all',
      taskView: nextScopeOrOptions.taskView ?? getCurrentTaskView(),
      preserveQuery: nextScopeOrOptions.preserveQuery ?? false
    }
  }

  function open(
    nextScopeOrOptions: GlobalSearchScope | OpenOptions,
    options?: ScopeContext & {
      preserveQuery?: boolean
    }
  ) {
    const resolvedOpenOptions = resolveOpenOptions(nextScopeOrOptions, options)
    const resolvedScope = normalizeScope(resolvedOpenOptions.scope, resolvedOpenOptions.taskView)

    if (!isOpen.value || !resolvedOpenOptions.preserveQuery) {
      query.value = ''
      matchedTasks.value = []
      selectedIndex.value = 0
    }

    scope.value = resolvedScope
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
    isLoading.value = false
    selectedIndex.value = 0
  }

  function setQuery(value: string) {
    query.value = value
    selectedIndex.value = 0
  }

  function setScope(
    nextScope: GlobalSearchScope,
    options: {
      taskView: TaskView
    }
  ) {
    scope.value = normalizeScope(nextScope, options.taskView)
    selectedIndex.value = 0
  }

  async function search(input: SearchTasksInput) {
    const trimmedQuery = input.query.trim()
    const requestId = ++latestSearchRequestId

    const categoryId = input.categoryId ?? null

    if (
      !trimmedQuery ||
      !repositories.task.searchTasks ||
      (categoryId !== null && !categoryStore.findCustomCategory(categoryId))
    ) {
      matchedTasks.value = []
      isLoading.value = false
      selectedIndex.value = 0
      return []
    }

    isLoading.value = true

    try {
      const kind = categoryStore.findCustomCategory(categoryId)?.kind
      const request = {
        query: trimmedQuery,
        categoryId,
        limit: input.limit ?? SEARCH_RESULT_LIMIT
      }
      const [tasks, notes] = await Promise.all([
        kind === 'note' ? [] : repositories.task.searchTasks(request),
        categoryId !== null && kind !== 'note' ? [] : repositories.note.searchNotes(request)
      ])
      const nextResults = [...tasks, ...notes]

      if (requestId !== latestSearchRequestId) {
        return []
      }

      matchedTasks.value = nextResults
      const visibleResults = results.value
      selectedIndex.value =
        visibleResults.length === 0 ? 0 : Math.min(selectedIndex.value, visibleResults.length - 1)

      return visibleResults
    } catch (error) {
      if (requestId === latestSearchRequestId) {
        matchedTasks.value = []
        selectedIndex.value = 0
        toast.show('搜索失败，请稍后重试')
      }
      console.error('[globalSearchStore] search failed', error)
      return []
    } finally {
      if (requestId === latestSearchRequestId) {
        isLoading.value = false
      }
    }
  }

  function moveSelection(step: number) {
    if (results.value.length === 0) return

    const lastIndex = results.value.length - 1
    const nextIndex = selectedIndex.value + step
    selectedIndex.value = Math.min(Math.max(nextIndex, 0), lastIndex)
  }

  function moveSelectionToEdge(edge: 'start' | 'end') {
    if (results.value.length === 0) return
    selectedIndex.value = edge === 'start' ? 0 : results.value.length - 1
  }

  function selectIndex(index: number) {
    if (index < 0 || index >= results.value.length) return
    selectedIndex.value = index
  }

  function markTaskForReveal(taskId: number) {
    pendingRevealTaskId.value = taskId
  }

  function clearPendingReveal(taskId?: number) {
    if (taskId !== undefined && pendingRevealTaskId.value !== taskId) {
      return
    }

    pendingRevealTaskId.value = null
  }

  function highlightTask(taskId: number) {
    activeHighlightTaskId.value = taskId

    if (highlightTimer) {
      clearTimeout(highlightTimer)
    }

    highlightTimer = setTimeout(() => {
      if (activeHighlightTaskId.value === taskId) {
        activeHighlightTaskId.value = null
      }
      highlightTimer = null
    }, TASK_HIGHLIGHT_DURATION_MS)
  }

  return {
    isOpen,
    query,
    scope,
    results,
    isLoading,
    selectedIndex,
    selectedTask,
    pendingRevealNoteId,
    pendingRevealTaskId,
    activeHighlightTaskId,
    open,
    close,
    setQuery,
    setScope,
    search,
    moveSelection,
    moveSelectionToEdge,
    selectIndex,
    markTaskForReveal,
    clearPendingReveal,
    highlightTask
  }
})
