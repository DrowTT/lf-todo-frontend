<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowUp, Plus } from 'lucide-vue-next'
import { DEFAULT_TASK_PRIORITY } from '../../../shared/constants/task'
import type { TaskDueState, TaskPriority } from '../../../shared/types/models'
import { useAppFacade } from '../app/facade/useAppFacade'
import { useAutoHeight } from '../composables/useAutoHeight'
import { isPlainEnterKey, isPlainEscapeKey } from '../utils/ime'
import { useAppSessionStore } from '../store/appSession'
import { INBOX_CAPTURE_LABEL } from '../utils/taskNavigation'
import TaskDueDatePicker from './TaskDueDatePicker.vue'
import TaskPriorityPicker from './TaskPriorityPicker.vue'
import { cloneTaskDueState, EMPTY_TASK_DUE_STATE } from '../utils/taskDue'

const app = useAppFacade()
const appSessionStore = useAppSessionStore()

const content = ref(appSessionStore.getTaskDraft(app.currentTaskScopeKey.value))
const dueState = ref(appSessionStore.getTaskDueDraft(app.currentTaskScopeKey.value))
const priority = ref<TaskPriority>(
  appSessionStore.getTaskPriorityDraft(app.currentTaskScopeKey.value)
)
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const { adjustHeight, resetHeight } = useAutoHeight(textareaRef)

const isSystemTaskView = computed(() => app.isSystemTaskViewActive.value)
const placeholderText = computed(() =>
  isSystemTaskView.value ? `添加待办到${INBOX_CAPTURE_LABEL}...` : '添加新的待办事项...'
)
const hasContent = computed(() => content.value.trim().length > 0)
const isSubmitting = computed(() => app.isLoading.value || app.taskStore.isCreatingTask)

const handleSubmit = async () => {
  if (!hasContent.value || isSubmitting.value) return

  const created = await app.addTask(content.value.trim(), {
    dueState: dueState.value,
    priority: priority.value
  })
  if (!created) return

  const scopeKey = app.currentTaskScopeKey.value
  content.value = ''
  dueState.value = cloneTaskDueState(EMPTY_TASK_DUE_STATE)
  priority.value = DEFAULT_TASK_PRIORITY
  appSessionStore.clearTaskDraft(scopeKey)
  appSessionStore.clearTaskDueDraft(scopeKey)
  appSessionStore.clearTaskPriorityDraft(scopeKey)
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
    <div class="todo-input__wrapper">
      <span class="todo-input__lead-icon" aria-hidden="true">
        <Plus :size="16" :stroke-width="2" />
      </span>
      <textarea
        ref="textareaRef"
        v-model="content"
        rows="1"
        class="todo-input__field"
        :placeholder="placeholderText"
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
          variant="input"
          align="right"
          empty-label="截止日期"
          :disabled="isSubmitting"
          @apply="handleDueApply"
        />
        <button
          v-tooltip="'添加待办（Enter）'"
          class="todo-input__btn"
          :class="{ 'todo-input__btn--active': hasContent && !isSubmitting }"
          :disabled="!hasContent || isSubmitting"
          @click="handleSubmit"
        >
          <ArrowUp :size="15" :stroke-width="2.2" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.todo-input {
  padding: 4px 32px 14px;
  background: $bg-primary;

  &__wrapper {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 6px 4px 12px;
    border: 1px solid rgba(24, 24, 27, 0.13);
    border-radius: 10px;
    background: $bg-elevated;
    box-shadow: 0 1px 2px rgba(24, 24, 27, 0.04);
    transition:
      border-color $transition-normal,
      box-shadow $transition-normal,
      background-color $transition-normal;

    &:hover {
      border-color: rgba(24, 24, 27, 0.22);
      box-shadow: 0 2px 6px rgba(24, 24, 27, 0.05);
    }

    &:focus-within {
      border-color: rgba(24, 24, 27, 0.34);
      box-shadow:
        0 2px 8px rgba(24, 24, 27, 0.06),
        0 0 0 3px rgba(24, 24, 27, 0.05);
      background: $bg-elevated;

      .todo-input__lead-icon {
        color: $text-primary;
      }
    }
  }

  &__lead-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: $text-secondary;
    transition: color $transition-fast;
  }

  &__field {
    flex: 1;
    min-width: 0;
    background: transparent;
    color: $text-primary;
    font-size: $font-md;
    padding: 7px 8px;
    border: none;
    border-radius: 0;
    outline: none;
    resize: none;
    overflow: hidden;
    font-family: inherit;
    line-height: 1.5;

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

  &__btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    margin-left: 4px;
    flex-shrink: 0;
    border: none;
    border-radius: 7px;
    background: $bg-subtle;
    color: $text-muted;
    cursor: not-allowed;
    transition:
      background-color $transition-fast,
      color $transition-fast,
      opacity $transition-fast;

    &--active {
      background: $accent-color;
      color: #ffffff;
      cursor: pointer;

      &:hover {
        background: $accent-hover;
      }

      &:active svg {
        transform: scale(0.86);
      }
    }

    svg {
      transition: transform $transition-fast;
    }

    &:disabled:not(.todo-input__btn--active) {
      opacity: 0.7;
    }
  }
}
</style>
