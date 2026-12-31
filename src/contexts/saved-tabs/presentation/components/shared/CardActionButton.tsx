import type { LucideIcon } from 'lucide-react'
import type { MouseEventHandler, ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Tooltip, TooltipTrigger } from '@/components/ui/tooltip'

import {
  SavedTabsResponsiveLabel,
  SavedTabsResponsiveTooltipContent,
} from './SavedTabsResponsive'

type CardActionButtonProps = {
  icon: LucideIcon
  label: string
  accessibleLabel: string
  tooltip: string
  onClick: MouseEventHandler<HTMLButtonElement>
  dataTour?: string | undefined
  disabled?: boolean
}

/** 見出し行の右端に並ぶ操作ボタンの共通の枠。間隔を全階層で揃える。 */
export const CardActionBar = ({ children }: { children: ReactNode }) => (
  <div className='pointer-events-auto ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5 sm:gap-2'>
    {children}
  </div>
)

export const CardActionButton = ({
  icon: Icon,
  label,
  accessibleLabel,
  tooltip,
  onClick,
  dataTour,
  disabled = false,
}: CardActionButtonProps) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        variant='secondary'
        size='sm'
        onClick={onClick}
        className='flex cursor-pointer items-center gap-1 shadow-none max-sm:px-2'
        aria-label={accessibleLabel}
        data-tour={dataTour}
        disabled={disabled}
      >
        <Icon size={14} />
        <SavedTabsResponsiveLabel>{label}</SavedTabsResponsiveLabel>
      </Button>
    </TooltipTrigger>
    <SavedTabsResponsiveTooltipContent side='top'>
      {tooltip}
    </SavedTabsResponsiveTooltipContent>
  </Tooltip>
)
