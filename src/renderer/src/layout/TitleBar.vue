<template>
  <div v-if="!isMac" class="window-controls">
    <button
      v-tooltip="isAlwaysOnTop ? '取消置顶' : '窗口置顶'"
      class="window-controls__btn window-controls__btn--pin"
      :class="{ 'is-active': isAlwaysOnTop }"
      @click="handleTogglePin"
    >
      <Pin :size="14" style="transform: rotate(45deg)" />
    </button>
    <button
      v-tooltip="'最小化'"
      class="window-controls__btn window-controls__btn--minimize"
      @click="handleMinimize"
    >
      <Minus :size="14" />
    </button>
    <button
      v-tooltip="isMaximized ? '还原' : '最大化'"
      class="window-controls__btn window-controls__btn--maximize"
      @click="handleToggleMaximize"
    >
      <IconRestore v-if="isMaximized" />
      <Square v-else :size="12" :stroke-width="1.5" />
    </button>
    <button
      v-tooltip="'关闭'"
      class="window-controls__btn window-controls__btn--close"
      @click="handleClose"
    >
      <X :size="14" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Minus, Pin, Square, X } from 'lucide-vue-next'
import { useAppRuntime } from '../app/runtime'
import IconRestore from '../components/icons/IconRestore.vue'

const emit = defineEmits<{
  'close-request': []
}>()

const isAlwaysOnTop = ref(false)
const isMaximized = ref(false)
const windowService = useAppRuntime().window
const stopAlwaysOnTopListener = ref<(() => void) | null>(null)
const stopMaximizedListener = ref<(() => void) | null>(null)
const isMac = computed(() => navigator.platform.toLowerCase().includes('mac'))

const handleTogglePin = () => {
  if (windowService.isAvailable) {
    windowService.toggleAlwaysOnTop()
  }
}

const handleMinimize = () => {
  if (windowService.isAvailable) {
    windowService.minimize()
  }
}

const handleToggleMaximize = () => {
  if (windowService.isAvailable) {
    windowService.toggleMaximize()
  }
}

const handleClose = () => {
  emit('close-request')
}

onMounted(() => {
  if (windowService.isAvailable) {
    stopAlwaysOnTopListener.value = windowService.onAlwaysOnTopChanged((flag: boolean) => {
      isAlwaysOnTop.value = flag
    })
    stopMaximizedListener.value = windowService.onMaximizedChanged((flag: boolean) => {
      isMaximized.value = flag
    })
  }
})

onUnmounted(() => {
  stopAlwaysOnTopListener.value?.()
  stopMaximizedListener.value?.()
})
</script>

<style scoped lang="scss">
@use '../styles/variables' as *;

.window-controls {
  position: fixed;
  top: 0;
  right: 0;
  z-index: $z-sticky;
  display: flex;
  align-items: center;
  height: 36px;
  -webkit-app-region: no-drag;
}

.window-controls__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 100%;
  background: transparent;
  border: none;
  color: $text-muted;
  cursor: pointer;
  outline: none;
  transition:
    background-color $transition-fast,
    color $transition-fast;

  &:hover {
    background: rgba(24, 24, 27, 0.06);
    color: $text-primary;
  }
}

.window-controls__btn--pin {
  &.is-active {
    background: $accent-soft;
    color: $text-primary;
  }

  &:hover {
    background: $accent-soft;
    color: $text-primary;
  }
}

.window-controls__btn--close {
  &:hover {
    background: $danger-color;
    color: #ffffff;
  }
}
</style>
