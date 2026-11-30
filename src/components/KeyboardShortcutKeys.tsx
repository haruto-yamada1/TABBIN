import { getShortcutKeys } from '@/lib/keyboardShortcuts'
import type { KeyboardShortcutId } from '@/lib/keyboardShortcuts'

export const KeyboardShortcutKeys = ({
  shortcut,
}: {
  shortcut: KeyboardShortcutId
}) => (
  <span className='inline-flex shrink-0 items-center gap-1'>
    {getShortcutKeys(shortcut).map((key) => (
      <kbd
        key={key}
        className='rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-xs whitespace-nowrap text-foreground'
      >
        {key}
      </kbd>
    ))}
  </span>
)
