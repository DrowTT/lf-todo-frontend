<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { hideTooltip, useTooltipState } from '../composables/useTooltip'

const VIEWPORT_PADDING = 8
const OFFSET_GAP = 7

const state = useTooltipState()
const tooltipRef = ref<HTMLElement | null>(null)
const position = ref<{ top: number; left: number }>({ top: -9999, left: -9999 })

function updatePosition(): void {
  const target = state.value.target
  const tip = tooltipRef.value
  if (!state.value.visible || !target || !tip || !target.isConnected) {
    return
  }

  const rect = target.getBoundingClientRect()
  const tipWidth = tip.offsetWidth
  const tipHeight = tip.offsetHeight

  // 优先放在按钮正上方，顶部放不下时自动翻到下方
  const preferredTop = rect.top - tipHeight - OFFSET_GAP
  const top =
    preferredTop >= VIEWPORT_PADDING ? preferredTop : rect.bottom + OFFSET_GAP

  const centeredLeft = rect.left + rect.width / 2 - tipWidth / 2
  const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - tipWidth - VIEWPORT_PADDING)
  const left = Math.min(Math.max(VIEWPORT_PADDING, centeredLeft), maxLeft)

  position.value = { top, left }
}

watch(
  () => [state.value.visible, state.value.text, state.value.target],
  async ([visible]) => {
    if (!visible) return
    await nextTick()
    updatePosition()
  }
)

function handleDismiss(): void {
  if (state.value.visible) {
    hideTooltip()
  }
}

onMounted(() => {
  window.addEventListener('scroll', handleDismiss, true)
  window.addEventListener('resize', handleDismiss)
  window.addEventListener('keydown', handleDismiss)
})

onUnmounted(() => {
  window.removeEventListener('scroll', handleDismiss, true)
  window.removeEventListener('resize', handleDismiss)
  window.removeEventListener('keydown', handleDismiss)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="app-tooltip">
      <div
        v-if="state.visible && state.text"
        ref="tooltipRef"
        role="tooltip"
        class="app-tooltip"
        :style="{ top: `${position.top}px`, left: `${position.left}px` }"
      >
        {{ state.text }}
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.app-tooltip {
  position: fixed;
  z-index: 950;
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--surface-tooltip);
  color: var(--text-on-graphite);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.35;
  letter-spacing: 0.01em;
  white-space: nowrap;
  pointer-events: none;
  user-select: none;
  box-shadow:
    0 4px 12px rgba(var(--shadow-rgb), 0.16),
    0 1px 2px rgba(var(--shadow-rgb), 0.1);
}

.app-tooltip-enter-active {
  transition: opacity 0.12s ease;
}

.app-tooltip-leave-active {
  transition: opacity 0.08s ease;
}

.app-tooltip-enter-from,
.app-tooltip-leave-to {
  opacity: 0;
}
</style>
