<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import draggable from 'vuedraggable'
import type { Task, TaskDueState } from '../../../shared/types/models'
import { useAppFacade } from '../app/facade/useAppFacade'
import { useAppRuntime } from '../app/runtime'
import { useHoverTarget } from '../composables/useHoverTarget'
import { useInlineEdit } from '../composables/useInlineEdit'
import { useAutoHeight } from '../composables/useAutoHeight'
import { useGlobalSearchStore } from '../store/globalSearch'
import { useSubTaskStore } from '../store/subtask'
import { isArchivable, useTaskStore } from '../store/task'
import { buildSearchHighlightParts } from '../utils/searchHighlight'
import { isPlainEnterKey, isPlainEscapeKey } from '../utils/ime'
import { hasTaskDue } from '../utils/taskDue'
import SubTaskInput from './SubTaskInput.vue'
import SubTaskItem from './SubTaskItem.vue'
import TaskDueDatePicker from './TaskDueDatePicker.vue'
import {
  Archive,
  Check,
  ChevronRight,
  FileText,
  Flag,
  GripVertical,
  Trash2
} from 'lucide-vue-next'
import {
  getNextTaskPriority,
  getTaskPriorityCode,
  getTaskPriorityTitle
} from '../utils/taskPriority'

const app = useAppFacade()
const runtime = useAppRuntime()
const { confirm } = runtime.confirm
const { setHoverTask, clearHover } = useHoverTarget()
const globalSearchStore = useGlobalSearchStore()
const taskStore = useTaskStore()
const subTaskStore = useSubTaskStore()

const props = defineProps<{
  task: Task
  highlightQuery?: string
}>()
const emit = defineEmits<{
  taskContextmenu: [event: MouseEvent, task: Task]
}>()

const isExpanded = computed(() => subTaskStore.expandedTaskIds.has(props.task.id))
const subTasks = computed(() => subTaskStore.subTasksMap[props.task.id] ?? [])
const draggableSubTasks = computed({
  get: () => subTasks.value,
  set: (value) => {
    subTaskStore.subTasksMap[props.task.id] = value
  }
})
const isDeleting = computed(() => taskStore.isTaskDeleting(props.task.id))
const isSaving = computed(() => taskStore.isTaskSaving(props.task.id))
const isBusy = computed(() => taskStore.isTaskBusy(props.task.id))
const isSubTaskReordering = computed(() => subTaskStore.isSubTaskReordering(props.task.id))
const isHovered = ref(false)
const isDuePickerOpen = ref(false)
const hasBusySubTasks = computed(() =>
  subTasks.value.some((subTask) => subTaskStore.isSubTaskBusy(subTask.id))
)
const isSubTaskDragDisabled = computed(
  () => isBusy.value || isSubTaskReordering.value || hasBusySubTasks.value
)
const dragStartSubTaskOrder = ref<number[]>([])
const canArchiveTask = computed(() => isArchivable(props.task))
const taskDueState = computed<TaskDueState>(() => ({
  due_at: props.task.due_at,
  due_precision: props.task.due_precision
}))
const hasDueDate = computed(() => hasTaskDue(taskDueState.value))

const subTaskProgress = computed(() => {
  if (isExpanded.value && subTasks.value.length > 0) {
    const done = subTasks.value.filter((subTask) => subTask.is_completed).length
    return {
      done,
      total: subTasks.value.length
    }
  }

  if (!props.task.subtask_total) {
    return null
  }

  return {
    done: props.task.subtask_done,
    total: props.task.subtask_total
  }
})

// 子任务进度移至行内最右侧，第二行仅在有截止日期或保存/删除态时才出现
const hasMetaRow = computed(() => hasDueDate.value || isSaving.value || isDeleting.value)

const handleToggle = () => {
  void app.toggleTask(props.task.id)
}

const handleToggleExpand = () => {
  void app.toggleExpand(props.task.id)
}

