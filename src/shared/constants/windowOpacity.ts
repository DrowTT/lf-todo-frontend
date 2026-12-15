export const MIN_WINDOW_OPACITY = 0.4
export const MAX_WINDOW_OPACITY = 1
export const DEFAULT_WINDOW_OPACITY = 1

export function normalizeWindowOpacity(value: number): number {
  const clamped = Math.min(MAX_WINDOW_OPACITY, Math.max(MIN_WINDOW_OPACITY, value))
  return Math.round((clamped + Number.EPSILON) * 100) / 100
}
