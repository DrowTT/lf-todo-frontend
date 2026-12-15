<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import draggable from 'vuedraggable'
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
  maxHeight:
    contextMenu.value.maxHeight === null ? undefined : `${contextMenu.value.maxHeight}px`,
  maxWidth: contextMenu.value.maxWidth === null ? undefined : `${contextMenu.value.maxWidth}px`
}))

function positionEditorNextTo(anchor: HTMLElement | null): void {
  const popoverWidth = 204
  const popoverHeight = 40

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
  closeEditor()

  if (!trimmed) {
    return
  }

  if (mode === 'create') {
    await app.addCategory(trimmed)
    return
  }

  if (mode === 'rename' && targetId !== null) {
    await app.updateCategory(targetId, trimmed)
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

  const confirmed = await confirm('确认删除该分类及其所有待办吗？')
  if (confirmed) {
    await app.deleteCategory(contextMenu.value.data)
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
        :animation="180"
        :disabled="isCategoryDragDisabled"
        @start="handleCategoryDragStart"
        @end="handleCategoryDragEnd"
      >
        <template #item="{ element: category }">
          <li
            class="index-tab"
            :class="{
              'index-tab--active':
                currentMainView === 'tasks' && activeTaskCategoryId === category.id,
              'index-tab--drop-target': hoverCategoryId === category.id,
              'index-tab--drop-disabled': isDraggingTask && dragSourceCategoryId === category.id,
              'index-tab--reordering': app.categoryStore.isReorderingCategories
            }"
            :data-category-drop-id="category.id"
            @click="handleSelectCategory(category.id)"
            @contextmenu="handleCategoryContextMenu($event, category)"
            @dragenter="handleTaskDragEnter($event, category.id)"
            @dragover="handleTaskDragOver($event, category.id)"
            @dragleave="handleTaskDragLeave($event, category.id)"
            @drop="handleTaskDrop($event, category.id)"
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

/* 右侧极简模切索引槽 — 纯净冷浅雾底 + 1px 发丝分界线，仅选中项以一体内凹弧角融入白纸 */
.index-rail {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 38px;
  flex-shrink: 0;
  height: 100%;
  min-height: 0;
  background: #f4f4f6;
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
    background: rgba(24, 24, 27, 0.08);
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

/* 索引标签：未选中时无框轻量化竖排文字，选中时化为带上下内凹弧角的一体纯白模切耳片 */
.index-tab {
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
    background: rgba(24, 24, 27, 0.055);
    color: $text-primary;
  }

  /* 选中耳片：无缝覆盖 1px 左侧分界线，上下内凹弧角与纸页连为一体，文字中心严格对齐 x=19px 零跳动 */
  &--active {
    z-index: 3;
    margin: 0 4px 0 0;
    padding: 9px 1px 9px 6px;
    border-color: rgba(24, 24, 27, 0.08);
    border-left: none;
    border-radius: 0 9px 9px 0;
    background: $bg-primary;
    box-shadow: 2px 1px 5px -1px rgba(24, 24, 27, 0.045);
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
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='7' height='8' viewBox='0 0 7 8'%3E%3Crect width='7' height='8' fill='%23f4f4f6'/%3E%3Cpath d='M0 0 V8 H7 V7.5 A6.5 6.5 0 0 1 0.5 1 V0 Z' fill='%23ffffff'/%3E%3Cpath d='M0.5 0 V1 A6.5 6.5 0 0 0 7 7.5' fill='none' stroke='rgba(24,24,27,0.08)' stroke-width='1'/%3E%3C/svg%3E");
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
    color: #ffffff;

    &::before,
    &::after {
      display: none;
    }

    &:hover {
      background: $signal-color;
      color: #ffffff;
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
    border-color: rgba(24, 24, 27, 0.12);
    z-index: 6;

    &::before,
    &::after {
      display: none;
    }
  }

  &--ghost {
    opacity: 0.3;
    background: rgba(24, 24, 27, 0.06);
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
    background: rgba(24, 24, 27, 0.055);
    color: $text-primary;
  }
}

.tab-editor {
  position: fixed;
  z-index: $z-dropdown;
  -webkit-app-region: no-drag;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 6px 6px 10px;
  border: 1px solid $border-color;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.98);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow: $shadow-popover;
}

.tab-editor__input {
  width: 138px;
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
  color: #ffffff;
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
        background: rgba($danger-color, 0.1);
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
