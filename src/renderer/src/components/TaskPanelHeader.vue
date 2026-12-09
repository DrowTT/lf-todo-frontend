<script setup lang="ts">
import { ref } from 'vue'
import TodoSearchBar from './TodoSearchBar.vue'

defineProps<{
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
    <div class="task-panel-header__title-group">
      <h1 class="task-panel-header__title">
        {{ title }}
      </h1>
      <span v-if="hasTaskScope" class="task-panel-header__count" :title="`${pendingCount} 项待办`">
        {{ pendingCount }}
      </span>
      <span v-if="isReordering" class="task-panel-header__status">保存中...</span>
    </div>

    <div class="task-panel-header__actions">
      <TodoSearchBar
        v-if="hasTaskScope"
        ref="searchBar"
        v-model="searchQuery"
        v-model:expanded="searchExpanded"
        placeholder="筛选当前列表..."
      />
      <button
        v-if="hasTaskScope && completedCount > 0"
        :disabled="isArchivingCompleted"
        class="task-panel-header__clear-btn"
        :title="archiveTitle"
        @click="emit('archiveCompleted')"
      >
        {{ isArchivingCompleted ? '归档中...' : archiveLabel }}
      </button>
    </div>
  </header>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.task-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $spacing-lg;
  padding: 28px 32px 12px;
  background: $bg-primary;
  -webkit-app-region: drag;
}

.task-panel-header__title-group {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.task-panel-header__title {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.25;
  color: $text-primary;
  white-space: nowrap;
}

.task-panel-header__count {
  flex-shrink: 0;
  font-size: $font-md;
  font-weight: 500;
  color: $text-muted;
  font-variant-numeric: tabular-nums;
}

.task-panel-header__status {
  font-size: $font-xs;
  color: $text-muted;
}

.task-panel-header__actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  -webkit-app-region: no-drag;
}

.task-panel-header__clear-btn {
  height: 30px;
  padding: 0 10px;
  background: transparent;
  border: 1px solid $border-color;
  border-radius: 7px;
  font-size: $font-xs;
  font-weight: 500;
  color: $text-secondary;
  cursor: pointer;
  transition:
    border-color $transition-fast,
    color $transition-fast,
    background-color $transition-fast;

  &:hover:not(:disabled) {
    border-color: $border-light;
    color: $text-primary;
    background: $bg-subtle;
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}
</style>
