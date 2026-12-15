import { ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ThemeMode } from '../../../shared/constants/theme'
import { cacheThemeMode, initializeTheme, readCachedThemeMode, resolveTheme } from './theme'

afterEach(() => {
  vi.unstubAllGlobals()
  delete document.documentElement.dataset.theme
  document.documentElement.style.colorScheme = ''
})

describe('外观主题渲染', () => {
  it('只有跟随系统时才采用系统配色', () => {
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
  })

  it('缓存不可用或与 Electron 首帧配色冲突时使用原生配色', () => {
    localStorage.setItem('lf-todo:theme-mode', 'invalid')
    expect(readCachedThemeMode()).toBe('system')
    cacheThemeMode('light')
    vi.stubGlobal('api', {})
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    expect(readCachedThemeMode()).toBe('system')
    cacheThemeMode('dark')
    expect(readCachedThemeMode()).toBe('dark')
  })

  it('同步设置根元素，响应模式和系统配色变化，卸载后停止更新', () => {
    const media = Object.assign(new EventTarget(), { matches: true })
    const matchMedia = vi.fn(() => media)
    vi.stubGlobal('matchMedia', matchMedia)
    const mode = ref<ThemeMode>('system')
    const stop = initializeTheme(() => mode.value)
    const check = (expected: string) => {
      expect(document.documentElement.dataset.theme).toBe(expected)
      expect(document.documentElement.style.colorScheme).toBe(expected)
    }
    expect(matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)')
    check('dark')
    media.matches = false
    media.dispatchEvent(new Event('change'))
    check('light')
    mode.value = 'dark'
    check('dark')
    media.dispatchEvent(new Event('change'))
    check('dark')
    mode.value = 'system'
    check('light')
    stop()
    media.matches = true
    media.dispatchEvent(new Event('change'))
    mode.value = 'dark'
    check('light')
  })
})
