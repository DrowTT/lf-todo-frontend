<script setup lang="ts">
import { CircleAlert, CircleCheck, Info } from 'lucide-vue-next'
import { useAppRuntime } from '../app/runtime'

const { message, hide, triggerAction } = useAppRuntime().toast
</script>

<template>
  <Transition name="toast">
    <div v-if="message" class="toast" :class="`toast--${message.type}`" @click="hide">
      <div class="toast__body">
        <span class="toast-icon">
          <CircleAlert v-if="message.type === 'error'" :size="16" />
          <CircleCheck v-else-if="message.type === 'success'" :size="16" />
          <Info v-else :size="16" />
        </span>
        <span class="toast-text">{{ message.text }}</span>
      </div>
      <button
        v-if="message.actionLabel"
        class="toast__action"
        type="button"
        @click.stop="triggerAction"
      >
        {{ message.actionLabel }}
      </button>
    </div>
  </Transition>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.toast {
  position: fixed;
  bottom: 16px;
  right: 16px;
  z-index: $z-toast;
  display: flex;
  align-items: center;
  gap: 10px;
  justify-content: space-between;
  padding: 10px 12px;
  border-radius: $radius-lg;
  font-size: 12.5px;
  cursor: pointer;
  max-width: min(340px, calc(100vw - 32px));
  word-break: break-word;

  // 通用毛玻璃底层 — 极简白玻璃卡
  background: rgba(255, 255, 255, 0.94);
  color: $text-primary;
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid $border-color;
  box-shadow: $shadow-popover;

  &--error {
    border-left: 3px solid $danger-color;

    .toast-icon {
      color: $danger-color;
    }
  }
  &--success {
    border-left: 3px solid $success-color;

    .toast-icon {
      color: $success-color;
    }
  }
  &--info {
    border-left: 3px solid $text-primary;

    .toast-icon {
      color: $signal-color;
    }
  }
}

.toast__body {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
  min-width: 0;
}

.toast-icon {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  svg {
    width: 100%;
    height: 100%;
  }
}

.toast-text {
  font-weight: 500;
  line-height: 1.4;
}

.toast__action {
  flex-shrink: 0;
  border: 1px solid $border-color;
  border-radius: 999px;
  padding: 4px 10px;
  background: $bg-subtle;
  color: $text-primary;
  font-size: $font-xs;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    border-color $transition-fast;

  &:hover {
    background: rgba(24, 24, 27, 0.1);
    border-color: $border-light;
  }
}

// 进出动画
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity $transition-slow,
    transform $transition-spring;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(16px) scale(0.95);
}
</style>
