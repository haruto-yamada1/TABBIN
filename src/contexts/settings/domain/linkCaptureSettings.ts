export type LinkCaptureShortcut = {
  code: string
  key: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}

export type LinkCaptureSettings = {
  enabled: boolean
  shortcut: LinkCaptureShortcut
  clickEnabled: boolean
  clickShortcut: LinkCaptureShortcut
}
const DEFAULT_CAPTURE_SHORTCUT: LinkCaptureShortcut = {
  code: 'KeyZ',
  key: 'z',
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
}
export const DEFAULT_LINK_CAPTURE_SETTINGS: LinkCaptureSettings = {
  enabled: false,
  shortcut: { ...DEFAULT_CAPTURE_SHORTCUT },
  clickEnabled: false,
  clickShortcut: { ...DEFAULT_CAPTURE_SHORTCUT },
}