const handleDelete = async () => {
  const ok = await confirm('确认删除该任务吗？')
  if (ok) {
    await app.deleteTask(props.task.id)
  }
}

const handleArchive = async () => {
  await app.archiveTask(props.task.id)
}

const editInputRef = ref<HTMLTextAreaElement | null>(null)
const { isEditing, editContent, adjustHeight, handleDblClick, saveEdit, cancelEdit, onBlur } =
  useInlineEdit(
    editInputRef,
    () => props.task.content,
    (content) => {
      void taskStore.updateTaskContent(props.task.id, content)
    }
  )

const descriptionInputRef = ref<HTMLTextAreaElement | null>(null)
const isDescriptionEditing = ref(false)
const descriptionDraft = ref('')
const { adjustHeight: adjustDescriptionHeight } = useAutoHeight(descriptionInputRef)
const isInlineEditing = computed(() => isEditing.value || isDescriptionEditing.value)
const shouldShowDescription = computed(
  () => isDescriptionEditing.value || Boolean(props.task.description)
)

const startDescriptionEdit = () => {
  if (isBusy.value) {
    return
  }

  isDescriptionEditing.value = true
  descriptionDraft.value = props.task.description ?? ''
  void nextTick(() => {
    adjustDescriptionHeight()
    descriptionInputRef.value?.focus()
  })
}

const cancelDescriptionEdit = () => {
  isDescriptionEditing.value = false
  descriptionDraft.value = props.task.description ?? ''
}

const saveDescriptionEdit = () => {
  if (!isDescriptionEditing.value) {
    return
  }

  const nextDescription = descriptionDraft.value.trim() || null
  if (nextDescription !== props.task.description) {
    void taskStore.updateTaskDescription(props.task.id, nextDescription)
  }
  isDescriptionEditing.value = false
}

const handleTitleEditKeydown = (event: KeyboardEvent) => {
  if (isPlainEnterKey(event)) {
    event.preventDefault()
    saveEdit()
    return
  }

  if (isPlainEscapeKey(event)) {
    event.preventDefault()
    cancelEdit()
  }
}

const handleDescriptionKeydown = (event: KeyboardEvent) => {
  if (isPlainEnterKey(event)) {
    event.preventDefault()
    saveDescriptionEdit()
    return
  }

  if (isPlainEscapeKey(event)) {
    event.preventDefault()
    cancelDescriptionEdit()
  }
}

const handleDescriptionInput = () => {
  adjustDescriptionHeight()
}

const onCardMouseEnter = () => {
  isHovered.value = true
  setHoverTask(props.task.id)
}

const onCardMouseLeave = () => {
  isHovered.value = false
  clearHover()
}

const handleContextMenu = (event: MouseEvent) => {
  if (isInlineEditing.value) {
    return
  }

  emit('taskContextmenu', event, props.task)
}

const cardClasses = computed(() => ({
  'card--open': isExpanded.value,
  'card--done': props.task.is_completed,
  'card--busy': isBusy.value,
  'card--due-open': isDuePickerOpen.value,
  'card--search-highlight': globalSearchStore.activeHighlightTaskId === props.task.id,
  'card--priority-high': props.task.priority === 'high',
  'card--priority-medium': props.task.priority === 'medium',
  'card--priority-low': props.task.priority === 'low'
}))

const nextPriority = computed(() => getNextTaskPriority(props.task.priority))
const contentHighlightParts = computed(() =>
  buildSearchHighlightParts(props.task.content, props.highlightQuery ?? '')
)
const prioritySwitchTitle = computed(() => {
  const currentCode = getTaskPriorityCode(props.task.priority)
  const currentTitle = getTaskPriorityTitle(props.task.priority)
  const nextCode = getTaskPriorityCode(nextPriority.value)
  const nextTitle = getTaskPriorityTitle(nextPriority.value)

  return `${currentCode} ${currentTitle} · 点击切为 ${nextCode} ${nextTitle}`
})

