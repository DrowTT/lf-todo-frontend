<script setup lang="ts">
import { computed } from 'vue'
import type { TaskPriority } from '../../../shared/types/models'
import {
  getNextTaskPriority,
  getTaskPriorityCode,
  getTaskPriorityTitle
} from '../utils/taskPriority'

const props = withDefaults(
  defineProps<{
    priority: TaskPriority
    disabled?: boolean
  }>(),
  {
    disabled: false
  }
)

const emit = defineEmits<{
  apply: [value: TaskPriority]
}>()

const currentCode = computed(() => getTaskPriorityCode(props.priority))
const currentTitle = computed(() => getTaskPriorityTitle(props.priority))
const nextPriority = computed(() => getNextTaskPriority(props.priority))
const triggerTitle = computed(() => {
  const nextCode = getTaskPriorityCode(nextPriority.value)
  const nextTitle = getTaskPriorityTitle(nextPriority.value)

  return `${currentCode.value} ${currentTitle.value}，点击切换为 ${nextCode} ${nextTitle}`
})

function handleClick() {
  if (props.disabled) {
    return
  }

  emit('apply', nextPriority.value)
}
</script>

<template>
  <button
    v-tooltip="triggerTitle"
    type="button"
    class="priority-trigger"
    :class="`priority-trigger--${priority}`"
    :disabled="disabled"
    :aria-label="triggerTitle"
    @click="handleClick"
  >
    <span class="priority-trigger__accent" aria-hidden="true"></span>
    <span class="priority-trigger__code">{{ currentCode }}</span>
  </button>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.priority-trigger {
  --priority-text: rgba(196, 125, 43, 0.9);
  --priority-ring: rgba(196, 125, 43, 0.82);
  --priority-fill: rgba(196, 125, 43, 0.07);
  --priority-soft: rgba(196, 125, 43, 0.06);
  --priority-soft-hover: rgba(196, 125, 43, 0.1);
  --priority-border: rgba(196, 125, 43, 0.16);

  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 44px;
  height: 26px;
  padding: 0 7px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--priority-text);
  cursor: pointer;
  font-family: inherit;
  transition:
    background-color $transition-fast,
    color $transition-fast,
    border-color $transition-fast,
    opacity $transition-fast,
    box-shadow $transition-fast;

  &:hover:not(:disabled) {
    background: var(--priority-soft);
    border-color: var(--priority-border);
  }

  &:focus-visible {
    outline: none;
    background: var(--priority-soft-hover);
    border-color: var(--priority-border);
    box-shadow: none;
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  &--high {
    --priority-text: rgba(200, 75, 75, 0.92);
    --priority-ring: rgba(200, 75, 75, 0.88);
    --priority-fill: rgba(200, 75, 75, 0.09);
    --priority-soft: rgba(200, 75, 75, 0.07);
    --priority-soft-hover: rgba(200, 75, 75, 0.11);
    --priority-border: rgba(200, 75, 75, 0.16);
  }

  &--medium {
    --priority-text: rgba(196, 125, 43, 0.9);
    --priority-ring: rgba(196, 125, 43, 0.82);
    --priority-fill: rgba(196, 125, 43, 0.07);
    --priority-soft: rgba(196, 125, 43, 0.06);
    --priority-soft-hover: rgba(196, 125, 43, 0.1);
    --priority-border: rgba(196, 125, 43, 0.16);
  }

  &--low {
    --priority-text: rgba(113, 113, 122, 0.88);
    --priority-ring: rgba(139, 149, 165, 0.68);
    --priority-fill: transparent;
    --priority-soft: rgba(24, 24, 27, 0.05);
    --priority-soft-hover: rgba(24, 24, 27, 0.08);
    --priority-border: rgba(24, 24, 27, 0.12);
  }
}

/* 与下方待办圆圈复选框保持同一视觉语言 */
.priority-trigger__accent {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1.5px solid var(--priority-ring);
  background: var(--priority-fill);
  box-sizing: border-box;
  flex-shrink: 0;
}

.priority-trigger__code {
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  font-size: $font-xs;
  font-weight: 700;
  letter-spacing: 0.08em;
  line-height: 1;
  transform: translateY(-0.25px);
}
</style>
