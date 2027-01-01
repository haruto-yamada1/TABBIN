import browser from 'webextension-polyfill'

/** Call synchronously from the user gesture. Looking up the active tab here
 * could lose the gesture or pick a different window. */
export const openSidePanel = async (target?: {
  readonly id?: number | undefined
  readonly windowId?: number | undefined
}): Promise<boolean> => {
  try {
    if (chrome.runtime.getManifest().manifest_version === 2) {
      await browser.sidebarAction.open()
    } else if (target?.id !== undefined && target.id >= 0) {
      await chrome.sidePanel.open({ tabId: target.id })
    } else if (target?.windowId !== undefined && target.windowId >= 0) {
      await chrome.sidePanel.open({ windowId: target.windowId })
    } else {
      return false
    }
    return true
  } catch {
    // Unsupported browsers and rejected gestures use the caller's fallback.
    return false
  }
}
