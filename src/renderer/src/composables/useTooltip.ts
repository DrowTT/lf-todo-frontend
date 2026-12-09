import { ref } from 'vue'

interface TooltipState {
  visible: boolean
  text: string
  target: HTMLElement | null
}

const SHOW_DELAY_MS = 180
const WARM_WINDOW_MS = 320

const state = ref<TooltipState>({
  visible: false,
  text: '',
  target: null
})

let showTimer: ReturnType<typeof setTimeout> | null = null
let lastHideAt = 0

function clearShowTimer(): void {
  if (!showTimer) return
  clearTimeout(showTimer)
  showTimer = null
}

export function showTooltip(target: HTMLElement, text: string): void {
  const trimmed = text.trim()
  if (!trimmed) {
    hideTooltip(target)
    return
  }

  clearShowTimer()

  // 刚从一个按钮滑到相邻按钮时 0ms 即时切换，获得原生级连贯手感
  const isWarm = state.value.visible || Date.now() - lastHideAt < WARM_WINDOW_MS
  if (isWarm) {
    state.value = {
      visible: true,
      text: trimmed,
      target
    }
    return
  }

  showTimer = setTimeout(() => {
    showTimer = null
    if (!target.isConnected) return
    state.value = {
      visible: true,
      text: trimmed,
      target
    }
  }, SHOW_DELAY_MS)
}

export function updateTooltipText(target: HTMLElement, text: string): void {
  if (state.value.target !== target) return
  const trimmed = text.trim()
  if (!trimmed) {
    hideTooltip(target)
    return
  }
  state.value = {
    ...state.value,
    text: trimmed
  }
}

export function hideTooltip(target?: HTMLElement): void {
  clearShowTimer()

  if (target && state.value.target && state.value.target !== target) {
    return
  }

  if (state.value.visible) {
    lastHideAt = Date.now()
  }

  state.value = {
    visible: false,
    text: '',
    target: null
  }
}

export function useTooltipState() {
  return state
}
