<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { ListFilter, X } from 'lucide-vue-next'
import { isPlainEscapeKey } from '../utils/ime'

interface Props {
  disabled?: boolean
  placeholder?: string
}

const props = withDefaults(defineProps<Props>(), {
  disabled: false,
  placeholder: '筛选当前列表...'
})

const query = defineModel<string>({ default: '' })
const expanded = defineModel<boolean>('expanded', { default: false })

const SEARCH_EXPAND_FOCUS_DELAY_MS = 120

const searchRoot = ref<HTMLElement | null>(null)
const searchInput = ref<HTMLInputElement | null>(null)
const hasQuery = computed(() => query.value.trim().length > 0)
const isInputInteractive = ref(false)
const inputActive = computed(() => expanded.value && isInputInteractive.value)

let focusTimer: ReturnType<typeof setTimeout> | null = null

function handleOutsidePointerDown(event: PointerEvent) {
  if (!expanded.value || hasQuery.value) return
  const target = event.target as Node | null
  if (target && searchRoot.value?.contains(target)) return

  collapseIfEmpty()
  searchInput.value?.blur()
}

function attachOutsideListener() {
  document.addEventListener('pointerdown', handleOutsidePointerDown, true)
}

function detachOutsideListener() {
  document.removeEventListener('pointerdown', handleOutsidePointerDown, true)
}

watch(
  expanded,
  (isExpanded) => {
    if (isExpanded) {
      attachOutsideListener()
    } else {
      detachOutsideListener()
    }
  },
  { immediate: true }
)

function clearFocusTimer() {
  if (!focusTimer) return
  clearTimeout(focusTimer)
  focusTimer = null
}

function focusSearchInput(selectText = true) {
  isInputInteractive.value = true
  searchInput.value?.focus()

  if (selectText) {
    searchInput.value?.select()
  }
}

function scheduleSearchFocus() {
  clearFocusTimer()
  focusTimer = setTimeout(() => {
    focusSearchInput()
    focusTimer = null
  }, SEARCH_EXPAND_FOCUS_DELAY_MS)
}

function focusSearch() {
  if (props.disabled) return

  if (expanded.value) {
    clearFocusTimer()
    focusSearchInput()
    return
  }

  expanded.value = true
  isInputInteractive.value = false
  scheduleSearchFocus()
}

function openSearch() {
  focusSearch()
}

function clearQuery() {
  query.value = ''
  searchInput.value?.focus()
}

function collapseIfEmpty() {
  if (hasQuery.value) return

  clearFocusTimer()
  isInputInteractive.value = false
  expanded.value = false
}

function handleEscape() {
  if (hasQuery.value) {
    clearQuery()
    return
  }

  clearFocusTimer()
  isInputInteractive.value = false
  expanded.value = false
  searchInput.value?.blur()
}

function handleInputKeydown(event: KeyboardEvent) {
  if (!isPlainEscapeKey(event)) {
    return
  }

  event.preventDefault()
  handleEscape()
}

onUnmounted(() => {
  clearFocusTimer()
  detachOutsideListener()
})

defineExpose({
  focusSearch
})
</script>

<template>
  <div
    ref="searchRoot"
    class="todo-search"
    :class="{
      'todo-search--expanded': expanded,
      'todo-search--has-query': hasQuery,
      'todo-search--interactive': inputActive,
      'todo-search--disabled': disabled
    }"
  >
    <button
      v-tooltip="expanded ? '' : '筛选当前列表'"
      type="button"
      class="todo-search__trigger"
      :disabled="disabled"
      :aria-label="expanded ? '筛选当前列表' : '展开当前列表筛选'"
      @mousedown.prevent
      @click="openSearch"
    >
      <ListFilter :size="15" :stroke-width="1.8" />
    </button>

    <input
      ref="searchInput"
      v-model="query"
      type="text"
      class="todo-search__input"
      :placeholder="placeholder"
      :disabled="disabled"
      @blur="collapseIfEmpty"
      @keydown="handleInputKeydown"
    />

    <button
      v-if="expanded && hasQuery"
      type="button"
      class="todo-search__clear"
      aria-label="清空搜索"
      @mousedown.prevent
      @click="clearQuery"
    >
      <X :size="14" />
    </button>
  </div>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.todo-search {
  --collapsed-size: 30px;
  --expanded-max-size: 220px;
  --expand-duration: 0.22s;

  position: relative;
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  width: var(--collapsed-size);
  min-width: var(--collapsed-size);
  max-width: var(--collapsed-size);
  height: var(--collapsed-size);
  padding: 0;
  box-sizing: border-box;
  overflow: hidden;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  transition:
    width var(--expand-duration) cubic-bezier(0.22, 1, 0.36, 1),
    max-width var(--expand-duration) cubic-bezier(0.22, 1, 0.36, 1),
    padding var(--expand-duration) cubic-bezier(0.22, 1, 0.36, 1),
    border-color $transition-normal,
    box-shadow $transition-normal,
    background-color $transition-normal;

  &:hover:not(.todo-search--disabled):not(.todo-search--expanded) {
    background: $bg-subtle;
  }

  &--expanded {
    width: var(--expanded-max-size);
    max-width: var(--expanded-max-size);
    padding-right: 6px;
    border-color: rgba(var(--ink-rgb), 0.14);
    background: $bg-elevated;
    box-shadow: 0 1px 2px rgba(var(--shadow-rgb), 0.04);

    &:focus-within {
      border-color: rgba(var(--ink-rgb), 0.3);
      background: $bg-elevated;
      box-shadow: 0 0 0 3px rgba(var(--ink-rgb), 0.05);
    }
  }

  &--disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.todo-search__trigger,
.todo-search__clear {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: $text-muted;
  line-height: 0;
  transition:
    color $transition-normal,
    background-color $transition-normal;

  &:disabled {
    cursor: not-allowed;
  }
}

.todo-search__trigger {
  width: var(--collapsed-size);
  height: var(--collapsed-size);
  cursor: pointer;

  .todo-search:hover:not(.todo-search--disabled) &,
  .todo-search:focus-within & {
    color: $text-primary;
  }
}

.todo-search__input {
  min-width: 0;
  flex: 1 1 auto;
  width: auto;
  height: 100%;
  margin-left: 2px;
  padding: 0;
  border: none;
  background: transparent;
  color: $text-primary;
  font-size: $font-sm;
  line-height: normal;
  outline: none;
  opacity: 0;
  pointer-events: none;
  transform: translateX(4px);
  transition:
    margin-left var(--expand-duration) cubic-bezier(0.22, 1, 0.36, 1),
    opacity $transition-snappy,
    transform var(--expand-duration) cubic-bezier(0.22, 1, 0.36, 1);

  &::placeholder {
    color: $text-muted;
  }

  .todo-search--expanded & {
    opacity: 1;
    pointer-events: auto;
    transform: translateX(0);
  }
}

.todo-search__clear {
  margin-left: 6px;
  cursor: pointer;

  &:hover {
    color: $text-primary;
    background: $bg-subtle;
  }

  &:active {
    transform: scale(0.92);
  }
}
</style>
