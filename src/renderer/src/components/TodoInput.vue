<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { CornerDownLeft, Plus } from 'lucide-vue-next'
import { DEFAULT_TASK_PRIORITY } from '../../../shared/constants/task'
import type { TaskDueState, TaskPriority } from '../../../shared/types/models'
import { useAppFacade } from '../app/facade/useAppFacade'
import { useAutoHeight } from '../composables/useAutoHeight'
import { isPlainEnterKey, isPlainEscapeKey } from '../utils/ime'
import { useAppSessionStore } from '../store/appSession'
import TaskDueDatePicker from './TaskDueDatePicker.vue'
import TaskPriorityPicker from './TaskPriorityPicker.vue'
import { cloneTaskDueState, EMPTY_TASK_DUE_STATE, hasTaskDue } from '../utils/taskDue'

const app = useAppFacade()
const appSessionStore = useAppSessionStore()

const content = ref(appSessionStore.getTaskDraft(app.currentTaskScopeKey.value))
const dueState = ref(appSessionStore.getTaskDueDraft(app.currentTaskScopeKey.value))
const priority = ref<TaskPriority>(
  appSessionStore.getTaskPriorityDraft(app.currentTaskScopeKey.value)
)
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const { adjustHeight, resetHeight } = useAutoHeight(textareaRef)

const hasContent = computed(() => content.value.trim().length > 0)
const hasDueDate = computed(() => hasTaskDue(dueState.value))
const isSubmitting = computed(() => app.isLoading.value || app.taskStore.isCreatingTask)

const handleSubmit = async () => {
  if (!hasContent.value || isSubmitting.value) return

  const scopeKey = app.currentTaskScopeKey.value
  const created = await app.addTask(content.value.trim(), {
    dueState: dueState.value,
    priority: priority.value
  })
  if (!created) return

  appSessionStore.clearTaskDraft(scopeKey)
  appSessionStore.clearTaskDueDraft(scopeKey)
  appSessionStore.clearTaskPriorityDraft(scopeKey)
  if (scopeKey !== app.currentTaskScopeKey.value) return

  content.value = ''
  dueState.value = cloneTaskDueState(EMPTY_TASK_DUE_STATE)
  priority.value = DEFAULT_TASK_PRIORITY
  nextTick(resetHeight)
}

const handleDueApply = (value: TaskDueState) => {
  dueState.value = cloneTaskDueState(value)
}

const handlePriorityApply = (value: TaskPriority) => {
  priority.value = value
}

const handleKeydown = (event: KeyboardEvent) => {
  if (isPlainEnterKey(event)) {
    event.preventDefault()
    void handleSubmit()
    return
  }

  if (isPlainEscapeKey(event)) {
    ;(event.target as HTMLTextAreaElement).blur()
  }
}

watch(
  () => app.currentTaskScopeKey.value,
  (scopeKey) => {
    content.value = appSessionStore.getTaskDraft(scopeKey)
    dueState.value = appSessionStore.getTaskDueDraft(scopeKey)
    priority.value = appSessionStore.getTaskPriorityDraft(scopeKey)
    nextTick(adjustHeight)
  },
  { immediate: true }
)

watch(content, (value) => {
  appSessionStore.setTaskDraft(app.currentTaskScopeKey.value, value)
})

watch(
  dueState,
  (value) => {
    appSessionStore.setTaskDueDraft(app.currentTaskScopeKey.value, value)
  },
  { deep: true }
)

watch(priority, (value) => {
  appSessionStore.setTaskPriorityDraft(app.currentTaskScopeKey.value, value)
})
</script>

<template>
  <div class="todo-input">
    <div class="todo-input__line">
      <span class="todo-input__lead-icon" aria-hidden="true">
        <Plus :size="15" :stroke-width="2" />
      </span>
      <textarea
        ref="textareaRef"
        v-model="content"
        rows="1"
        class="todo-input__field"
        placeholder="写下新的待办..."
        maxlength="100"
        :disabled="isSubmitting"
        @input="adjustHeight"
        @keydown="handleKeydown"
      />
      <div class="todo-input__controls">
        <TaskPriorityPicker
          :priority="priority"
          :disabled="isSubmitting"
          @apply="handlePriorityApply"
        />
        <TaskDueDatePicker
          :due-state="dueState"
          :variant="hasDueDate ? 'input' : 'icon'"
          align="right"
          empty-label="日期"
          :disabled="isSubmitting"
          @apply="handleDueApply"
        />
        <button
          v-if="hasContent"
          v-tooltip="'回车添加'"
          class="todo-input__confirm"
          :disabled="isSubmitting"
          @click="handleSubmit"
        >
          <CornerDownLeft :size="13" :stroke-width="2.2" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

/* 手账式极简新建行 — 去 Prompt 对话框与向上箭头，直接落于便签纸面 */
.todo-input {
  padding: 0 15px 8px 22px;
  background: $bg-primary;

  &__line {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 0 7px;
    border-bottom: 1px solid var(--border-default);
    transition: border-color $transition-fast;

    &:focus-within {
      border-bottom-color: rgba(var(--ink-rgb), 0.34);

      .todo-input__lead-icon {
        color: $text-primary;
      }
    }
  }

  &__lead-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    color: $text-muted;
    transition: color $transition-fast;
  }

  &__field {
    flex: 1;
    min-width: 0;
    display: block;
    background: transparent;
    color: $text-primary;
    font-size: $font-md;
    padding: 3px 2px;
    border: none;
    border-radius: 0;
    outline: none;
    resize: none;
    overflow: hidden;
    font-family: inherit;
    line-height: 20px;

    &::placeholder {
      color: $text-muted;
    }

    &:disabled {
      opacity: 0.5;
    }
  }

  &__controls {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  &__confirm {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    margin-left: 2px;
    flex-shrink: 0;
    border: none;
    border-radius: 6px;
    background: $accent-color;
    color: var(--accent-on-ink);
    cursor: pointer;
    transition:
      background-color $transition-fast,
      opacity $transition-fast;

    &:hover:not(:disabled) {
      background: $accent-hover;
    }

    &:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
  }
}
</style>
