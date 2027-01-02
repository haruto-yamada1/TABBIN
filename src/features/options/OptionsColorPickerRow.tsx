import { useCallback, useState } from 'react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { UserSettings } from '@/contexts/settings/public-api'
import { useI18n } from '@/features/i18n/context/I18nProvider'

// 色の選択欄 (type="color") がそのまま扱える形式。
const COMPLETE_HEX_COLOR = /^#[\da-f]{6}$/iu

type OptionsColorPickerRowProps = {
  colorKey: keyof NonNullable<UserSettings['colors']>
  color: string
  label: string
  onColorChange: (
    key: keyof NonNullable<UserSettings['colors']>,
    value: string,
  ) => Promise<boolean>
}

export const OptionsColorPickerRow = ({
  colorKey,
  color,
  label,
  onColorChange,
}: OptionsColorPickerRowProps) => {
  const { t } = useI18n()
  // 入力中の文字。保存を待って欄を書き換えると、文字が抜けてカーソルが末尾へ飛ぶ。
  const [draft, setDraft] = useState<string | null>(null)
  const isIncomplete = draft !== null && !COMPLETE_HEX_COLOR.test(draft.trim())

  const handlePickerChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      void onColorChange(colorKey, event.target.value)
    },
    [colorKey, onColorChange],
  )

  const handleHexChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target
      setDraft(value)
      const colorCode = value.trim()
      if (COMPLETE_HEX_COLOR.test(colorCode)) {
        void onColorChange(colorKey, colorCode)
      }
    },
    [colorKey, onColorChange],
  )

  const handleHexBlur = useCallback(() => {
    setDraft(null)
  }, [])

  return (
    <div className='flex min-w-0 flex-col'>
      <Label
        htmlFor={`${colorKey}-picker`}
        className='mb-2 block break-all whitespace-normal text-foreground'
      >
        {label}
      </Label>
      <div className='flex min-w-0 items-center gap-x-4'>
        <input
          aria-label={`${label} ${t('options.color.pickerLabel')}`}
          data-testid={`color-picker-${colorKey}`}
          id={`${colorKey}-picker`}
          type='color'
          value={color}
          onChange={handlePickerChange}
          className='size-8 shrink-0 cursor-pointer border-0 p-0'
        />
        <div className='min-w-0 flex-1'>
          <Input
            aria-invalid={isIncomplete}
            aria-label={`${label} ${t('options.color.hexLabel')}`}
            id={`${colorKey}-hex`}
            type='text'
            value={draft ?? color}
            onChange={handleHexChange}
            onBlur={handleHexBlur}
            className='w-full min-w-0 bg-background text-foreground'
            placeholder={t('options.color.hexPlaceholder')}
          />
        </div>
      </div>
    </div>
  )
}
