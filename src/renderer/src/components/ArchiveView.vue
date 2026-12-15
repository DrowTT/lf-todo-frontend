<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { ArchivedTaskGroup, Category } from '../../../shared/types/models'
import { Archive, CheckSquare, RotateCcw } from 'lucide-vue-next'
import { useAppFacade } from '../app/facade/useAppFacade'
import { useAppRuntime } from '../app/runtime'
import { FOCUS_SEARCH_EVENT } from '../composables/useHotkeys'
import { useArchiveStore } from '../store/archive'
import { normalizeCategoryName } from '../utils/quickAdd'
import ArchivedTodoItem from './ArchivedTodoItem.vue'
import TodoSearchBar from './TodoSearchBar.vue'

const app = useAppFacade()
const archiveStore = useArchiveStore()
const { toast } = useAppRuntime()

const searchQuery = ref('')
const isSearchExpanded = ref(false)
const searchBar = ref<{ focusSearch: () => void } | null>(null)
const restoringIds = ref<number[]>([])

const normalizedSearchQuery = computed(() => searchQuery.value.trim().toLocaleLowerCase())
const hasSearch = computed(() => normalizedSearchQuery.value.length > 0)
const filteredGroups = computed(() => {
  if (!hasSearch.value) {
    return archiveStore.groups
  }

  return archiveStore.groups.filter((group) => {
    if (group.task.content.toLocaleLowerCase().includes(normalizedSearchQuery.value)) {
      return true
    }

    return group.subTasks.some((subTask) =>
      subTask.content.toLocaleLowerCase().includes(normalizedSearchQuery.value)
    )
  })
})
const visibleIds = computed(() => filteredGroups.value.map((group) => group.task.id))
const selectedVisibleCount = computed(
  () => visibleIds.value.filter((id) => archiveStore.isSelected(id)).length
)
const areAllVisibleSelected = computed(
  () => visibleIds.value.length > 0 && selectedVisibleCount.value === visibleIds.value.length
)
const selectedCount = computed(() => archiveStore.selectedCount)

function resolveRestoredCategoryId(group: ArchivedTaskGroup, categories: Category[]) {
  const directCategory = categories.find((category) => category.id === group.task.category_id)
  if (directCategory) {
    return directCategory.id
  }

  const archivedCategoryName = group.task.archived_category_name?.trim()
  if (!archivedCategoryName) {
    return null
  }

  const normalizedArchivedCategoryName = normalizeCategoryName(archivedCategoryName)
  return (
    categories.find(
      (category) => normalizeCategoryName(category.name) === normalizedArchivedCategoryName
    )?.id ?? null
  )
}

function handleFocusSearchRequested() {
  searchBar.value?.focusSearch()
}

function toggleSelectAllVisible() {
  const shouldSelect = !areAllVisibleSelected.value
  visibleIds.value.forEach((id) => archiveStore.toggleSelected(id, shouldSelect))
}

async function handleRestore(ids: number[]) {
  if (ids.length === 0) {
    return
  }

  const restoredGroup =
    ids.length === 1
      ? (archiveStore.groups.find((group) => group.task.id === ids[0]) ?? null)
      : null
  restoringIds.value = [...new Set([...restoringIds.value, ...ids])]

  try {
    const restoredCount = await app.restoreArchivedTasks(ids)

    if (!restoredGroup || restoredCount !== 1) {
      return
    }

    const restoredCategoryId = resolveRestoredCategoryId(
      restoredGroup,
      app.customCategories.value.filter((c) => c.kind !== 'note')
    )
    if (!restoredCategoryId) {
      toast.show('待办已取消归档', 'success')
      return
    }

    toast.show('待办已取消归档', 'success', {
      actionLabel: '立即查看',
      onAction: () => {
        void (async () => {
          try {
            await app.revealTask(restoredGroup.task.id, restoredCategoryId)
          } catch (error) {
            console.error('[ArchiveView] reveal restored task failed', error)
            toast.show('跳转任务失败，请稍后重试')
          }
        })()
      },
      duration: 5000
    })
  } finally {
    const restoringSet = new Set(restoringIds.value)
    ids.forEach((id) => restoringSet.delete(id))
    restoringIds.value = [...restoringSet]
  }
}

async function handleRestoreSelected() {
  await handleRestore([...archiveStore.selectedIds])
}

function isRestoring(id: number) {
  return restoringIds.value.includes(id)
}

onMounted(() => {
  window.addEventListener(FOCUS_SEARCH_EVENT, handleFocusSearchRequested)
  if (archiveStore.groups.length === 0) {
    void app.fetchArchivedTaskGroups()
  }
})

onUnmounted(() => {
  window.removeEventListener(FOCUS_SEARCH_EVENT, handleFocusSearchRequested)
})
</script>