const handleDueApply = (value: TaskDueState) => {
  isDuePickerOpen.value = false
  void taskStore.updateTaskDue(props.task.id, value)
}

const handleDueOpenChange = (value: boolean) => {
  isDuePickerOpen.value = value
}

watch(hasDueDate, () => {
  isDuePickerOpen.value = false
})

const handlePriorityCycle = () => {
  if (isBusy.value) {
    return
  }

  void taskStore.updateTaskPriority(props.task.id, nextPriority.value)
}

function handleSubTaskDragSetData(dataTransfer: DataTransfer) {
  dataTransfer.effectAllowed = 'move'
  dataTransfer.setData('application/x-lf-todo-subtask', '1')
}

const onSubTaskDragStart = () => {
  dragStartSubTaskOrder.value = subTasks.value.map((subTask) => subTask.id)
}

const onSubTaskDragEnd = async () => {
  const previousOrderedIds = dragStartSubTaskOrder.value
  dragStartSubTaskOrder.value = []

  const orderedIds = subTasks.value.map((subTask) => subTask.id)

  if (
    previousOrderedIds.length === orderedIds.length &&
    previousOrderedIds.every((taskId, index) => taskId === orderedIds[index])
  ) {
    return
  }

  await subTaskStore.reorderSubTasks(props.task.id, previousOrderedIds)
}
</script>

