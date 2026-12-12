<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import draggable from 'vuedraggable'
import type { Task, TaskDueState } from '../../../shared/types/models'
import { useAppFacade } from '../app/facade/useAppFacade'
import { useAppRuntime } from '../app/runtime'
import { useHoverTarget } from '../composables/useHoverTarget'
import { useInlineEdit } from '../composables/useInlineEdit'
import { useAutoHeight } from '../composables/useAutoHeight'
import { useAppSessionStore } from '../store/appSession'
import { useGlobalSearchStore } from '../store/globalSearch'
import { usePomodoroStore } from '../store/pomodoro'
import { useSubTaskStore } from '../store/subtask'
import { useTaskStore } from '../store/task'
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
  GripVertical,
  Play,
  Timer,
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
const appSessionStore = useAppSessionStore()
const globalSearchStore = useGlobalSearchStore()
const pomodoroStore = usePomodoroStore()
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
const pomodoroCount = computed(() => pomodoroStore.getTaskPomodoroCount(props.task.id))
const isPomodoroRunningForTask = computed(
  () => pomodoroStore.activeSession?.taskId === props.task.id
)
const isPomodoroBusy = computed(() => pomodoroStore.isBusy)
const dragStartSubTaskOrder = ref<number[]>([])
const canArchiveTask = computed(() => props.task.parent_id === null && props.task.is_completed)
const isAllTasksView = computed(() => app.isAllTasksView.value)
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

const hasMetaRow = computed(
  () =>
    Boolean(subTaskProgress.value) ||
    hasDueDate.value ||
    pomodoroCount.value > 0 ||
    isSaving.value ||
    isDeleting.value
)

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

const handleStartPomodoro = async () => {
  if (typeof pomodoroStore.startForTask !== 'function') {
    runtime.toast.show('番茄钟模块已更新，请刷新页面后重试。', 'info')
    return
  }

  const started = await pomodoroStore.startForTask(props.task)
  if (started) {
    appSessionStore.setCurrentMainView('pomodoro')
  }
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
  'card--drag-disabled': isAllTasksView.value,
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

  return `${currentCode} ${currentTitle}，点击切换为 ${nextCode} ${nextTitle}`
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
    <button
      v-tooltip="prioritySwitchTitle"
      class="card__priority-switch"
      :disabled="isBusy"
      :aria-label="prioritySwitchTitle"
      @click.stop="handlePriorityCycle"
      @dblclick.stop
    />

    <div class="card__row">
      <div v-if="!isAllTasksView" v-tooltip="'拖拽排序'" class="card__drag-handle">
        <GripVertical :size="13" />
      </div>

      <button
        class="card__check"
        :class="{ 'card__check--on': task.is_completed }"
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
          <span v-if="subTaskProgress" class="card__progress">
            {{ subTaskProgress.done }}/{{ subTaskProgress.total }}
          </span>
          <TaskDueDatePicker
            v-if="hasDueDate"
            :due-state="taskDueState"
            :completed="task.is_completed"
            variant="meta"
            :disabled="isBusy"
            @apply="handleDueApply"
            @open-change="handleDueOpenChange"
          />
          <span
            v-if="pomodoroCount > 0"
            class="card__pomodoro-badge"
            :title="`已完成 ${pomodoroCount} 个番茄`"
          >
            <Timer class="card__pomodoro-badge-icon" :size="10" />
            <span class="card__pomodoro-badge-count">{{ pomodoroCount }}</span>
          </span>
          <span v-if="isSaving" class="card__status">保存中</span>
          <span v-else-if="isDeleting" class="card__status card__status--danger">删除中</span>
        </div>
      </div>

      <div class="card__actions" :class="{ 'card__actions--hidden': isInlineEditing }">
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
          <FileText :size="14" :stroke-width="1.8" />
        </button>

        <button
          v-tooltip="isPomodoroRunningForTask ? '番茄钟进行中' : '开始专注'"
          class="card__action card__pomodoro-btn"
          :class="{ 'card__pomodoro-btn--active': isPomodoroRunningForTask }"
          :disabled="isBusy || isPomodoroBusy"
          @click="handleStartPomodoro"
        >
          <Play :size="14" :stroke-width="1.8" />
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

        <button
          v-if="canArchiveTask"
          v-tooltip="'归档任务'"
          class="card__action card__archive"
          :disabled="isBusy"
          @click.stop="handleArchive"
        >
          <Archive :size="14" :stroke-width="1.8" />
        </button>

        <button
          v-tooltip="'删除'"
          class="card__action card__del"
          :disabled="isBusy"
          @click="handleDelete"
        >
          <Trash2 :size="14" :stroke-width="1.8" />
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
              :animation="180"
              :disabled="isSubTaskDragDisabled"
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
  --card-priority-accent: rgba(196, 125, 43, 0.58);

  position: relative;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 10px;
  transition:
    background-color 0.16s ease,
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    opacity 0.2s ease;
  cursor: default;

  /* 内部圆头优先级细竖条 — 避免 border-left 沿大圆角弯折出现尖角 */
  &::before {
    content: '';
    position: absolute;
    left: 4px;
    top: 11px;
    bottom: 11px;
    width: 2.5px;
    border-radius: 999px;
    background: var(--card-priority-accent);
    pointer-events: none;
    transition: opacity 0.16s ease;
  }

  /* 极细行间分隔线 */
  &::after {
    content: '';
    position: absolute;
    left: 16px;
    right: 14px;
    bottom: -1px;
    height: 1px;
    background: rgba(24, 24, 27, 0.055);
    pointer-events: none;
    transition: opacity 0.15s ease;
  }

  &:last-child::after {
    opacity: 0;
  }

  &:hover {
    background: #f7f7f9;

    &::after {
      opacity: 0;
    }
  }

  &--open {
    background: $bg-elevated;
    border-color: rgba(24, 24, 27, 0.09);
    box-shadow:
      0 2px 10px rgba(24, 24, 27, 0.045),
      0 1px 2px rgba(24, 24, 27, 0.03);

    &::after {
      opacity: 0;
    }

    &:hover {
      background: $bg-elevated;
      border-color: rgba(24, 24, 27, 0.13);
    }
  }

  &--done {
    opacity: 0.56;

    &:hover {
      opacity: 0.86;
    }
  }

  &--busy {
    opacity: 0.8;
  }

  &--search-highlight {
    background: $bg-elevated;
    border-color: rgba($signal-color, 0.34);
    box-shadow:
      0 0 0 1px rgba($signal-color, 0.14),
      0 10px 24px rgba($signal-color, 0.09);
    animation: card-search-highlight 1.6s ease;

    &::after {
      opacity: 0;
    }
  }

  &--priority-high {
    --card-priority-accent: rgba(200, 75, 75, 0.82);
  }

  &--priority-medium {
    --card-priority-accent: rgba(196, 125, 43, 0.55);
  }

  &--priority-low {
    --card-priority-accent: rgba(139, 149, 165, 0.28);
  }
}

