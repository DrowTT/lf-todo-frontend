<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'

const props = defineProps<{
  message: string
  visible: boolean
}>()

const emit = defineEmits<{
  confirm: []
  cancel: []
}>()

const contentRef = ref<HTMLElement | null>(null)

const handleConfirm = (): void => {
  emit('confirm')
}

const handleCancel = (): void => {
  emit('cancel')
}

// 弹窗出现时自动聚焦，使 keydown 能捕获
watch(
  () => props.visible,
  (val) => {
    if (val) nextTick(() => contentRef.value?.focus())
  }
)
</script>

<template>
  <Teleport to="body">
    <!-- 遮罩层：独立元素，只做 opacity 动画，无 backdrop-filter -->
    <Transition name="fade">
      <div v-if="visible" class="dialog-overlay" @click="handleCancel" />
    </Transition>

    <!-- 弹窗容器：独立元素，只做 transform 动画，不做 opacity -->
    <Transition name="slide">
      <div
        v-if="visible"
        class="dialog-wrapper"
        @click.self="handleCancel"
        @keydown.escape.stop.prevent="handleCancel"
      >
        <div
          ref="contentRef"
          class="dialog-content"
          tabindex="-1"
          @click.stop
          @keydown.enter.self.stop.prevent="handleConfirm"
        >
          <p class="dialog-message">{{ message }}</p>
          <div class="dialog-actions">
            <button class="dialog-btn dialog-btn--cancel" @click="handleCancel">取消</button>
            <button class="dialog-btn dialog-btn--confirm" @click="handleConfirm">确认</button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

/* 遮罩层 — 独立层，自带 backdrop-filter 模糊整个背景 */
.dialog-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: var(--scrim-dialog);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  z-index: $z-modal;
}

/* 弹窗外层定位容器 — 不对 opacity 动画，所以不影响子元素的 backdrop-filter */
.dialog-wrapper {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 40px 18px 18px;
  -webkit-app-region: no-drag;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: $z-modal;
}

/* 弹窗本体 — 适配窄窗，四周保留呼吸边距与完整圆角 */
.dialog-content {
  width: min(300px, 100%);
  max-width: 100%;
  background: var(--surface-dialog);
  backdrop-filter: blur(24px) saturate(1.2);
  -webkit-backdrop-filter: blur(24px) saturate(1.2);
  border: 1px solid $border-color;
  border-radius: 16px;
  box-shadow: $shadow-popover;
  padding: 20px 20px 16px;
  outline: none;
}

.dialog-message {
  font-size: 13.5px;
  color: $text-primary;
  line-height: 1.55;
  margin-bottom: 18px;
  text-align: center;
  word-break: break-word;
}

.dialog-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}

.dialog-btn {
  padding: 7px 15px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color $transition-normal,
    border-color $transition-normal,
    color $transition-normal,
    box-shadow $transition-normal;
  border: none;

  &--cancel {
    background: $bg-elevated;
    color: $text-secondary;
    border: 1px solid $border-color;

    &:hover {
      background: $bg-subtle;
      border-color: $border-light;
      color: $text-primary;
    }
  }

  &--confirm {
    background: $accent-color;
    color: var(--accent-on-ink);

    &:hover {
      background: $accent-hover;
      box-shadow: $shadow-sm;
    }
  }
}

/* 遮罩层动画 — 用 background-color 过渡（入场），opacity+background（离场） */
.fade-enter-active {
  transition: background-color $transition-slow;
}

.fade-leave-active {
  transition:
    background-color 0.2s ease,
    opacity 0.2s ease;
}

.fade-enter-from {
  background-color: transparent;
}

.fade-leave-to {
  background-color: transparent;
  opacity: 0;
}

/* 弹窗动画 — 入场：仅 transform；离场：transform + opacity 同步淡出 */
.slide-enter-active {
  transition: transform $transition-spring;
}

.slide-leave-active {
  transition:
    transform 0.2s ease,
    opacity 0.2s ease;
}

.slide-enter-from {
  transform: translateY(12px) scale(0.97);
}

.slide-leave-to {
  transform: translateY(8px) scale(0.97);
  opacity: 0;
}
</style>