<template>
  <div
    class="card"
    :class="cardClasses"
    :data-task-id="task.id"
    tabindex="-1"
    @mouseenter="onCardMouseEnter"
    @mouseleave="onCardMouseLeave"
    @contextmenu="handleContextMenu"
  >
    <div class="card__row">
      <div class="card__drag-handle">
        <GripVertical :size="12" />
      </div>

      <!-- 复选框边框直接表达优先级（Todoist 极简范式，彻底消灭左侧长竖杠） -->
      <button
        class="card__check"
        :class="[
          `card__check--${task.priority}`,
          { 'card__check--on': task.is_completed }
        ]"
        :disabled="isBusy"
        @click="handleToggle"
      >
        <Check v-if="task.is_completed" class="card__check-svg" :size="11" :stroke-width="2.6" />
      </button>

      <div class="card__content">
        <div class="card__headline">
          <textarea
            v-if="isEditing"
            ref="editInputRef"
            v-model="editContent"
            class="card__edit-area"
            maxlength="100"
            rows="1"
            @keydown="handleTitleEditKeydown"
            @blur="onBlur"
            @input="adjustHeight"
          />
          <div v-else class="card__text" @dblclick="handleDblClick">
            <template v-for="(part, index) in contentHighlightParts" :key="`${task.id}-${index}`">
              <mark v-if="part.matched" class="card__text-mark">{{ part.text }}</mark>
              <span v-else>{{ part.text }}</span>
            </template>
          </div>

          <!-- 进度小标移至行内右侧，保持单行紧凑呼吸感 -->
          <span
            v-if="subTaskProgress && !isEditing"
            class="card__inline-progress"
            :class="{ 'card__inline-progress--done': subTaskProgress.done === subTaskProgress.total }"
          >
            {{ subTaskProgress.done }}/{{ subTaskProgress.total }}
          </span>
        </div>

        <div v-if="shouldShowDescription" class="card__description">
          <textarea
            v-if="isDescriptionEditing"
            ref="descriptionInputRef"
            v-model="descriptionDraft"
            class="card__description-input"
            maxlength="500"
            rows="1"
            placeholder="写一点备注说明..."
            @keydown="handleDescriptionKeydown"
            @blur="saveDescriptionEdit"
            @input="handleDescriptionInput"
          />
          <div
            v-else-if="task.description"
            class="card__description-text"
            title="双击编辑描述"
            @dblclick="startDescriptionEdit"
          >
            {{ task.description }}
          </div>
        </div>

        <div v-if="hasMetaRow" class="card__meta">
          <TaskDueDatePicker
            v-if="hasDueDate"
            :due-state="taskDueState"
            :completed="task.is_completed"
            variant="meta"
            :disabled="isBusy"
            @apply="handleDueApply"
            @open-change="handleDueOpenChange"
          />
          <span v-if="isSaving" class="card__status">保存中</span>
          <span v-else-if="isDeleting" class="card__status card__status--danger">删除中</span>
        </div>
      </div>

      <!-- 右侧渐变羽化悬浮操作条：hover 原位浮现，零折行抖动 -->
      <div class="card__actions" :class="{ 'card__actions--hidden': isInlineEditing }">
        <button
          v-tooltip="prioritySwitchTitle"
          class="card__action card__priority-btn"
          :class="`card__priority-btn--${task.priority}`"
          :disabled="isBusy"
          @click.stop="handlePriorityCycle"
        >
          <Flag :size="13" :stroke-width="1.9" />
        </button>

        <span
          v-if="!hasDueDate"
          class="card__action-slot"
          :class="{ 'card__action-slot--visible': isDuePickerOpen }"
        >
          <TaskDueDatePicker
            :due-state="taskDueState"
            :completed="task.is_completed"
            variant="icon"
            align="right"
            :disabled="isBusy"
            @apply="handleDueApply"
            @open-change="handleDueOpenChange"
          />
        </span>

        <button
          v-if="!task.description && !isDescriptionEditing"
          v-tooltip="'添加描述'"
          class="card__action"
          :disabled="isBusy"
          @click="startDescriptionEdit"
        >
          <FileText :size="13" :stroke-width="1.9" />
        </button>

        <button
          v-if="canArchiveTask"
          v-tooltip="'归档任务'"
          class="card__action card__archive"
          :disabled="isBusy"
          @click.stop="handleArchive"
        >
          <Archive :size="13" :stroke-width="1.9" />
        </button>

        <button
          v-tooltip="'删除'"
          class="card__action card__del"
          :disabled="isBusy"
          @click="handleDelete"
        >
          <Trash2 :size="13" :stroke-width="1.9" />
        </button>

        <button
          v-tooltip="isExpanded ? '收起子任务' : '展开子任务'"
          class="card__action card__toggle"
          :class="{ 'card__toggle--on': isExpanded }"
          :disabled="isBusy"
          @click="handleToggleExpand"
        >
          <ChevronRight class="card__toggle-svg" :size="14" :stroke-width="1.9" />
        </button>
      </div>
    </div>

    <Transition name="sub-slide">
      <div v-if="isExpanded" class="card__subs-shell">
        <div class="card__subs-inner">
          <div class="card__subs">
            <draggable
              v-model="draggableSubTasks"
              item-key="id"
              handle=".sub__drag-handle"
              ghost-class="sub--ghost"
              drag-class="sub--dragging"
              fallback-class="sub--dragging"
              :force-fallback="true"
              :fallback-on-body="true"
              :animation="180"
              :disabled="isSubTaskDragDisabled"
              :set-data="handleSubTaskDragSetData"
              class="card__sub-list"
              @start="onSubTaskDragStart"
              @end="onSubTaskDragEnd"
            >
              <template #item="{ element }">
                <SubTaskItem :task="element" :parent-id="task.id" :reordering="isSubTaskReordering" />
              </template>
            </draggable>
            <SubTaskInput :parent-id="task.id" :has-existing-sub-tasks="subTasks.length > 0" />
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.card {
  --card-action-fade-bg: var(--surface-panel);

  position: relative;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 9px;
  transition:
    background-color 0.16s ease,
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    opacity 0.2s ease;
  cursor: default;

  &::after {
    content: '';
    position: absolute;
    left: 34px;
    right: 8px;
    bottom: -1px;
    height: 1px;
    background: rgba(var(--ink-rgb), 0.05);
    pointer-events: none;
    transition: opacity 0.15s ease;
  }

  &:last-child::after {
    opacity: 0;
  }

  /* 当下一条待办处于展开、悬停、拖拽或高亮态时，隐藏当前行底部分隔线，避免与下一张卡片的上边框叠线 */
  &:has(+ .card:hover),
  &:has(+ .card--open),
  &:has(+ .card--dragging),
  &:has(+ .card--ghost),
  &:has(+ .card--search-highlight) {
    &::after {
      opacity: 0;
    }
  }

  &:hover {
    --card-action-fade-bg: var(--surface-row-hover);
    background: var(--surface-row-hover);

    &::after {
      opacity: 0;
    }
  }

  &--open {
    --card-action-fade-bg: var(--surface-elevated);
    background: $bg-elevated;
    border-color: var(--border-default);
    box-shadow:
      0 2px 10px rgba(var(--shadow-rgb), 0.045),
      0 1px 2px rgba(var(--shadow-rgb), 0.03);

    &::after {
      opacity: 0;
    }

    .card__headline {
      padding-right: 26px;
    }

    &:hover {
      --card-action-fade-bg: var(--surface-elevated);
      background: $bg-elevated;
      border-color: rgba(var(--ink-rgb), 0.13);
    }
  }

  &--done {
    opacity: 0.55;

    &:hover {
      opacity: 0.85;
    }
  }

  &--busy {
    opacity: 0.8;
  }

  &--search-highlight {
    --card-action-fade-bg: var(--surface-elevated);
    background: $bg-elevated;
    border-color: rgba(var(--accent-signal-rgb), 0.34);
    box-shadow:
      0 0 0 1px rgba(var(--accent-signal-rgb), 0.14),
      0 10px 24px rgba(var(--accent-signal-rgb), 0.09);
    animation: card-search-highlight 1.6s ease;

    &::after {
      opacity: 0;
    }
  }
}

