<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import draggable from 'vuedraggable'
import { useNoteStore } from '../store/note'
import { Plus } from 'lucide-vue-next'
import type { Category } from '../../../shared/types/models'
import { useAppFacade } from '../app/facade/useAppFacade'
import { useAppRuntime } from '../app/runtime'
import { useContextMenu } from '../composables/useContextMenu'
import { useTaskMoveDrag } from '../composables/useTaskMoveDrag'
import { isPlainEnterKey, isPlainEscapeKey } from '../utils/ime'

const app = useAppFacade()
const runtime = useAppRuntime()
const isMac = computed(() => navigator.platform.toLowerCase().includes('mac'))

const { categories, customCategories, activeTaskCategoryId, currentMainView } = app
const { confirm } = runtime.confirm
const {
  menu: contextMenu,
  menuRef: contextMenuRef,
  open: openContextMenu,
  close: closeContextMenu,
  reposition: repositionContextMenu
} = useContextMenu<number>()
const {
  dragSourceCategoryId,
  hoverCategoryId,
  isDraggingTask,
  handleTaskDragEnter,
  handleTaskDragOver,
  handleTaskDragLeave,
  handleTaskDrop
} = useTaskMoveDrag()

const categoryDragStartOrder = ref<number[]>([])

// 窄书脊内新建/重命名弹出紧贴页签右侧的轻量化小输入泡
const notes = useNoteStore()
const editorKind = ref<Category['kind']>('todo')
const submitting = ref(false)
function acceptsNote(c: Category) {
  return !!notes.dragged && c.kind === 'note' && c.id !== notes.dragged.category_id
}
const hoverNoteCategoryId = ref<number | null>(null)
watch(
  () => notes.dragged,
  () => {
    hoverNoteCategoryId.value = null
  }
)
function dragOver(e: DragEvent, c: Category) {
  if (notes.dragged) {
    hoverNoteCategoryId.value = acceptsNote(c) ? c.id : null
    if (hoverNoteCategoryId.value !== null) e.preventDefault()
  } else if (c.kind !== 'note') {
    if (e.type === 'dragenter') handleTaskDragEnter(e, c.id)
    else handleTaskDragOver(e, c.id)
  }
}
function dragLeave(e: DragEvent, c: Category) {
  if (!notes.dragged) return handleTaskDragLeave(e, c.id)
  if (
    e.relatedTarget instanceof Node &&
    e.currentTarget instanceof Node &&
    e.currentTarget.contains(e.relatedTarget)
  )
    return
  if (hoverNoteCategoryId.value === c.id) hoverNoteCategoryId.value = null
}
function drop(e: DragEvent, c: Category) {
  hoverNoteCategoryId.value = null
  if (notes.dragged) {
    if (acceptsNote(c)) {
      e.preventDefault()
      void notes.move(notes.dragged.id, c.id)
    }
    notes.dragged = null
  } else if (c.kind !== 'note') handleTaskDrop(e, c.id)
}
const editorMode = ref<'create' | 'rename' | null>(null)
const editorCategoryId = ref<number | null>(null)
const editorName = ref('')
const editorInputRef = ref<HTMLInputElement | null>(null)
const editorPopoverRef = ref<HTMLElement | null>(null)
const editorPosition = ref<{ top: number; left: number }>({ top: 80, left: 52 })
const addBtnRef = ref<HTMLElement | null>(null)

const draggableCustomCategories = computed({
  get: () => customCategories.value,
  set: (value: Category[]) => {
    const systemCategories = categories.value.filter((category) => category.is_system)
    categories.value = [...systemCategories, ...value]
  }
})
const isCategoryDragDisabled = computed(
  () => editorMode.value !== null || app.categoryStore.isReorderingCategories
)

const contextMenuStyle = computed(() => ({
  left: `${contextMenu.value.x}px`,
  top: `${contextMenu.value.y}px`,
  maxHeight: contextMenu.value.maxHeight === null ? undefined : `${contextMenu.value.maxHeight}px`,
  maxWidth: contextMenu.value.maxWidth === null ? undefined : `${contextMenu.value.maxWidth}px`
}))

function positionEditorNextTo(anchor: HTMLElement | null): void {
  const popoverWidth = 204
  const popoverHeight = editorMode.value === 'create' ? 76 : 40

  if (!anchor) {
    editorPosition.value = {
      top: 88,
      left: Math.max(12, window.innerWidth - popoverWidth - 54)
    }
    return
  }

  const rect = anchor.getBoundingClientRect()
  const top = Math.min(
    Math.max(46, rect.top + rect.height / 2 - popoverHeight / 2),
    window.innerHeight - popoverHeight - 12
  )
  // 页签在窗口右侧，输入浮泡向左侧纸面展开，避免溢出窗口右边
  const left = Math.max(12, rect.left - popoverWidth - 8)
  editorPosition.value = { top, left }
}

