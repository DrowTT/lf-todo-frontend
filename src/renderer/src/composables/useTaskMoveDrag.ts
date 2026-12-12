import { computed, ref } from 'vue'
import type { Task } from '../../../shared/types/models'

const dragTaskId = ref<number | null>(null)
const dragSourceCategoryId = ref<number | null>(null)
const hoverCategoryId = ref<number | null>(null)
const dropHandled = ref(false)
const dropCategoryId = ref<number | null>(null)

export function useTaskMoveDrag() {
  const isDraggingTask = computed(() => dragTaskId.value !== null)

  function startTaskMoveDrag(task: Pick<Task, 'id' | 'category_id'>) {
    dragTaskId.value = task.id
    dragSourceCategoryId.value = task.category_id
    hoverCategoryId.value = null
    dropHandled.value = false
    dropCategoryId.value = null
  }

  function canAcceptTaskDrop(categoryId: number | null): categoryId is number {
    return (
      categoryId !== null && dragTaskId.value !== null && dragSourceCategoryId.value !== categoryId
    )
  }

  function handleTaskDragEnter(event: DragEvent, categoryId: number | null) {
    if (!canAcceptTaskDrop(categoryId)) {
      return
    }

    event.preventDefault()
    hoverCategoryId.value = categoryId
  }

  function handleTaskDragOver(event: DragEvent, categoryId: number | null) {
    if (!canAcceptTaskDrop(categoryId)) {
      return
    }

    event.preventDefault()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move'
    }
    hoverCategoryId.value = categoryId
  }

  function handleTaskDragLeave(event: DragEvent, categoryId: number | null) {
    if (!canAcceptTaskDrop(categoryId) || hoverCategoryId.value !== categoryId) {
      return
    }

    const currentTarget = event.currentTarget
    if (!(currentTarget instanceof HTMLElement)) {
      hoverCategoryId.value = null
      return
    }

    const nextTarget = document.elementFromPoint(event.clientX, event.clientY)
    if (nextTarget && currentTarget.contains(nextTarget)) {
      return
    }

    hoverCategoryId.value = null
  }

  function handleTaskDrop(event: DragEvent, categoryId: number | null) {
    if (!canAcceptTaskDrop(categoryId)) {
      return
    }

    event.preventDefault()
    hoverCategoryId.value = null
    dropHandled.value = true
    dropCategoryId.value = categoryId
  }

  function clearTaskMoveDrag() {
    dragTaskId.value = null
    dragSourceCategoryId.value = null
    hoverCategoryId.value = null
    dropHandled.value = false
    dropCategoryId.value = null
  }

  return {
    dragTaskId,
    dragSourceCategoryId,
    hoverCategoryId,
    dropHandled,
    dropCategoryId,
    isDraggingTask,
    startTaskMoveDrag,
    handleTaskDragEnter,
    handleTaskDragOver,
    handleTaskDragLeave,
    handleTaskDrop,
    clearTaskMoveDrag
  }
}