.card__row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 8px 9px 8px;
  position: relative;
}

.card__drag-handle {
  position: absolute;
  left: -13px;
  top: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 18px;
  color: $text-muted;
  opacity: 0;
  cursor: grab;
  z-index: 3;
  transition:
    color $transition-fast,
    opacity $transition-fast;

  &:hover {
    color: $text-primary;
  }

  &:active {
    cursor: grabbing;
  }
}

.card:hover .card__drag-handle {
  opacity: 0.72;
}

.card--dragging {
  opacity: 0.96;
  background: $bg-elevated;
  border-color: rgba(var(--ink-rgb), 0.22);
  box-shadow:
    0 12px 28px rgba(var(--shadow-rgb), 0.12),
    0 0 0 1px rgba(var(--ink-rgb), 0.1);
  z-index: 10;
  transition: none;

  &::after {
    opacity: 0;
  }

  .card__drag-handle {
    opacity: 1 !important;
    color: $text-primary;
    cursor: grabbing;
  }
}

.card--ghost {
  opacity: 0.35;
  border: 1.5px dashed rgba(var(--ink-rgb), 0.22);
  box-shadow: none;
  background: rgba(var(--ink-rgb), 0.02);

  &::after {
    opacity: 0;
  }
}

/* 复选框以细腻色阶自然表达优先级，告别满屏竖条 */
.card__check {
  flex-shrink: 0;
  width: 17px;
  height: 17px;
  margin-top: 2px;
  border: 1.5px solid rgba(var(--ink-rgb), 0.24);
  border-radius: 50%;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  background: $bg-elevated;
  transition:
    background-color 0.16s ease,
    border-color 0.16s ease,
    box-shadow 0.16s ease,
    transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1),
    opacity 0.16s ease;
  padding: 0;

  &--high {
    border-color: rgba(var(--priority-high-rgb), 0.88);
    background: rgba(var(--priority-high-rgb), 0.07);

    &:hover:not(:disabled):not(.card__check--on) {
      border-color: $priority-high;
      background: rgba(var(--priority-high-rgb), 0.14);
    }
  }

  &--medium {
    border-color: rgba(var(--priority-medium-rgb), 0.8);
    background: rgba(var(--priority-medium-rgb), 0.055);

    &:hover:not(:disabled):not(.card__check--on) {
      border-color: $priority-medium;
      background: rgba(var(--priority-medium-rgb), 0.13);
    }
  }

  &--low {
    border-color: rgba(var(--priority-low-rgb), 0.55);
    background: transparent;

    &:hover:not(:disabled):not(.card__check--on) {
      border-color: $priority-low;
      background: rgba(var(--priority-low-rgb), 0.1);
    }
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  &--on {
    background: $accent-color;
    border-color: $accent-color;
    animation: check-bounce 0.26s cubic-bezier(0.34, 1.56, 0.64, 1);

    &:hover:not(:disabled) {
      background: $accent-hover;
      border-color: $accent-hover;
    }
  }
}

