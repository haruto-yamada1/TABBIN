import { useEffect, useEffectEvent, useRef } from 'react'

import { matchesKeyboardShortcut } from '@/lib/keyboardShortcuts'
import type { KeyboardShortcutId } from '@/lib/keyboardShortcuts'

type ShortcutBinding = readonly [
  id: KeyboardShortcutId,
  run: (() => void) | undefined,
]

export const useKeyboardShortcuts = (bindings: readonly ShortcutBinding[]) => {
  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    for (const [id, run] of bindings) {
      if (run && matchesKeyboardShortcut(event, id)) {
        event.preventDefault()
        run()
        break
      }
    }
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      handleKeyDown(event)
    }
    window.addEventListener('keydown', listener)
    return () => {
      window.removeEventListener('keydown', listener)
    }
  }, [])
}

export const useFocusShortcut = <ElementType extends HTMLElement>(
  id: KeyboardShortcutId,
  enabled = true,
) => {
  const ref = useRef<ElementType>(null)
  useKeyboardShortcuts([[id, enabled ? () => ref.current?.focus() : undefined]])
  return ref
}
