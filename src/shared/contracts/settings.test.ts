import { describe, expect, it } from 'vitest'
import { normalizeWindowOpacity } from '../constants/windowOpacity'
import { parseAppSettings, parseSettingsData } from './entities'
import { parseSetThemeModeRequest, parseSetWindowOpacityRequest } from './settings'

const legacySettings = {
  autoLaunch: false,
  closeToTray: true,
  autoCleanup: { enabled: false, days: 7 },
  pomodoro: { focusDurationSeconds: 1500, totalCompletedCount: 0, activeSession: null, history: [] }
}

describe('外观主题契约', () => {
  it('兼容未设置主题的旧版本', () => {
    expect(parseAppSettings(legacySettings).themeMode).toBe('system')
  })

  it.each(['system', 'light', 'dark'])('允许主题 %s', (themeMode) => {
    expect(parseSetThemeModeRequest(themeMode)).toBe(themeMode)
    expect(parseSettingsData({ ...legacySettings, themeMode }).themeMode).toBe(themeMode)
  })

  it.each(['', 'auto', 'DARK', ' light ', 1, false, null, undefined])(
    '拒绝无效主题 %s',
    (themeMode) => {
      expect(() => parseSetThemeModeRequest(themeMode)).toThrow('themeMode')
      if (themeMode !== undefined) {
        expect(() => parseSettingsData({ ...legacySettings, themeMode })).toThrow(
          'settings.themeMode'
        )
      }
    }
  )
})

describe('窗口透明度契约', () => {
  it('旧设置缺少透明度时默认完全不透明，并对有效透明度保留两位小数', () => {
    expect(parseSettingsData(legacySettings).windowOpacity).toBe(1)
    expect(parseSettingsData({ ...legacySettings, windowOpacity: 0.575 }).windowOpacity).toBe(0.58)
    expect(() => parseSettingsData({ ...legacySettings, windowOpacity: null })).toThrow(
      'settings.windowOpacity'
    )
  })

  it('请求允许上下界，规范化函数对超出范围的数值限幅', () => {
    expect(parseSetWindowOpacityRequest(0.4)).toBe(0.4)
    expect(parseSetWindowOpacityRequest(1)).toBe(1)
    expect(parseSetWindowOpacityRequest(0.643)).toBe(0.64)
    expect(normalizeWindowOpacity(0.2)).toBe(0.4)
    expect(normalizeWindowOpacity(1.5)).toBe(1)
  })

  it.each([0.399, 1.001, NaN, Infinity, -Infinity, '0.6', null, undefined])(
    '拒绝无效请求 %s',
    (value) => {
      expect(() => parseSetWindowOpacityRequest(value, 'windowOpacity')).toThrow('windowOpacity')
    }
  )
})
