import { Keyboard } from 'lucide-react'
import { useState } from 'react'

import { KeyboardShortcutKeys } from '@/components/KeyboardShortcutKeys'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useI18nText } from '@/features/i18n/lib/useI18nText'
import type { SidebarItemId } from '@/features/navigation/lib/pageNavigation'
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts'
import { getAriaShortcut, keyboardShortcuts } from '@/lib/keyboardShortcuts'
import type { KeyboardShortcutId } from '@/lib/keyboardShortcuts'

export type ShortcutPage = SidebarItemId | 'review'

const pageLabels: Record<ShortcutPage, string> = {
  'saved-tabs-domain': 'savedTabs.viewMode.domain',
  'saved-tabs-custom': 'savedTabs.viewMode.custom',
  'open-tabs': 'sidebar.openTabs',
  'ai-chat': 'sidebar.chat',
  academy: 'sidebar.academy',
  analytics: 'sidebar.analytics',
  options: 'sidebar.options',
  'periodic-execution': 'sidebar.periodicExecution',
  review: 'reviewReminder.listTitle',
}

const commonShortcuts: readonly KeyboardShortcutId[] = ['help', 'toggleSidebar']
const savedTabsShortcuts: readonly KeyboardShortcutId[] = [
  'savedTabsSearch',
  'switchMode',
  'top',
  'bottom',
  'exitSelection',
]
const pageShortcuts: Partial<
  Record<ShortcutPage, readonly KeyboardShortcutId[]>
> = {
  'saved-tabs-domain': [
    'manageCategories',
    'previousParent',
    'nextParent',
    'previousChild',
    'nextChild',
    'previousDomain',
    'nextDomain',
    ...savedTabsShortcuts,
  ],
  'saved-tabs-custom': [
    'addProject',
    'previousProject',
    'nextProject',
    ...savedTabsShortcuts,
  ],
  'ai-chat': ['newConversation', 'chatHistory'],
  options: ['settingsContents'],
  review: ['reviewSearch'],
}

export const KeyboardShortcutsHelp = ({
  compact,
  page,
}: {
  compact: boolean
  page: ShortcutPage
}) => {
  const t = useI18nText()
  const [open, setOpen] = useState(false)
  const title = t('shortcuts.title')
  useKeyboardShortcuts([
    [
      'help',
      () => {
        setOpen(true)
      },
    ],
  ])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <Button
              type='button'
              variant='ghost'
              size={compact ? 'icon' : 'default'}
              className={
                compact
                  ? 'size-11'
                  : 'h-auto min-h-11 w-full justify-start gap-2 rounded-lg px-3 text-left text-sm whitespace-normal'
              }
              aria-label={title}
              aria-keyshortcuts={getAriaShortcut('help')}
            >
              <Keyboard aria-hidden='true' className='size-5 shrink-0' />
              {compact ? null : (
                <span className='min-w-0 text-balance'>{title}</span>
              )}
            </Button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent side='right' className='flex items-center gap-2'>
          {title}
          <KeyboardShortcutKeys shortcut='help' />
        </TooltipContent>
      </Tooltip>
      <DialogContent className='z-[70] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-xl'>
        <DialogHeader className='pr-6'>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className='text-foreground'>
            {t('shortcuts.description', undefined, {
              page: t(pageLabels[page]),
            })}
          </DialogDescription>
        </DialogHeader>
        <dl className='divide-y divide-border border-y border-border'>
          {[...(pageShortcuts[page] ?? []), ...commonShortcuts].map((id) => (
            <div
              key={id}
              className='flex items-center justify-between gap-3 py-2'
            >
              <dt className='text-sm'>{t(keyboardShortcuts[id].label)}</dt>
              <dd>
                <KeyboardShortcutKeys shortcut={id} />
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}
