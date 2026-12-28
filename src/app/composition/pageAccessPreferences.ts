import { LINK_CAPTURE_SETTINGS_KEY } from '@/constants/linkCapture'
import { SAVED_TAB_TITLE_ENABLED_KEY } from '@/constants/savedTabTitleIndicator'
import type { LinkCaptureSettings } from '@/contexts/settings/public-api'
import { getChromeStorageOnChanged } from '@/lib/browser/chrome-storage'
import {
  readLinkCaptureSettings,
  updateLinkCaptureSettings,
  LinkCaptureSettingsReadError,
} from '@/lib/storage/link-capture-settings'
import {
  readSavedTabTitleEnabled,
  setSavedTabTitleEnabled,
} from '@/lib/storage/saved-tab-title-indicator'

const observeLocal = (key: string) => (refresh: () => void) => {
  const storage = getChromeStorageOnChanged()
  const changed = (changes: Record<string, unknown>, area: string) => {
    if (area === 'local' && Object.hasOwn(changes, key)) {
      refresh()
    }
  }
  storage?.addListener(changed)
  return () => storage?.removeListener(changed)
}

export const linkCaptureEditor = {
  read: async () => readLinkCaptureSettings(),
  subscribe: observeLocal(LINK_CAPTURE_SETTINGS_KEY),
  update: async (patch: Partial<LinkCaptureSettings>) => {
    try {
      return {
        ok: true,
        value: await updateLinkCaptureSettings(patch),
      } as const
    } catch (error) {
      return {
        ok: false,
        reason:
          error instanceof LinkCaptureSettingsReadError
            ? 'loadError'
            : 'storageError',
      } as const
    }
  },
}

export const titleEditor = {
  read: async () => readSavedTabTitleEnabled(),
  save: async (enabled: boolean) => setSavedTabTitleEnabled(enabled),
  subscribe: observeLocal(SAVED_TAB_TITLE_ENABLED_KEY),
}
