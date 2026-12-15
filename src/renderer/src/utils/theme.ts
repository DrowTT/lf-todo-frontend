import { watch } from 'vue'
import { DEFAULT_THEME_MODE, isThemeMode, type ThemeMode } from '../../../shared/constants/theme'

const THEME_KEY = 'lf-todo:theme-mode'
const DARK_QUERY = '(prefers-color-scheme: dark)'

export function readCachedThemeMode(): ThemeMode {
  try {
    const mode = localStorage.getItem(THEME_KEY)
    if (!isThemeMode(mode)) return DEFAULT_THEME_MODE

    // Electron 在创建窗口前已设置原生主题，过期缓存不能覆盖首帧的实际配色。
    if (
      window.api &&
      mode !== 'system' &&
      window.matchMedia(DARK_QUERY).matches !== (mode === 'dark')
    ) {
      return DEFAULT_THEME_MODE
    }
    return mode
  } catch {
    return DEFAULT_THEME_MODE
  }
}

export function cacheThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode)
  } catch {
    // 缓存不可用时仍以主进程保存的设置为准。
  }
}

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): 'light' | 'dark' {
  if (mode !== 'system') return mode
  return prefersDark ? 'dark' : 'light'
}

export function initializeTheme(getMode: () => ThemeMode): () => void {
  const media = window.matchMedia(DARK_QUERY)
  const applyTheme = () => {
    const resolved = resolveTheme(getMode(), media.matches)
    const root = document.documentElement
    if (root.dataset.theme === resolved && root.style.colorScheme === resolved) return

    const switching = !!root.dataset.theme
    if (switching) root.dataset.themeSwitching = ''
    root.dataset.theme = resolved
    root.style.colorScheme = resolved
    if (switching) {
      // 先让纸页、弧角和控件同时换色，再恢复交互过渡。
      void root.offsetWidth
      delete root.dataset.themeSwitching
    }
  }

  const stop = watch(getMode, applyTheme, { immediate: true, flush: 'sync' })
  media.addEventListener('change', applyTheme)
  return () => {
    stop()
    media.removeEventListener('change', applyTheme)
  }
}