async function openCreateEditor() {
  editorKind.value = 'todo'
  editorMode.value = 'create'
  editorCategoryId.value = null
  editorName.value = ''
  positionEditorNextTo(addBtnRef.value)
  await nextTick()
  editorInputRef.value?.focus()
}

async function openRenameEditor(category: Category) {
  const tabEl = document.querySelector<HTMLElement>(`[data-category-drop-id="${category.id}"]`)
  editorMode.value = 'rename'
  editorCategoryId.value = category.id
  editorName.value = category.name
  positionEditorNextTo(tabEl)
  await nextTick()
  editorInputRef.value?.focus()
  editorInputRef.value?.select()
}

function closeEditor() {
  editorMode.value = null
  editorCategoryId.value = null
  editorName.value = ''
}

async function confirmEditor() {
  const mode = editorMode.value
  const targetId = editorCategoryId.value
  const trimmed = editorName.value.trim()
  if (!trimmed || submitting.value) return
  submitting.value = true
  try {
    if (mode === 'create') await app.addCategory(trimmed, editorKind.value)
    if (mode === 'rename' && targetId !== null) await app.updateCategory(targetId, trimmed)
    closeEditor()
  } catch {
    editorInputRef.value?.focus()
  } finally {
    submitting.value = false
  }
}

function handleEditorKeydown(event: KeyboardEvent) {
  if (isPlainEnterKey(event)) {
    event.preventDefault()
    void confirmEditor()
    return
  }

  if (isPlainEscapeKey(event)) {
    event.preventDefault()
    closeEditor()
  }
}

function handleDocumentMouseDown(event: MouseEvent) {
  if (!editorMode.value) return
  const target = event.target as Node
  if (editorPopoverRef.value?.contains(target) || addBtnRef.value?.contains(target)) {
    return
  }
  closeEditor()
}

const handleSelectCategory = (categoryId: number) => {
  if (isDraggingTask.value) {
    return
  }

  void app.selectCategory(categoryId)
}

const handleDeleteCategory = async () => {
  if (contextMenu.value.data === null) return

  const category = categories.value.find((item) => item.id === contextMenu.value.data)
  if (!category || category.is_system) {
    closeContextMenu()
    return
  }

  const confirmed = await confirm(
    category.kind === 'note'
      ? '确认删除该便签分类及其所有便签吗？'
      : '确认删除该分类及其所有待办吗？'
  )
  if (confirmed) {
    await app.deleteCategory(category.id)
  }

  closeContextMenu()
}

const handleRenameClick = async () => {
  if (contextMenu.value.data === null) return

  const category = categories.value.find((item) => item.id === contextMenu.value.data)
  if (!category || category.is_system) {
    closeContextMenu()
    return
  }

  closeContextMenu()
  await openRenameEditor(category)
}

function handleCategoryDragSetData(dataTransfer: DataTransfer) {
  dataTransfer.effectAllowed = 'move'
  dataTransfer.setData('application/x-lf-todo-category', '1')
}

function handleCategoryDragStart() {
  categoryDragStartOrder.value = customCategories.value.map((category) => category.id)
}

async function handleCategoryDragEnd() {
  const previousOrderedIds = categoryDragStartOrder.value
  categoryDragStartOrder.value = []

  const orderedIds = customCategories.value.map((category) => category.id)
  if (
    previousOrderedIds.length === orderedIds.length &&
    previousOrderedIds.every((id, index) => id === orderedIds[index])
  ) {
    return
  }

  await app.reorderCategories(previousOrderedIds)
}

function handleCategoryContextMenu(event: MouseEvent, category: Category) {
  if (category.is_system) {
    return
  }

  openContextMenu(event, category.id)
}

watch(contextMenuRef, (element) => {
  if (element && contextMenu.value.visible) {
    repositionContextMenu()
  }
})

onMounted(() => {
  document.addEventListener('mousedown', handleDocumentMouseDown)
})

onUnmounted(() => {
  document.removeEventListener('mousedown', handleDocumentMouseDown)
})
</script>