<template>
  <div class="archive-panel">
    <header class="archive-panel__header">
      <div
        class="archive-panel__title-group"
        :class="{ 'archive-panel__title-group--hidden': isSearchExpanded }"
      >
        <h1 class="archive-panel__title">已归档</h1>
        <span class="archive-panel__count" :title="`${archiveStore.groups.length} 项已归档`">
          {{ archiveStore.groups.length }}
        </span>
      </div>

      <div
        class="archive-panel__actions"
        :class="{ 'archive-panel__actions--hidden': isSearchExpanded }"
      >
        <button
          v-if="filteredGroups.length > 0"
          class="archive-panel__secondary-btn"
          @click="toggleSelectAllVisible"
        >
          <CheckSquare :size="12" />
          {{ areAllVisibleSelected ? '清空' : '全选' }}
        </button>

        <button
          v-if="selectedCount > 0"
          class="archive-panel__primary-btn"
          :disabled="archiveStore.isRestoring"
          @click="handleRestoreSelected"
        >
          <RotateCcw :size="12" />
          {{ archiveStore.isRestoring ? '恢复中' : `恢复(${selectedCount})` }}
        </button>
      </div>

      <div class="archive-panel__search-layer">
        <TodoSearchBar
          ref="searchBar"
          v-model="searchQuery"
          v-model:expanded="isSearchExpanded"
          placeholder="筛选已归档..."
        />
      </div>
    </header>

    <div class="archive-panel__body">
      <div v-if="archiveStore.isLoading" class="archive-panel__empty">
        <div class="archive-panel__empty-icon">
          <Archive :size="22" :stroke-width="1.35" />
        </div>
        <div class="archive-panel__empty-title">加载中...</div>
      </div>

      <div v-else-if="archiveStore.groups.length === 0" class="archive-panel__empty">
        <div class="archive-panel__empty-icon">
          <Archive :size="22" :stroke-width="1.35" />
        </div>
        <div class="archive-panel__empty-title">暂无已归档待办</div>
        <div class="archive-panel__empty-hint">归档后的任务会保存在这里</div>
      </div>

      <div v-else-if="filteredGroups.length === 0" class="archive-panel__empty">
        <div class="archive-panel__empty-icon">
          <Archive :size="22" :stroke-width="1.35" />
        </div>
        <div class="archive-panel__empty-title">没有匹配结果</div>
        <div class="archive-panel__empty-hint">换个关键词试试</div>
      </div>

      <div v-else class="archive-panel__cards">
        <ArchivedTodoItem
          v-for="group in filteredGroups"
          :key="group.task.id"
          :group="group"
          :highlight-query="searchQuery"
          :selected="archiveStore.isSelected(group.task.id)"
          :restoring="isRestoring(group.task.id)"
          @toggle-select="archiveStore.toggleSelected(group.task.id, $event)"
          @restore="void handleRestore([group.task.id])"
        />
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.archive-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  flex: 1;
  min-width: 0;
  background: $bg-primary;
  overflow: hidden;

  &__header {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    height: 38px;
    padding: 2px 14px 8px 22px;
    background: $bg-primary;
    border-bottom: 1px solid $border-subtle;
  }

  &__title-group {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 7px;
    transition: opacity 0.14s ease 0.08s;

    &--hidden {
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.1s ease 0s;
    }
  }

  &__title {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
    color: $text-primary;
    letter-spacing: -0.025em;
    line-height: 1.25;
    white-space: nowrap;
  }

  &__count {
    font-size: $font-sm;
    font-weight: 500;
    color: $text-muted;
    font-variant-numeric: tabular-nums;
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    padding-right: 34px;
    transition: opacity 0.14s ease 0.08s;

    &--hidden {
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.1s ease 0s;
    }
  }

  &__search-layer {
    position: absolute;
    top: 2px;
    bottom: 8px;
    left: 22px;
    right: 14px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    pointer-events: none;

    :deep(.todo-search) {
      --collapsed-size: 28px;
      pointer-events: auto;
    }

    :deep(.todo-search--expanded) {
      width: 100%;
      max-width: 100%;
    }
  }

  &__badge {
    display: inline-flex;
    align-items: baseline;
    gap: 4px;
    padding: 4px 10px;
    background: $bg-subtle;
    border: 1px solid $border-subtle;
    border-radius: 999px;
  }

  &__badge-num {
    font-size: $font-md;
    font-weight: 700;
    color: $text-primary;
    font-variant-numeric: tabular-nums;
  }

  &__badge-label {
    font-size: $font-xs;
    color: $text-muted;
  }

  &__secondary-btn,
  &__primary-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 9px;
    border: none;
    border-radius: 999px;
    font-size: $font-xs;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color $transition-fast,
      color $transition-fast;

    &:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
  }

  &__secondary-btn {
    background: var(--surface-subtle);
    color: $text-secondary;

    &:hover:not(:disabled) {
      color: $text-primary;
      background: var(--border-default);
    }
  }

  &__primary-btn {
    background: $accent-color;
    color: var(--accent-on-ink);

    &:hover:not(:disabled) {
      background: $accent-hover;
    }
  }

  &__body {
    flex: 1;
    overflow-x: hidden;
    overflow-y: scroll;
    scrollbar-gutter: stable;
    background: $bg-primary;

    &::-webkit-scrollbar {
      width: 5px;
    }

    &::-webkit-scrollbar-track {
      background: transparent;
    }

    &::-webkit-scrollbar-thumb {
      background: transparent;
      border-radius: 999px;
    }

    &:hover::-webkit-scrollbar-thumb {
      background: var(--scrollbar-thumb);
    }

    &::-webkit-scrollbar-thumb:hover {
      background: var(--scrollbar-thumb-hover);
    }
  }

  &__cards {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 4px 7px 28px 14px;
  }

  &__empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100%;
    min-height: 180px;
    padding: 0 24px 36px;
    gap: 5px;
    text-align: center;
    user-select: none;
  }

  &__empty-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 4px;
    color: rgba(var(--ink-rgb), 0.22);
  }

  &__empty-title {
    font-size: 13px;
    font-weight: 500;
    color: rgba(var(--ink-rgb), 0.46);
    letter-spacing: 0.01em;
  }

  &__empty-hint {
    font-size: 11.5px;
    color: rgba(var(--ink-rgb), 0.3);
    line-height: 1.5;
  }
}
</style>
