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
          <CircleAlert v-if="message.type === 'error'" :size="14" :stroke-width="2" />
          <CircleCheck v-else-if="message.type === 'success'" :size="14" :stroke-width="2" />
          <Info v-else :size="14" :stroke-width="2" />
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

/* 居中悬浮于左侧纸页底部的深石墨极简胶囊，不跨越右侧索引栏 */
.toast {
  position: fixed;
  bottom: 14px;
  left: calc((100vw - 38px) / 2);
  transform: translateX(-50%);
  z-index: $z-toast;
  -webkit-app-region: no-drag;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  justify-content: space-between;
  padding: 7px 10px 7px 12px;
  border-radius: 18px;
  font-size: 12px;
  cursor: pointer;
  max-width: min(320px, calc(100vw - 62px));
  word-break: break-word;
  background: var(--surface-toast);
  color: var(--text-toast);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid var(--border-toast);
  box-shadow:
    0 8px 24px rgba(var(--shadow-rgb), 0.18),
    0 2px 6px rgba(var(--shadow-rgb), 0.1);

  &--error {
    .toast-icon {
      color: var(--toast-error);
    }
  }

  &--success {
    .toast-icon {
      color: var(--toast-success);
    }
  }

  &--info {
    .toast-icon {
      color: var(--toast-info);
    }
  }
}

.toast__body {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.toast-icon {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.toast-text {
  font-weight: 500;
  line-height: 1.4;
}

.toast__action {
  flex-shrink: 0;
  border: none;
  border-radius: 999px;
  padding: 3px 9px;
  background: var(--toast-action);
  color: var(--text-on-graphite);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
  transition: background-color $transition-fast;

  &:hover {
    background: var(--toast-action-hover);
  }
}

// 进出动画（保持水平居中不偏移）
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity $transition-normal,
    transform $transition-spring;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 10px) scale(0.96);
}
</style>
