import { computed, ref } from 'vue'
import type { Task } from '../../../shared/types/models'

const dragTaskId = ref<number | null>(null)
const dragSourceCategoryId = ref<number | null>(null)
const hoverCategoryId = ref<number | null>(null)
const dropHandled = ref(false)
const dropCategoryId = ref<number | null>(null)
let isPointerTrackingAttached = false

function canAcceptCategoryId(categoryId: number | null): categoryId is number {
  return (
    categoryId !== null && dragTaskId.value !== null && dragSourceCategoryId.value !== categoryId
  )
}

function resolveDropCategoryIdAtPoint(clientX: number, clientY: number): number | null {
  if (typeof document === 'undefined') {
    return null
  }

  const elements =
    typeof document.elementsFromPoint === 'function'
      ? document.elementsFromPoint(clientX, clientY)
      : [document.elementFromPoint(clientX, clientY)].filter(Boolean)

  for (const element of elements) {
    if (!(element instanceof Element)) continue
    const target = element.closest<HTMLElement>('[data-category-drop-id]')
    if (!target || target.dataset.categoryKind === 'note') continue

    const rawId = Number(target.dataset.categoryDropId)
    if (Number.isInteger(rawId) && canAcceptCategoryId(rawId)) {
      return rawId
    }
  }

  return null
}

function handleFallbackPointerMove(event: PointerEvent) {
  if (dragTaskId.value === null) {
    return
  }

  hoverCategoryId.value = resolveDropCategoryIdAtPoint(event.clientX, event.clientY)
}

function attachFallbackPointerTracking() {
  if (isPointerTrackingAttached || typeof document === 'undefined') {
    return
  }

  isPointerTrackingAttached = true
  document.addEventListener('pointermove', handleFallbackPointerMove, true)
}

function detachFallbackPointerTracking() {
  if (!isPointerTrackingAttached || typeof document === 'undefined') {
    return
  }

  isPointerTrackingAttached = false
  document.removeEventListener('pointermove', handleFallbackPointerMove, true)
}

export function useTaskMoveDrag() {
  const isDraggingTask = computed(() => dragTaskId.value !== null)

  function startTaskMoveDrag(task: Pick<Task, 'id' | 'category_id'>) {
    dragTaskId.value = task.id
    dragSourceCategoryId.value = task.category_id
    hoverCategoryId.value = null
    dropHandled.value = false
    dropCategoryId.value = null
    attachFallbackPointerTracking()
  }

  function canAcceptTaskDrop(categoryId: number | null): categoryId is number {
    return canAcceptCategoryId(categoryId)
  }

  function resolvePointerDropCategoryId(event?: unknown): number | null {
    if (dropHandled.value && dropCategoryId.value !== null) {
      return dropCategoryId.value
    }

    const originalEvent =
      event && typeof event === 'object' && 'originalEvent' in event
        ? (event as { originalEvent?: unknown }).originalEvent
        : event

    if (
      originalEvent &&
      typeof originalEvent === 'object' &&
      'clientX' in originalEvent &&
      'clientY' in originalEvent &&
      typeof (originalEvent as { clientX: unknown }).clientX === 'number' &&
      typeof (originalEvent as { clientY: unknown }).clientY === 'number'
    ) {
      const pointCategoryId = resolveDropCategoryIdAtPoint(
        (originalEvent as { clientX: number }).clientX,
        (originalEvent as { clientY: number }).clientY
      )
      if (pointCategoryId !== null) {
        return pointCategoryId
      }
    }

    return hoverCategoryId.value
  }

  function handleTaskDragEnter(event: DragEvent, categoryId: number | null) {
    if (!canAcceptTaskDrop(categoryId)) {
      return
    }

    event.preventDefault()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move'
    }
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
    detachFallbackPointerTracking()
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
    resolvePointerDropCategoryId,
    handleTaskDragEnter,
    handleTaskDragOver,
    handleTaskDragLeave,
    handleTaskDrop,
    clearTaskMoveDrag
  }
}