<template>
  <aside class="index-rail" aria-label="分类页签">
    <!-- 顶部通顶拖拽留白（macOS 预留红绿灯区） -->
    <div class="index-rail__chrome" :class="{ 'index-rail__chrome--mac': isMac }"></div>

    <div class="index-rail__scroll">
      <!-- 自定义分类活页页签 -->
      <draggable
        v-model="draggableCustomCategories"
        tag="ul"
        item-key="id"
        class="index-rail__group"
        ghost-class="index-tab--ghost"
        drag-class="index-tab--dragging"
        fallback-class="index-tab--dragging"
        :force-fallback="true"
        :fallback-tolerance="8"
        :fallback-on-body="true"
        :animation="180"
        :disabled="isCategoryDragDisabled"
        :set-data="handleCategoryDragSetData"
        @start="handleCategoryDragStart"
        @end="handleCategoryDragEnd"
      >
        <template #item="{ element: category }">
          <li
            class="index-tab"
            :aria-label="`${category.name}（${category.kind === 'note' ? '便签' : '待办'}）`"
            :class="{
              'index-tab--note': category.kind === 'note',
              'index-tab--active':
                currentMainView === 'tasks' && activeTaskCategoryId === category.id,
              'index-tab--drop-target':
                (category.kind !== 'note' && hoverCategoryId === category.id) ||
                hoverNoteCategoryId === category.id,
              'index-tab--drop-disabled':
                (isDraggingTask &&
                  (category.kind === 'note' || dragSourceCategoryId === category.id)) ||
                (!!notes.dragged && !acceptsNote(category)),
              'index-tab--reordering': app.categoryStore.isReorderingCategories
            }"
            :data-category-kind="category.kind"
            :data-category-drop-id="category.id"
            @click="handleSelectCategory(category.id)"
            @contextmenu="handleCategoryContextMenu($event, category)"
            @dragenter="dragOver($event, category)"
            @dragover="dragOver($event, category)"
            @dragleave="dragLeave($event, category)"
            @drop="drop($event, category)"
          >
            <span class="index-tab__label">{{ category.name }}</span>
          </li>
        </template>
      </draggable>

      <!-- 极简无框新建分类图标按钮 -->
      <button
        ref="addBtnRef"
        v-tooltip="'新建分类'"
        type="button"
        class="index-rail__add"
        aria-label="新建分类"
        @click="openCreateEditor"
      >
        <Plus :size="14" :stroke-width="2" />
      </button>
    </div>

    <!-- 新建/重命名分类极简输入浮泡 -->
    <Teleport to="body">
      <div
        v-if="editorMode"
        ref="editorPopoverRef"
        class="tab-editor"
        :style="{ top: `${editorPosition.top}px`, left: `${editorPosition.left}px` }"
        @click.stop
      >
        <div v-if="editorMode === 'create'" class="kind-switch">
          <button
            v-for="kind in ['todo', 'note'] as const"
            :key="kind"
            type="button"
            :aria-pressed="editorKind === kind"
            @click="editorKind = kind"
          >
            {{ kind === 'todo' ? '待办' : '便签' }}
          </button>
        </div>
        <input
          ref="editorInputRef"
          v-model="editorName"
          type="text"
          maxlength="6"
          class="tab-editor__input"
          :placeholder="editorMode === 'create' ? '新建分类（最多6字）' : '重命名分类'"
          @keydown="handleEditorKeydown"
        />
        <button
          type="button"
          class="tab-editor__submit"
          :disabled="!editorName.trim()"
          @click="confirmEditor"
        >
          确定
        </button>
      </div>
    </Teleport>

    <!-- 分类右键菜单 -->
    <Teleport to="body">
      <div
        v-if="contextMenu.visible"
        ref="contextMenuRef"
        class="context-menu"
        :style="contextMenuStyle"
        @click.stop
      >
        <button class="context-menu__item" @click="handleRenameClick">重命名</button>
        <div class="context-menu__divider"></div>
        <button class="context-menu__item context-menu__item--danger" @click="handleDeleteCategory">
          删除分类
        </button>
      </div>
    </Teleport>
  </aside>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

/* 右侧极简模切索引槽 — 选中项以一体内凹弧角融入纸页 */
.index-rail {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 38px;
  flex-shrink: 0;
  height: 100%;
  min-height: 0;
  background: var(--surface-rail-slot);
  user-select: none;
  box-sizing: border-box;
  z-index: 3;

  &::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--rail-edge);
    pointer-events: none;
    z-index: 1;
  }
}

.index-rail__chrome {
  height: 28px;
  flex-shrink: 0;
  -webkit-app-region: drag;

  &--mac {
    height: 30px;
  }
}

.index-rail__scroll {
  position: relative;
  z-index: 2;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 0 20px 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;

  &::-webkit-scrollbar {
    width: 0;
    height: 0;
  }
}

