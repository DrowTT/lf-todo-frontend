import type { Directive, DirectiveBinding } from 'vue'
import { hideTooltip, showTooltip, updateTooltipText } from '../composables/useTooltip'

type TooltipValue = string | null | undefined

interface TooltipElement extends HTMLElement {
  __tooltipText__?: string
  __tooltipCleanup__?: () => void
}

function normalizeTooltipText(value: TooltipValue): string {
  return typeof value === 'string' ? value.trim() : ''
}

function syncAriaLabel(el: HTMLElement, text: string): void {
  if (text && !el.hasAttribute('aria-label')) {
    el.setAttribute('aria-label', text)
  }
}

export const tooltipDirective: Directive<TooltipElement, TooltipValue> = {
  mounted(el: TooltipElement, binding: DirectiveBinding<TooltipValue>) {
    el.__tooltipText__ = normalizeTooltipText(binding.value)
    syncAriaLabel(el, el.__tooltipText__)

    const onEnter = () => {
      const text = el.__tooltipText__
      if (!text) return
      showTooltip(el, text)
    }

    const onLeave = () => {
      hideTooltip(el)
    }

    const onDown = () => {
      hideTooltip(el)
    }

    el.addEventListener('mouseenter', onEnter)
    el.addEventListener('mouseleave', onLeave)
    el.addEventListener('mousedown', onDown)
    el.addEventListener('blur', onLeave)

    el.__tooltipCleanup__ = () => {
      el.removeEventListener('mouseenter', onEnter)
      el.removeEventListener('mouseleave', onLeave)
      el.removeEventListener('mousedown', onDown)
      el.removeEventListener('blur', onLeave)
      hideTooltip(el)
    }
  },

  updated(el: TooltipElement, binding: DirectiveBinding<TooltipValue>) {
    const nextText = normalizeTooltipText(binding.value)
    el.__tooltipText__ = nextText
    updateTooltipText(el, nextText)
  },

  unmounted(el: TooltipElement) {
    el.__tooltipCleanup__?.()
    delete el.__tooltipCleanup__
    delete el.__tooltipText__
  }
}
