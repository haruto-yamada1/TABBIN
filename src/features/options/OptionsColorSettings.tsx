import { Check, RotateCcw } from 'lucide-react'
import { useCallback, useMemo } from 'react'

import { useTheme } from '@/components/ThemeProvider'
import { Button } from '@/components/ui/button'
import { colorOptions } from '@/constants/colorOptions'
import {
  colorPresets,
  isColorPresetActive,
  resolveColorPresetPreview,
} from '@/constants/colorPresets'
import type { ColorPreset, ColorPreview } from '@/constants/colorPresets'
import { getDefaultColor } from '@/constants/defaultColors'
import type { UserSettings } from '@/contexts/settings/public-api'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { OptionsColorPickerRow } from '@/features/options/OptionsColorPickerRow'

const createThemeColorChangeHandler =
  (
    key: keyof NonNullable<UserSettings['colors']>,
    handleColorChange: (
      key: keyof NonNullable<UserSettings['colors']>,
      value: string,
    ) => void,
  ) =>
  (event: React.ChangeEvent<HTMLInputElement>) => {
    handleColorChange(key, event.target.value)
  }

type PresetButtonProps = {
  isActive: boolean
  onApplyPreset: (preset: ColorPreset) => Promise<boolean>
  preset: ColorPreset
  preview: ColorPreview
}

const PresetButton = ({
  isActive,
  onApplyPreset,
  preset,
  preview,
}: PresetButtonProps) => {
  const { t } = useI18n()
  const backgroundStyle = useMemo(
    () => ({ backgroundColor: preview.background }),
    [preview.background],
  )
  const foregroundStyle = useMemo(
    () => ({ backgroundColor: preview.foreground }),
    [preview.foreground],
  )
  const primaryStyle = useMemo(
    () => ({ backgroundColor: preview.primary }),
    [preview.primary],
  )
  const handleClick = useCallback(() => {
    void onApplyPreset(preset)
  }, [onApplyPreset, preset])

  return (
    <Button
      type='button'
      variant={isActive ? 'default' : 'outline'}
      aria-pressed={isActive}
      onClick={handleClick}
      className='flex min-w-0 flex-1 basis-40 cursor-pointer items-center justify-start gap-2 whitespace-normal'
    >
      <span
        aria-hidden='true'
        className='flex size-5 shrink-0 overflow-hidden rounded border border-current'
      >
        <span className='flex flex-1 flex-col'>
          <span className='flex-1' style={backgroundStyle} />
          <span className='flex-1' style={foregroundStyle} />
        </span>
        <span className='w-1/2' style={primaryStyle} />
      </span>
      <span className='min-w-0 flex-1 text-left break-words'>
        {t(preset.labelKey)}
      </span>
      {isActive && <Check aria-hidden='true' className='size-4 shrink-0' />}
    </Button>
  )
}

type OptionsColorSettingsProps = {
  colors: UserSettings['colors']
  onApplyPreset: (preset: ColorPreset) => Promise<boolean>
  onColorChange: (
    key: keyof NonNullable<UserSettings['colors']>,
    value: string,
  ) => Promise<boolean>
  onResetColors: () => Promise<boolean>
  sectionId: string
}

/**
 * 色カスタマイズ設定カード (issue #1127 で OptionsRoute から分離)。
 * 目次からのアンカー先として sectionId を受け取る。
 */
export const OptionsColorSettings = ({
  colors,
  onApplyPreset,
  onColorChange,
  onResetColors,
  sectionId,
}: OptionsColorSettingsProps) => {
  const { t } = useI18n()
  const { theme } = useTheme()
  const isDarkTheme =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches)

  return (
    <div
      id={sectionId}
      className='mb-6 min-w-0 scroll-mt-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5'
    >
      <div className='mb-4 flex flex-wrap items-center justify-between gap-2'>
        <h2 className='min-w-0 text-xl font-semibold break-words text-foreground'>
          {t('options.previewColorCustomization')}
        </h2>
        <Button
          variant='outline'
          size='sm'
          // eslint-disable-next-line typescript/no-misused-promises
          onClick={onResetColors}
          className='flex shrink-0 cursor-pointer items-center gap-1 whitespace-normal'
        >
          <RotateCcw size={16} />
          {t('common.reset')}
        </Button>
      </div>

      <fieldset className='mb-4 min-w-0'>
        <legend className='mb-3 text-sm font-medium text-foreground'>
          {t('options.color.presetTitle')}
        </legend>
        <div className='flex flex-wrap gap-3'>
          {colorPresets.map((preset) => (
            <PresetButton
              key={preset.id}
              isActive={isColorPresetActive(preset, colors, theme)}
              onApplyPreset={onApplyPreset}
              preset={preset}
              preview={resolveColorPresetPreview(preset, isDarkTheme)}
            />
          ))}
        </div>
      </fieldset>

      <details
        aria-label={t('options.color.advancedSettings')}
        className='min-w-0 rounded-md border border-border'
      >
        <summary className='cursor-pointer rounded-md px-4 py-3 text-sm font-medium text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'>
          {t('options.color.advancedSettings')}
        </summary>
        <div className='grid min-w-0 grid-cols-1 gap-4 border-t border-border p-4 md:grid-cols-2'>
          {colorOptions.map(({ key, labelKey }) => {
            const changeHandler = createThemeColorChangeHandler(
              key,
              // eslint-disable-next-line typescript/no-misused-promises
              onColorChange,
            )

            return (
              <OptionsColorPickerRow
                key={key}
                colorKey={key}
                // `||` needed: color could be empty string
                // eslint-disable-next-line typescript/prefer-nullish-coalescing
                color={colors?.[key] || getDefaultColor(key)}
                label={t(labelKey)}
                onChange={changeHandler}
              />
            )
          })}
        </div>
      </details>
    </div>
  )
}
