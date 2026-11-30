import { Folder, Globe } from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'

import { KeyboardShortcutKeys } from '@/components/KeyboardShortcutKeys'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import type { ViewMode } from '@/contexts/saved-tabs/presentation/types/mode'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts'
import { getAriaShortcut } from '@/lib/keyboardShortcuts'

type ViewModeToggleProps = {
  currentMode: ViewMode
  onChange: (mode: ViewMode) => void
}

const isKnownViewMode = (mode: unknown): mode is ViewMode =>
  mode === 'domain' || mode === 'custom'

const ViewModeSelectItem = ({
  value,
  icon: Icon,
  label,
}: {
  value: string
  icon: ComponentType<{ size: number }>
  label: string
}) => (
  <SelectItem value={value}>
    <div className='flex items-center gap-2'>
      <Icon size={16} />
      <span>{label}</span>
    </div>
  </SelectItem>
)

export const ViewModeToggle = ({
  currentMode,
  onChange,
}: ViewModeToggleProps) => {
  const { t } = useI18n()
  useKeyboardShortcuts([
    [
      'switchMode',
      () => {
        onChange(currentMode === 'domain' ? 'custom' : 'domain')
      },
    ],
  ])
  let selectedValue: ReactNode
  if (!isKnownViewMode(currentMode)) {
    selectedValue = t('savedTabs.viewMode.placeholder')
  } else if (currentMode === 'domain') {
    selectedValue = (
      <div className='flex items-center gap-2'>
        <Globe size={16} />
        <span>{t('savedTabs.viewMode.domain')}</span>
      </div>
    )
  } else {
    selectedValue = (
      <div className='flex items-center gap-2'>
        <Folder size={16} />
        <span>{t('savedTabs.viewMode.custom')}</span>
      </div>
    )
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div>
          <Select value={currentMode} onValueChange={onChange}>
            <SelectTrigger
              data-tour='academy-view-mode'
              data-mode={currentMode}
              aria-label={t('savedTabs.viewMode.tooltip')}
              aria-keyshortcuts={getAriaShortcut('switchMode')}
              className='flex h-9 items-center gap-2'
            >
              <SelectValue
                placeholder={t('savedTabs.viewMode.selectPlaceholder')}
              >
                {selectedValue}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <ViewModeSelectItem
                value='domain'
                icon={Globe}
                label={t('savedTabs.viewMode.domain')}
              />
              <ViewModeSelectItem
                value='custom'
                icon={Folder}
                label={t('savedTabs.viewMode.custom')}
              />
            </SelectContent>
          </Select>
        </div>
      </TooltipTrigger>
      <TooltipContent side='top' className='flex items-center gap-2'>
        {t('savedTabs.viewMode.tooltip')}
        <KeyboardShortcutKeys shortcut='switchMode' />
      </TooltipContent>
    </Tooltip>
  )
}
