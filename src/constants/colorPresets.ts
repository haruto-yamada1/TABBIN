import type { colorOptions } from '@/constants/colorOptions'

/**
 * 配色プリセット。
 * 既存の colorOptions.ts と同じ全キーを型で網羅する。
 */
export type ColorPresetKey = (typeof colorOptions)[number]['key']
export type ColorPalette = Record<ColorPresetKey, string>

export type ColorPresetId = 'standard' | 'dark-vivid' | 'high-contrast'

export type ColorPreview = {
  readonly background: string
  readonly foreground: string
  readonly primary: string
}

export type ColorPreset = {
  readonly id: ColorPresetId
  readonly labelKey: string
  readonly colors: ColorPalette | null
  readonly preview: ColorPreview
  readonly previewDark?: ColorPreview
}

const createPreview = (
  colors: Pick<ColorPalette, 'background' | 'foreground' | 'primary'>,
): ColorPreview => ({
  background: colors.background,
  foreground: colors.foreground,
  primary: colors.primary,
})

export const DARK_VIVID_COLORS: ColorPalette = {
  background: '#0F172A',
  foreground: '#F8FAFC',
  card: '#1E293B',
  'card-foreground': '#F8FAFC',
  popover: '#1E293B',
  'popover-foreground': '#F8FAFC',
  primary: '#7DD3FC',
  'primary-foreground': '#0F172A',
  secondary: '#334155',
  'secondary-foreground': '#F8FAFC',
  muted: '#334155',
  'muted-foreground': '#CBD5E1',
  accent: '#334155',
  'accent-foreground': '#F8FAFC',
  destructive: '#FCA5A5',
  'destructive-foreground': '#0F172A',
  border: '#64748B',
  input: '#64748B',
  ring: '#7DD3FC',
  'chart-1': '#7DD3FC',
  'chart-2': '#34D399',
  'chart-3': '#FBBF24',
  'chart-4': '#F87171',
  'chart-5': '#C084FC',
  sidebar: '#0B1220',
  'sidebar-foreground': '#F8FAFC',
  'sidebar-primary': '#7DD3FC',
  'sidebar-primary-foreground': '#0F172A',
  'sidebar-accent': '#334155',
  'sidebar-accent-foreground': '#F8FAFC',
  'sidebar-border': '#64748B',
  'sidebar-ring': '#7DD3FC',
}

export const HIGH_CONTRAST_COLORS: ColorPalette = {
  background: '#FFFFFF',
  foreground: '#000000',
  card: '#FFFFFF',
  'card-foreground': '#000000',
  popover: '#FFFFFF',
  'popover-foreground': '#000000',
  primary: '#003399',
  'primary-foreground': '#FFFFFF',
  secondary: '#F2F2F2',
  'secondary-foreground': '#000000',
  muted: '#F2F2F2',
  'muted-foreground': '#333333',
  accent: '#E6E6E6',
  'accent-foreground': '#000000',
  destructive: '#B00000',
  'destructive-foreground': '#FFFFFF',
  border: '#000000',
  input: '#000000',
  ring: '#003399',
  'chart-1': '#003399',
  'chart-2': '#B00000',
  'chart-3': '#006600',
  'chart-4': '#8A5A00',
  'chart-5': '#6A1B9A',
  sidebar: '#FFFFFF',
  'sidebar-foreground': '#000000',
  'sidebar-primary': '#003399',
  'sidebar-primary-foreground': '#FFFFFF',
  'sidebar-accent': '#E6E6E6',
  'sidebar-accent-foreground': '#000000',
  'sidebar-border': '#000000',
  'sidebar-ring': '#003399',
}

const STANDARD_PRESET: ColorPreset = {
  id: 'standard',
  labelKey: 'options.color.presetStandard',
  colors: null,
  preview: {
    background: '#FFFFFF',
    foreground: '#09090B',
    primary: '#0EA5E9',
  },
  // global.css の .dark を代表する配色。標準はシステムテーマに追従する。
  previewDark: {
    background: '#0A0A0A',
    foreground: '#FAFAFA',
    primary: '#FAFAFA',
  },
}

const DARK_VIVID_PRESET: ColorPreset = {
  id: 'dark-vivid',
  labelKey: 'options.color.presetDarkVivid',
  colors: DARK_VIVID_COLORS,
  preview: createPreview(DARK_VIVID_COLORS),
}

const HIGH_CONTRAST_PRESET: ColorPreset = {
  id: 'high-contrast',
  labelKey: 'options.color.presetHighContrast',
  colors: HIGH_CONTRAST_COLORS,
  preview: createPreview(HIGH_CONTRAST_COLORS),
}

export const colorPresets = [
  STANDARD_PRESET,
  DARK_VIVID_PRESET,
  HIGH_CONTRAST_PRESET,
] as const

export const resolveColorPresetPreview = (
  preset: ColorPreset,
  prefersDark: boolean,
): ColorPreview =>
  prefersDark ? (preset.previewDark ?? preset.preview) : preset.preview

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i

const normalizeComparableColor = (value: string): string =>
  HEX_COLOR_PATTERN.test(value) ? value.toLowerCase() : value

export const isColorPresetActive = (
  preset: ColorPreset,
  colors: Record<string, string> | undefined,
  theme: string,
): boolean => {
  if (preset.colors === null) {
    return Object.keys(colors ?? {}).length === 0
  }
  if (theme !== 'user') {
    return false
  }
  const currentColors = colors ?? {}
  const presetEntries = Object.entries(preset.colors)
  return (
    Object.keys(currentColors).length === presetEntries.length &&
    presetEntries.every(([key, value]) => {
      const currentValue = currentColors[key]
      return (
        currentValue !== undefined &&
        normalizeComparableColor(currentValue) ===
          normalizeComparableColor(value)
      )
    })
  )
}
