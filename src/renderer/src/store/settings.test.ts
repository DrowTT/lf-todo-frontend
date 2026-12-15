import { describe, expect, it, vi } from 'vitest'
import { installTestRuntime } from '../test/factories'
import { readCachedThemeMode } from '../utils/theme'
import { useSettingsStore } from './settings'

describe('外观主题设置', () => {
  it('从持久化设置恢复主题，切换时立即预览，成功后才写入缓存', async () => {
    const { runtime } = installTestRuntime()
    const repository = runtime.repositories.settings
    const store = useSettingsStore()
    expect(store.themeMode).toBe('system')
    vi.mocked(repository.getAll).mockResolvedValue({ ...store.settings, themeMode: 'light' })
    vi.mocked(repository.getAppInfo).mockResolvedValue(store.appInfo)
    await store.hydrate()
    expect(store.themeMode).toBe('light')

    const save = store.setThemeMode('dark')
    expect(store.themeMode).toBe('dark')
    expect(readCachedThemeMode()).toBe('light')
    await expect(save).resolves.toBe(true)
    expect(repository.setThemeMode).toHaveBeenCalledExactlyOnceWith('dark')
    expect(store.settings.themeMode).toBe('dark')
    expect(readCachedThemeMode()).toBe('dark')
  })

  it('保存失败时恢复已保存的主题并提示', async () => {
    const { runtime } = installTestRuntime()
    const store = useSettingsStore()
    await store.setThemeMode('dark')
    vi.mocked(runtime.repositories.settings.setThemeMode).mockRejectedValueOnce(new Error())
    await expect(store.setThemeMode('light')).resolves.toBe(false)
    expect(store.themeMode).toBe('dark')
    expect(readCachedThemeMode()).toBe('dark')
    expect(runtime.toast.show).toHaveBeenCalledWith('保存外观主题失败，请重试')
  })

  it('较早的保存响应不能覆盖最后一次选择', async () => {
    const { runtime } = installTestRuntime()
    const store = useSettingsStore()
    const first = Promise.withResolvers<'light'>()
    vi.mocked(runtime.repositories.settings.setThemeMode).mockReturnValueOnce(first.promise)
    const save = store.setThemeMode('light')
    await store.setThemeMode('dark')
    first.resolve('light')
    await save
    expect(store.themeMode).toBe('dark')
    expect(readCachedThemeMode()).toBe('dark')
  })

  it('加载设置期间收到的窗口同步消息优先于之前的快照', async () => {
    const { runtime } = installTestRuntime()
    const repository = runtime.repositories.settings
    const store = useSettingsStore()
    vi.mocked(repository.getAll).mockResolvedValue({ ...store.settings, themeMode: 'light' })
    vi.mocked(repository.getAppInfo).mockResolvedValue(store.appInfo)
    const load = store.load()
    const [notify] = vi.mocked(repository.onThemeModeChanged).mock.calls[0]
    notify('dark')
    await load
    expect(store.themeMode).toBe('dark')
    expect(readCachedThemeMode()).toBe('dark')
  })

  it('快速添加窗口无需加载全部设置就能接收主题，销毁后取消订阅', () => {
    const { runtime } = installTestRuntime()
    const subscribe = vi.mocked(runtime.repositories.settings.onThemeModeChanged)
    const store = useSettingsStore()
    const [notify] = subscribe.mock.calls[0]
    notify('dark')
    expect(store.themeMode).toBe('dark')
    expect(readCachedThemeMode()).toBe('dark')
    expect(runtime.repositories.settings.getAll).not.toHaveBeenCalled()
    store.$dispose()
    expect(subscribe.mock.results[0].value).toHaveBeenCalledOnce()
  })
})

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
