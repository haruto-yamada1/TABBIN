import type { SettingsEditorPort } from '@/contexts/settings/public-api'
import { UserSettingsSchema } from '@/contexts/settings/public-api'
import {
  getChromeStorageOnChanged,
  warnMissingChromeStorage,
} from '@/lib/browser/chrome-storage'
import type { StorageChange } from '@/lib/browser/chrome-storage'
import {
  defaultSettings,
  readUserSettingsStrict,
  saveUserSettings,
  resetInvalidUserSettings,
} from '@/lib/storage/settings'

/** Chrome Storageと設定編集UseCaseを接続するcomposition。 */
export const createSettingsEditor = (): SettingsEditorPort => ({
  defaults: defaultSettings,
  read: readUserSettingsStrict,
  save: saveUserSettings,
  resetInvalid: resetInvalidUserSettings,
  subscribe: (listener) => {
    const storage = getChromeStorageOnChanged()
    if (!storage) {
      warnMissingChromeStorage('設定変更監視')
      return () => {}
    }
    const onChange = (
      changes: Record<string, StorageChange>,
      areaName: string,
    ): void => {
      const change = changes.userSettings
      if (
        areaName !== 'local' ||
        !Object.hasOwn(changes, 'userSettings') ||
        !change
      ) {
        return
      }
      if (change.newValue === undefined) {
        listener({ status: 'missing', settings: defaultSettings })
        return
      }
      const parsed = UserSettingsSchema.safeParse(change.newValue)
      listener(
        parsed.success
          ? { status: 'available', settings: parsed.data }
          : { status: 'invalid' },
      )
    }
    storage.addListener(onChange)
    return () => {
      storage.removeListener(onChange)
    }
  },
})
