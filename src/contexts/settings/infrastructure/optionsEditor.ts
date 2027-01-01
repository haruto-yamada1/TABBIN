import type { OptionsEditorPort } from '@/contexts/settings/application/ports/SettingsEditorPort'
import { getChromeStorageLocal } from '@/lib/browser/chrome-storage'
import {
  requireUserSettings,
  saveChosenAutoDeletePeriod,
  saveUserSettings,
} from '@/lib/storage/settings'

export const optionsEditor: OptionsEditorPort = {
  readCurrent: async () => requireUserSettings(),
  save: async (settings) => saveUserSettings(settings),
  saveChosenAutoDeletePeriod,
  resetTheme: async () => {
    const storage = getChromeStorageLocal()
    if (!storage) {
      throw new Error('Theme storage is unavailable')
    }
    await storage.set({ 'tab-manager-theme': 'system' })
  },
}
