import { describe, expect, it, vi } from 'vitest'
import { installTestRuntime } from '../test/factories'
import { useSettingsStore } from './settings'

describe('窗口透明度设置', () => {
  it('默认 100%，加载已保存的透明度并更新为保存结果', async () => {
    const { runtime } = installTestRuntime()
    const repository = runtime.repositories.settings
    const store = useSettingsStore()
    expect(store.settings.windowOpacity).toBe(1)
    vi.mocked(repository.getAll).mockResolvedValue({ ...store.settings, windowOpacity: 0.6 })
    vi.mocked(repository.getAppInfo).mockResolvedValue(store.appInfo)

    await store.hydrate()
    expect(store.settings.windowOpacity).toBe(0.6)

    const save = store.setWindowOpacity(0.654)
    expect(store.pendingWindowOpacity).toBe(0.65)
    expect(repository.setWindowOpacity).toHaveBeenCalledWith(0.65)
    await expect(save).resolves.toBe(true)
    expect(store.settings.windowOpacity).toBe(0.65)
    expect(store.pendingWindowOpacity).toBeNull()
  })

  it('保存失败时保留已保存的透明度并显示提示', async () => {
    const { runtime } = installTestRuntime()
    const store = useSettingsStore()
    vi.mocked(runtime.repositories.settings.setWindowOpacity).mockRejectedValueOnce(new Error())

    await expect(store.setWindowOpacity(0.4)).resolves.toBe(false)
    expect(store.settings.windowOpacity).toBe(1)
    expect(store.pendingWindowOpacity).toBeNull()
    expect(runtime.toast.show).toHaveBeenCalledWith('保存窗口透明度失败，请重试')
  })

  it('较早的保存响应晚到时保留最新设置', async () => {
    const { runtime } = installTestRuntime()
    const store = useSettingsStore()
    const first = Promise.withResolvers<number>()
    vi.mocked(runtime.repositories.settings.setWindowOpacity).mockReturnValueOnce(first.promise)

    const firstSave = store.setWindowOpacity(0.5)
    await store.setWindowOpacity(0.8)
    first.resolve(0.5)
    await firstSave

    expect(store.settings.windowOpacity).toBe(0.8)
    expect(store.pendingWindowOpacity).toBeNull()
  })
})