@keyframes check-bounce {
  0% {
    transform: scale(1);
  }
  40% {
    transform: scale(1.16);
  }
  100% {
    transform: scale(1);
  }
}

@keyframes card-search-highlight {
  0% {
    box-shadow:
      0 0 0 0 rgba(var(--accent-signal-rgb), 0.22),
      0 0 0 1px rgba(var(--accent-signal-rgb), 0.2);
  }

  35% {
    box-shadow:
      0 0 0 6px rgba(var(--accent-signal-rgb), 0),
      0 10px 24px rgba(var(--accent-signal-rgb), 0.12),
      0 0 0 1px rgba(var(--accent-signal-rgb), 0.22);
  }

  100% {
    box-shadow:
      0 0 0 1px rgba(var(--accent-signal-rgb), 0.14),
      0 10px 24px rgba(var(--accent-signal-rgb), 0.09);
  }
}

.card__check-svg {
  color: var(--accent-on-ink);
}

.card__content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.card__headline {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.card__text {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 450;
  color: $text-primary;
  line-height: 20px;
  word-break: break-word;
  user-select: text;
  cursor: text;
  white-space: pre-line;

  .card--done & {
    color: $text-muted;
    text-decoration: line-through;
    text-decoration-color: rgba(var(--text-muted-rgb), 0.45);
    font-weight: 400;
  }
}

.card__inline-progress {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 500;
  line-height: 20px;
  color: $text-muted;
  font-variant-numeric: tabular-nums;
  transition: opacity 0.12s ease 0.15s;

  &--done {
    color: $success-color;
  }
}

.card__text-mark {
  padding: 0 2px;
  border-radius: 4px;
  background: rgba(var(--status-warning-rgb), 0.18);
  color: inherit;

  .card--done & {
    background: rgba(var(--status-warning-rgb), 0.12);
  }
}

.card__edit-area {
  width: 100%;
  min-width: 0;
  background: transparent;
  color: $text-primary;
  font-size: 13.5px;
  font-weight: 450;
  line-height: 1.5;
  padding: 0;
  margin: 0;
  display: block;
  border: none;
  border-radius: 0;
  box-shadow: 0 1.5px 0 0 rgba(var(--ink-rgb), 0.35);
  outline: none;
  box-sizing: border-box;
  resize: none;
  overflow: hidden;
  font-family: inherit;
}

.card__description {
  margin-top: 2px;
}

.card__description-text {
  color: var(--text-description);
  font-size: 11.5px;
  line-height: 1.45;
  white-space: pre-line;
  word-break: break-word;
  cursor: text;

  .card:not(.card--open) & {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
}

.card__description-input {
  display: block;
  width: 100%;
  min-height: 20px;
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 0;
  outline: none;
  appearance: none;
  resize: none;
  overflow: hidden;
  background: transparent;
  color: $text-secondary;
  font-size: $font-sm;
  font-family: inherit;
  line-height: 1.5;
  box-shadow: 0 1.5px 0 0 rgba(var(--ink-rgb), 0.24);

  &::placeholder {
    color: $text-muted;
  }
}

.card__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}

.card__status {
  display: inline-flex;
  align-items: center;
  font-size: $font-xs;
  color: $text-muted;

  &--danger {
    color: $danger-color;
  }
}

/* 右侧渐变羽化悬浮条 — 默认背景透明，避免非 hover 时遮挡行尾 0/5 进度数字 */
.card__actions {
  position: absolute;
  top: 7.5px;
  right: 4px;
  display: inline-flex;
  align-items: center;
  gap: 1px;
  padding-left: 20px;
  background: transparent;
  border-radius: 0 7px 7px 0;
  pointer-events: none;

  &--hidden {
    visibility: hidden;
    pointer-events: none;
  }
}

.card:hover .card__actions,
.card:has(:focus-visible) .card__actions,
.card--due-open .card__actions {
  z-index: 2;
  background: linear-gradient(
    90deg,
    transparent 0%,
    var(--card-action-fade-bg) 26%,
    var(--card-action-fade-bg) 100%
  );
}

.card:hover .card__inline-progress,
.card:has(:focus-visible) .card__inline-progress,
.card--due-open .card__inline-progress {
  opacity: 0;
  transition: none;
}

.card__action-slot {
  display: inline-flex;
  opacity: 0;
  pointer-events: none;
  transition: opacity $transition-fast;

  &--visible {
    opacity: 1 !important;
    pointer-events: auto;
  }
}

.card__action {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  background: transparent;
  border: none;
  color: $text-secondary;
  opacity: 0;
  pointer-events: none;
  cursor: pointer;
  transition:
    color $transition-fast,
    background-color $transition-fast,
    opacity $transition-fast;
  border-radius: 6px;
  line-height: 0;

  &:hover:not(:disabled) {
    color: $text-primary;
    background: var(--accent-soft);
  }

  &:disabled {
    cursor: not-allowed;
  }
}

.card__priority-btn {
  &--high {
    color: $priority-high;

    &:hover:not(:disabled) {
      color: $priority-high;
      background: rgba(var(--priority-high-rgb), 0.09);
    }
  }

  &--medium {
    color: $priority-medium;

    &:hover:not(:disabled) {
      color: $priority-medium;
      background: rgba(var(--priority-medium-rgb), 0.09);
    }
  }
}

.card:hover .card__action,
.card:hover .card__action-slot,
.card:has(:focus-visible) .card__action,
.card:has(:focus-visible) .card__action-slot,
.card--due-open .card__action,
.card--due-open .card__action-slot {
  opacity: 1;
  pointer-events: auto;

  &:disabled {
    opacity: 0.35;
  }
}

.card__toggle {
  &--on {
    opacity: 1 !important;
    pointer-events: auto;
    color: $text-primary;
  }
}

.card__toggle-svg {
  display: block;
  transition: transform 0.2s ease;

  .card__toggle--on & {
    transform: rotate(90deg);
  }
}

.card__del {
  &:hover:not(:disabled) {
    color: $danger-color;
    background: rgba(var(--status-danger-rgb), 0.08);
  }
}

/* 展开子任务区 — grid-template-rows 驱动真实高度插值 */
.card__subs-shell {
  display: grid;
  grid-template-rows: 1fr;
}

.card__subs-inner {
  min-height: 0;
  overflow: hidden;
}

.card__subs {
  margin: 0 10px 9px 32px;
  padding-top: 7px;
  border-top: 1px solid $border-subtle;
}

.card__sub-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.sub-slide-enter-active {
  transition:
    grid-template-rows 0.22s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.18s ease;
}

.sub-slide-leave-active {
  transition:
    grid-template-rows 0.18s cubic-bezier(0.4, 0, 1, 1),
    opacity 0.14s ease;
}

.sub-slide-enter-from,
.sub-slide-leave-to {
  grid-template-rows: 0fr;
  opacity: 0;
}
</style>
