import type { ReactNode } from 'react'

import { KeyboardShortcutKeys } from '@/components/KeyboardShortcutKeys'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { getAriaShortcut } from '@/lib/keyboardShortcuts'
import type { KeyboardShortcutId } from '@/lib/keyboardShortcuts'

type SavedTabsChatHeaderTooltipButtonProps = {
  ariaLabel: string
  children: ReactNode
  dataState?: 'copied' | 'idle'
  disabled?: boolean
  onClick: () => void
  shortcut?: KeyboardShortcutId | undefined
  tooltipText: string
}

export const SavedTabsChatHeaderTooltipButton = ({
  ariaLabel,
  children,
  dataState,
  disabled,
  onClick,
  shortcut,
  tooltipText,
}: SavedTabsChatHeaderTooltipButtonProps) => (
  <TooltipProvider delayDuration={0}>
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          aria-label={ariaLabel}
          aria-keyshortcuts={shortcut ? getAriaShortcut(shortcut) : undefined}
          data-state={dataState}
          disabled={disabled}
          onClick={onClick}
          size='icon'
          type='button'
          variant='ghost'
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side='bottom' className='flex items-center gap-2'>
        {tooltipText}
        {shortcut && <KeyboardShortcutKeys shortcut={shortcut} />}
      </TooltipContent>
    </Tooltip>
  </TooltipProvider>
)
