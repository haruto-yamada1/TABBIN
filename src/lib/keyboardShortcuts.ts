type ShortcutModifier = 'Alt' | 'Alt+Shift' | 'ControlOrMeta' | ''

type KeyboardShortcut = {
  key: string
  modifiers: ShortcutModifier
  label: string
  repeat: boolean
}

const shortcut = (
  key: string,
  modifiers: ShortcutModifier,
  label: string,
  repeat = false,
): KeyboardShortcut => ({ key, modifiers, label, repeat })

const scroll = (
  key: string,
  target: string,
  modifiers: ShortcutModifier = 'Alt',
) => shortcut(key, modifiers, `savedTabs.scrollControls.${target}`, true)

export const keyboardShortcuts = {
  help: shortcut('K', 'Alt+Shift', 'shortcuts.openHelp'),
  toggleSidebar: shortcut('B', 'ControlOrMeta', 'common.toggleSidebar'),
  savedTabsSearch: shortcut('F', 'Alt+Shift', 'shortcuts.savedTabsSearch'),
  switchMode: shortcut('M', 'Alt+Shift', 'savedTabs.viewMode.tooltip'),
  manageCategories: shortcut(
    'N',
    'Alt+Shift',
    'savedTabs.manageParentCategories',
  ),
  addProject: shortcut('N', 'Alt+Shift', 'savedTabs.addProject'),
  previousParent: scroll('ArrowUp', 'previousParent'),
  nextParent: scroll('ArrowDown', 'nextParent'),
  previousChild: scroll('ArrowUp', 'previousChild', 'Alt+Shift'),
  nextChild: scroll('ArrowDown', 'nextChild', 'Alt+Shift'),
  previousDomain: scroll('PageUp', 'previousDomain'),
  nextDomain: scroll('PageDown', 'nextDomain'),
  previousProject: scroll('ArrowUp', 'previousProject'),
  nextProject: scroll('ArrowDown', 'nextProject'),
  top: scroll('Home', 'top', 'Alt+Shift'),
  bottom: scroll('End', 'bottom', 'Alt+Shift'),
  exitSelection: shortcut('Escape', '', 'shortcuts.exitSelection'),
  chatHistory: shortcut('H', 'Alt+Shift', 'shortcuts.chatHistory'),
  newConversation: shortcut('N', 'Alt+Shift', 'aiChat.newConversation'),
  reviewSearch: shortcut('F', 'Alt+Shift', 'reviewReminder.search'),
  settingsContents: shortcut('J', 'Alt+Shift', 'shortcuts.settingsContents'),
} as const

export type KeyboardShortcutId = keyof typeof keyboardShortcuts

const keyLabels: Readonly<Partial<Record<string, string>>> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  Escape: 'Esc',
}

export const getShortcutKeys = (id: KeyboardShortcutId): string[] => {
  const { key, modifiers } = keyboardShortcuts[id]
  const keyLabel = keyLabels[key] ?? key
  if (modifiers === 'ControlOrMeta') {
    return ['Ctrl / ⌘', keyLabel]
  }
  return modifiers ? [...modifiers.split('+'), keyLabel] : [keyLabel]
}

export const getAriaShortcut = (id: KeyboardShortcutId): string => {
  const { key, modifiers } = keyboardShortcuts[id]
  if (modifiers === 'ControlOrMeta') {
    return `Control+${key} Meta+${key}`
  }
  return modifiers ? `${modifiers}+${key}` : key
}

// Radix keeps the dialog in the DOM until its exit animation and focus cleanup.
const dialogSelector =
  'dialog[open], [role="dialog"][data-state], [role="alertdialog"][data-state], [aria-modal="true"]'
const widgetSelector =
  'input, textarea, select, [role="textbox"], [role="searchbox"], [role="menu"], [role="listbox"]'

const isShortcutBlocked = (target: EventTarget | null): boolean => {
  if (target instanceof Element) {
    const editable = target.closest('[contenteditable]')
    if (
      (target instanceof HTMLElement &&
        (target.isContentEditable || target.contentEditable === 'true')) ||
      (editable !== null &&
        editable.getAttribute('contenteditable') !== 'false') ||
      target.closest(widgetSelector)
    ) {
      return true
    }
  }
  return document.querySelector(dialogSelector) !== null
}

const matchesModifiers = (
  event: KeyboardEvent,
  modifiers: ShortcutModifier,
) => {
  if (modifiers === 'ControlOrMeta') {
    return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
  }
  const usesAlt = modifiers !== ''
  return (
    !event.ctrlKey &&
    !event.metaKey &&
    event.altKey === usesAlt &&
    event.shiftKey === (modifiers === 'Alt+Shift')
  )
}

export const matchesKeyboardShortcut = (
  event: KeyboardEvent,
  id: KeyboardShortcutId,
): boolean => {
  const { key, modifiers, repeat } = keyboardShortcuts[id]
  // Option on macOS can produce an accented character or a dead key.
  const matchesKey =
    event.key.toUpperCase() === key.toUpperCase() ||
    (event.altKey &&
      /^[A-Z]$/.test(key) &&
      !/^[A-Z]$/i.test(event.key) &&
      event.code === `Key${key}`)
  return (
    matchesKey &&
    matchesModifiers(event, modifiers) &&
    !event.defaultPrevented &&
    !event.isComposing &&
    event.key !== 'Process' &&
    (!event.repeat || repeat) &&
    !isShortcutBlocked(event.target)
  )
}