.card__priority-switch {
  position: absolute;
  inset: 0 auto 0 0;
  width: 12px;
  padding: 0;
  border: none;
  border-radius: 10px 0 0 10px;
  background: transparent;
  cursor: pointer;
  z-index: 2;

  &:disabled {
    cursor: not-allowed;
  }
}

.card__row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 10px 10px 16px;
  position: relative;
}

/* 外挂在任务行左外侧留白区，与优先级竖线彻底分离且互不遮挡 */
.card__drag-handle {
  position: absolute;
  left: -20px;
  top: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding-right: 2px;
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
  border-color: rgba(24, 24, 27, 0.22);
  box-shadow:
    0 12px 28px rgba(24, 24, 27, 0.12),
    0 0 0 1px rgba(24, 24, 27, 0.1);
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
  border: 1.5px dashed rgba(24, 24, 27, 0.22);
  box-shadow: none;
  background: rgba(24, 24, 27, 0.02);

  &::after {
    opacity: 0;
  }
}

.card__check {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  margin-top: 2px;
  border: 1.5px solid rgba(24, 24, 27, 0.24);
  border-radius: 5.5px;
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

  &:hover:not(:disabled):not(.card__check--on) {
    border-color: $accent-color;
    background: $accent-soft;
    box-shadow: 0 0 0 3px rgba($accent-color, 0.06);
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
      0 0 0 0 rgba($signal-color, 0.22),
      0 0 0 1px rgba($signal-color, 0.2);
  }

  35% {
    box-shadow:
      0 0 0 6px rgba($signal-color, 0),
      0 10px 24px rgba($signal-color, 0.12),
      0 0 0 1px rgba($signal-color, 0.22);
  }

  100% {
    box-shadow:
      0 0 0 1px rgba($signal-color, 0.14),
      0 10px 24px rgba($signal-color, 0.09);
  }
}