.index-rail__group {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* 索引标签：未选中时无框轻量化竖排文字，选中时化为带上下内凹弧角的一体模切耳片 */
.index-tab {
  flex-direction: column;
  gap: 3px;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 48px;
  max-height: 112px;
  margin: 0 5px;
  padding: 9px 0;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: $text-muted;
  cursor: pointer;
  box-sizing: border-box;
  transition:
    background-color $transition-fast,
    color $transition-fast;

  &:hover {
    background: rgba(var(--ink-rgb), 0.055);
    color: $text-primary;
  }

  /* 选中耳片：无缝覆盖 1px 左侧分界线，上下内凹弧角与纸页连为一体，文字中心严格对齐 x=19px 零跳动 */
  &--active {
    z-index: 3;
    margin: 0 4px 0 0;
    padding: 9px 1px 9px 6px;
    border-color: var(--rail-edge);
    border-left: none;
    border-radius: 0 9px 9px 0;
    background: $bg-primary;
    box-shadow: 2px 1px 5px -1px rgba(var(--shadow-rgb), 0.045);
    color: $text-primary;

    &::before,
    &::after {
      content: '';
      position: absolute;
      left: 0;
      width: 7px;
      height: 8px;
      background-repeat: no-repeat;
      background-size: 7px 8px;
      background-image: var(--rail-fillet);
      pointer-events: none;
    }

    &::before {
      top: -8px;
    }

    &::after {
      bottom: -8px;
      transform: scaleY(-1);
    }

    &:hover {
      background: $bg-primary;
    }

    .index-tab__label {
      font-weight: 600;
    }
  }

  &--drop-target {
    background: $signal-color;
    border-color: $signal-color;
    color: var(--accent-on-ink);

    &::before,
    &::after {
      display: none;
    }

    &:hover {
      background: $signal-color;
      color: var(--accent-on-ink);
    }
  }

  &--drop-disabled {
    opacity: 0.45;
  }

  &--reordering {
    cursor: wait;
  }

  &--dragging {
    opacity: 0.96;
    background: $bg-primary;
    border-color: rgba(var(--ink-rgb), 0.12);
    z-index: 6;

    &::before,
    &::after {
      display: none;
    }
  }

  &--ghost {
    opacity: 0.3;
    background: var(--accent-soft);
  }
}

.index-tab__label {
  writing-mode: vertical-rl;
  text-orientation: upright;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.1;
  letter-spacing: 0.08em;
  margin-bottom: -0.08em;
  max-height: 92px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 极简无框新建按钮，与未选中标签保持同一悬停语汇 */
.index-rail__add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin: 2px auto 0;
  padding: 0;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: $text-muted;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast;

  &:hover {
    background: rgba(var(--ink-rgb), 0.055);
    color: $text-primary;
  }
}

.kind-switch {
  display: flex;
  width: 100%;
  background: $bg-subtle;
  border-radius: 6px;
  padding: 2px;
  button {
    border: none;
    background: transparent;
    flex: 1;
    color: $text-secondary;
    font-size: 12px;
    padding: 4px;
    border-radius: 5px;
    cursor: pointer;
    &[aria-pressed='true'] {
      background: $accent-soft;
      color: $accent-color;
    }
  }
}
.tab-editor {
  width: 204px;
  flex-wrap: wrap;
  position: fixed;
  z-index: $z-dropdown;
  -webkit-app-region: no-drag;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 6px 6px 10px;
  border: 1px solid $border-color;
  border-radius: 10px;
  background: var(--surface-popover);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow: $shadow-popover;
}

.tab-editor__input {
  flex: 1;
  min-width: 0;
  height: 26px;
  border: none;
  background: transparent;
  color: $text-primary;
  font-size: $font-sm;
  font-family: inherit;
  outline: none;

  &::placeholder {
    color: $text-muted;
  }
}

.tab-editor__submit {
  height: 26px;
  padding: 0 10px;
  border: none;
  border-radius: 6px;
  background: $accent-color;
  color: var(--accent-on-ink);
  font-size: $font-xs;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    opacity $transition-fast;

  &:hover:not(:disabled) {
    background: $accent-hover;
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

.context-menu {
  position: fixed;
  z-index: $z-context-menu;
  -webkit-app-region: no-drag;
  min-width: 136px;
  max-width: calc(100vw - 24px);
  max-height: calc(100vh - 24px);
  padding: $spacing-xs;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  border: $glass-border;
  border-radius: $radius-lg;
  background: $glass-bg;
  backdrop-filter: $glass-blur;
  -webkit-backdrop-filter: $glass-blur;
  box-shadow: $shadow-popover;

  &__item {
    display: block;
    width: 100%;
    padding: $spacing-sm $spacing-md;
    border: none;
    border-radius: $radius-sm;
    background: transparent;
    color: $text-primary;
    font-size: $font-sm;
    text-align: left;
    cursor: pointer;
    transition: background-color $transition-fast;

    &:hover {
      background: $bg-subtle;
    }

    &--danger {
      color: $danger-color;

      &:hover {
        background: rgba(var(--status-danger-rgb), 0.1);
      }
    }
  }

  &__divider {
    height: 1px;
    margin: $spacing-xs 0;
    background: $border-subtle;
  }
}
</style>
