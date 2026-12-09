/**
 * 判断键盘事件是否处于输入法（IME）组合输入阶段。
 * 兼容标准 isComposing、Process 键以及 Chromium/Electron 下的 keyCode 229。
 */
export function isImeComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.key === 'Process' || event.keyCode === 229
}

/**
 * 判断是否为普通回车提交按键（无组合键修饰且非输入法组合态）。
 */
export function isPlainEnterKey(event: KeyboardEvent): boolean {
  if (isImeComposing(event)) return false

  return (
    event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
  )
}

/**
 * 判断是否为普通 Escape 按键（无组合键修饰且非输入法组合态）。
 */
export function isPlainEscapeKey(event: KeyboardEvent): boolean {
  if (isImeComposing(event)) return false

  return (
    event.key === 'Escape' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
  )
}
