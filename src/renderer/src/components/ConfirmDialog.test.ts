import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { expect, it } from 'vitest'
import ConfirmDialog from './ConfirmDialog.vue'

it('取消按钮保留原生回车和空格行为，弹窗自身的回车和 Esc 仍然有效', async () => {
  const dialog = mount(ConfirmDialog, {
    props: { visible: false, message: '确认删除分类吗？' }
  })
  try {
    await dialog.setProps({ visible: true })
    await nextTick()
    const content = document.querySelector<HTMLElement>('.dialog-content')!
    expect(document.activeElement).toBe(content)
    const press = (element: HTMLElement, key: string) =>
      element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    const cancel = content.querySelector<HTMLButtonElement>('.dialog-btn--cancel')!
    cancel.focus()
    expect(press(cancel, 'Enter')).toBe(true)
    expect(press(cancel, ' ')).toBe(true)
    expect(dialog.emitted('confirm')).toBeUndefined()
    // jsdom 不会自动把按键转换成按钮点击。
    cancel.click()
    expect(dialog.emitted('cancel')).toHaveLength(1)
    press(cancel, 'Escape')
    expect(dialog.emitted('cancel')).toHaveLength(2)
    const confirm = content.querySelector<HTMLButtonElement>('.dialog-btn--confirm')!
    expect(press(confirm, 'Enter')).toBe(true)
    confirm.click()
    expect(dialog.emitted('confirm')).toHaveLength(1)
    press(content, 'Enter')
    expect(dialog.emitted('confirm')).toHaveLength(2)
  } finally {
    dialog.unmount()
  }
})
