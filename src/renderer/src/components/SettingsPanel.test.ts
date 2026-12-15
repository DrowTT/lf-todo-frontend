import { flushPromises, mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { installTestRuntime } from '../test/factories'
import SettingsPanel from './SettingsPanel.vue'

it('通用设置中外观主题三选一，切换后保存并同步选中状态', async () => {
  const { pinia, runtime } = installTestRuntime()
  const panel = mount(SettingsPanel, { global: { plugins: [pinia] } })
  try {
    const group = panel.get('.settings-group')
    expect(group.text()).toContain('外观主题')
    const options = group.findAll('.theme-mode__option')
    expect(options.map((option) => option.text())).toEqual(['跟随系统', '浅色', '深色'])
    const chosen = () => group.get<HTMLInputElement>('input[type="radio"]:checked').element.value
    expect(chosen()).toBe('system')
    for (const mode of ['dark', 'light', 'system']) {
      await group.get(`input[value="${mode}"]`).setValue()
      await flushPromises()
      expect(runtime.repositories.settings.setThemeMode).toHaveBeenLastCalledWith(mode)
      expect(chosen()).toBe(mode)
    }
  } finally {
    panel.unmount()
  }
})

it('拖动透明度滑块时只预览，结束拖动后保存，重置后恢复 100%', async () => {
  const { pinia, runtime } = installTestRuntime()
  const repository = runtime.repositories.settings
  const panel = mount(SettingsPanel, { global: { plugins: [pinia] } })

  try {
    const slider = panel.get<HTMLInputElement>('#window-opacity')
    expect(slider.attributes()).toMatchObject({ min: '40', max: '100', step: '1' })
    expect(slider.element.value).toBe('100')
    expect(panel.find('.window-opacity__reset').exists()).toBe(false)

    slider.element.value = '62'
    await slider.trigger('input')
    expect(panel.get('.window-opacity__value').text()).toBe('62%')
    expect(repository.previewWindowOpacity).toHaveBeenCalledWith(0.62)
    expect(repository.setWindowOpacity).not.toHaveBeenCalled()

    await slider.trigger('change')
    await flushPromises()
    expect(repository.setWindowOpacity).toHaveBeenCalledExactlyOnceWith(0.62)

    await panel.get('.window-opacity__reset').trigger('click')
    await flushPromises()
    expect(repository.setWindowOpacity).toHaveBeenLastCalledWith(1)
    expect(slider.element.value).toBe('100')
    expect(panel.find('.window-opacity__reset').exists()).toBe(false)
  } finally {
    panel.unmount()
  }
})