.card__check-svg {
  color: #ffffff;
}

.card__content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.card__headline {
  min-width: 0;
}

.card__text {
  font-size: $font-lg;
  font-weight: 450;
  color: $text-primary;
  line-height: 1.55;
  word-break: break-word;
  user-select: text;
  cursor: text;
  white-space: pre-line;

  .card--done & {
    color: $text-muted;
    text-decoration: line-through;
    text-decoration-color: rgba($text-muted, 0.45);
    font-weight: 400;
  }
}

.card__text-mark {
  padding: 0 2px;
  border-radius: 4px;
  background: rgba($warning-color, 0.18);
  color: inherit;

  .card--done & {
    background: rgba($warning-color, 0.12);
  }
}

.card__edit-area {
  width: 100%;
  min-width: 0;
  background: transparent;
  color: $text-primary;
  font-size: $font-lg;
  font-weight: 450;
  line-height: 1.55;
  padding: 0;
  margin: 0;
  display: block;
  border: none;
  border-radius: 0;
  box-shadow: 0 1.5px 0 0 rgba($accent-color, 0.35);
  outline: none;
  box-sizing: border-box;
  resize: none;
  overflow: hidden;
  font-family: inherit;
}

.card__description {
  margin-top: 1px;
}

.card__description-text {
  color: $text-secondary;
  font-size: $font-sm;
  line-height: 1.55;
  white-space: pre-line;
  word-break: break-word;
  cursor: text;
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
  line-height: 1.55;
  box-shadow: 0 1.5px 0 0 rgba($accent-color, 0.24);

  &::placeholder {
    color: $text-muted;
  }
}

.card__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}

.card__progress {
  display: inline-flex;
  align-items: center;
  height: 20px;
  box-sizing: border-box;
  font-size: $font-xs;
  font-weight: 500;
  color: $text-secondary;
  background: $bg-subtle;
  border-radius: 6px;
  padding: 0 7px;
  line-height: 1;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.card__pomodoro-badge {
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  gap: 4px;
  height: 20px;
  font-size: $font-xs;
  font-weight: 500;
  color: $pomodoro-color;
  background: rgba($pomodoro-color, 0.08);
  border-radius: 6px;
  padding: 0 7px;
  line-height: 1;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.card__pomodoro-badge-icon {
  color: $pomodoro-color;
  flex-shrink: 0;
}

.card__pomodoro-badge-count {
  display: inline-flex;
  align-items: center;
  line-height: 1;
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

.card__actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  margin-top: -1px;

  &--hidden {
    visibility: hidden;
    pointer-events: none;
  }
}

.card__action-slot {
  display: inline-flex;
  opacity: 0;
  transition: opacity $transition-fast;

  &--visible {
    opacity: 1 !important;
  }
}

.card__action {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  background: transparent;
  border: none;
  color: $text-secondary;
  opacity: 0;
  cursor: pointer;
  transition:
    color $transition-fast,
    background-color $transition-fast,
    opacity $transition-fast;
  border-radius: 6px;
  line-height: 0;

  &:hover:not(:disabled) {
    color: $text-primary;
    background: $bg-subtle;
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.35;
  }
}

.card:hover .card__action,
.card:hover .card__action-slot,
.card:has(:focus-visible) .card__action,
.card:has(:focus-visible) .card__action-slot,
.card--due-open .card__action,
.card--due-open .card__action-slot {
  opacity: 1;
}

.card__toggle {
  &--on {
    opacity: 1 !important;
    color: $text-primary;
  }
}

.card__pomodoro-btn {
  &--active {
    opacity: 1 !important;
    color: $success-color;
    background: rgba($success-color, 0.1);
    animation: pomo-pulse 2s ease-in-out infinite;

    &:hover:not(:disabled) {
      color: $success-color;
      background: rgba($success-color, 0.15);
    }
  }
}

@keyframes pomo-pulse {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba($success-color, 0.2);
  }
  50% {
    box-shadow: 0 0 0 5px rgba($success-color, 0);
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
    background: rgba($danger-color, 0.08);
  }
}

/* 展开子任务区 — grid-template-rows 驱动真实高度插值，避免闪跳 */
.card__subs-shell {
  display: grid;
  grid-template-rows: 1fr;
}

.card__subs-inner {
  min-height: 0;
  overflow: hidden;
}

.card__subs {
  margin: 0 14px 10px 44px;
  padding-top: 8px;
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
