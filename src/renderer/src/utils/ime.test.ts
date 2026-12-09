import { describe, expect, it } from 'vitest'
import { isImeComposing, isPlainEnterKey, isPlainEscapeKey } from './ime'

function createKeyEvent(
  key: string,
  options: {
    isComposing?: boolean
    keyCode?: number
    shiftKey?: boolean
    ctrlKey?: boolean
    altKey?: boolean
    metaKey?: boolean
  } = {}
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    isComposing: options.isComposing ?? false,
    shiftKey: options.shiftKey ?? false,
    ctrlKey: options.ctrlKey ?? false,
    altKey: options.altKey ?? false,
    metaKey: options.metaKey ?? false
  })

  if (options.keyCode !== undefined) {
    Object.defineProperty(event, 'keyCode', { value: options.keyCode })
  }

  return event
}

describe('ime 键盘事件检测', () => {
  it('能够识别标准 isComposing、Process 键与 keyCode 229', () => {
    expect(isImeComposing(createKeyEvent('Enter', { isComposing: true }))).toBe(true)
    expect(isImeComposing(createKeyEvent('Process'))).toBe(true)
    expect(isImeComposing(createKeyEvent('Enter', { keyCode: 229 }))).toBe(true)
    expect(isImeComposing(createKeyEvent('Enter'))).toBe(false)
  })

  it('中文输入法组合态下按回车不触发普通回车提交', () => {
    expect(isPlainEnterKey(createKeyEvent('Enter', { isComposing: true }))).toBe(false)
    expect(isPlainEnterKey(createKeyEvent('Enter', { keyCode: 229 }))).toBe(false)
    expect(isPlainEnterKey(createKeyEvent('Process'))).toBe(false)
    expect(isPlainEnterKey(createKeyEvent('Enter', { shiftKey: true }))).toBe(false)
    expect(isPlainEnterKey(createKeyEvent('Enter', { metaKey: true }))).toBe(false)
    expect(isPlainEnterKey(createKeyEvent('Enter'))).toBe(true)
  })

  it('中文输入法组合态下按 Escape 不触发取消编辑或关闭', () => {
    expect(isPlainEscapeKey(createKeyEvent('Escape', { isComposing: true }))).toBe(false)
    expect(isPlainEscapeKey(createKeyEvent('Escape', { keyCode: 229 }))).toBe(false)
    expect(isPlainEscapeKey(createKeyEvent('Escape'))).toBe(true)
  })
})
