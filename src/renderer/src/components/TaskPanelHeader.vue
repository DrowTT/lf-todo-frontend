<script setup lang="ts">
import { ref } from 'vue'
import TodoSearchBar from './TodoSearchBar.vue'

defineProps<{
  noteMode?: boolean
  title: string
  hasTaskScope: boolean
  pendingCount: number
  isReordering: boolean
  completedCount: number
  isArchivingCompleted: boolean
  archiveTitle: string
  archiveLabel: string
}>()

const emit = defineEmits<{
  archiveCompleted: []
}>()

const searchQuery = defineModel<string>('searchQuery', { default: '' })
const searchExpanded = defineModel<boolean>('searchExpanded', { default: false })
const searchBar = ref<{ focusSearch: () => void } | null>(null)

function focusSearch() {
  searchBar.value?.focusSearch()
}

defineExpose({
  focusSearch
})
</script>

<template>
  <header class="task-panel-header">
    <div
      class="task-panel-header__title-group"
      :class="{ 'task-panel-header__title-group--hidden': searchExpanded }"
    >
      <h1 class="task-panel-header__title">
        {{ title }}
      </h1>
      <span
        v-if="hasTaskScope"
        class="task-panel-header__count"
        :title="`${pendingCount} ${noteMode ? '条便签' : '项待办'}`"
      >
        {{ pendingCount }}{{ noteMode ? ' 条便签' : '' }}
      </span>
      <span v-if="isReordering" class="task-panel-header__status">保存中...</span>
    </div>

    <div
      v-if="hasTaskScope"
      class="task-panel-header__actions"
      :class="{ 'task-panel-header__actions--hidden': searchExpanded }"
    >
      <button
        v-if="completedCount > 0"
        v-tooltip="archiveTitle"
        :disabled="isArchivingCompleted"
        class="task-panel-header__clear-btn"
        @click="emit('archiveCompleted')"
      >
        {{ isArchivingCompleted ? '归档中...' : `归档 (${completedCount})` }}
      </button>
    </div>

    <div v-if="hasTaskScope" class="task-panel-header__search-layer">
      <TodoSearchBar
        ref="searchBar"
        v-model="searchQuery"
        v-model:expanded="searchExpanded"
        placeholder="筛选当前列表..."
      />
    </div>
  </header>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.task-panel-header {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 38px;
  padding: 2px 14px 8px 22px;
  background: $bg-primary;
}

.task-panel-header__title-group {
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

.task-panel-header__title {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.25;
  color: $text-primary;
  white-space: nowrap;
}

.task-panel-header__count {
  flex-shrink: 0;
  font-size: $font-sm;
  font-weight: 500;
  color: $text-muted;
  font-variant-numeric: tabular-nums;
}

.task-panel-header__status {
  font-size: $font-xs;
  color: $text-muted;
}

/* 右侧固定预留筛选图标槽位，避免展开/收起搜索框时按钮闪现或与标题重叠 */
.task-panel-header__actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
  padding-right: 34px;
  transition: opacity 0.14s ease 0.08s;

  &--hidden {
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.1s ease 0s;
  }
}

.task-panel-header__search-layer {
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

.task-panel-header__clear-btn {
  height: 24px;
  padding: 0 9px;
  background: var(--surface-subtle);
  border: none;
  border-radius: 999px;
  font-size: $font-xs;
  font-weight: 500;
  color: $text-secondary;
  cursor: pointer;
  white-space: nowrap;
  transition:
    color $transition-fast,
    background-color $transition-fast;

  &:hover:not(:disabled) {
    color: $text-primary;
    background: var(--border-default);
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}
</style>
