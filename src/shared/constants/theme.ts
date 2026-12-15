export const THEME_MODE_VALUES = ['system', 'light', 'dark'] as const
export type ThemeMode = (typeof THEME_MODE_VALUES)[number]
export const DEFAULT_THEME_MODE: ThemeMode = 'system'

export function isThemeMode(value: unknown): value is ThemeMode {
  return THEME_MODE_VALUES.some((mode) => mode === value)
}
