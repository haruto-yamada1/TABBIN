import type { SettingsEditorPort } from '@/contexts/settings/public-api'
import {
  getChromeStorageOnChanged,
  warnMissingChromeStorage,
} from '@/lib/browser/chrome-storage'
import type { StorageChange } from '@/lib/browser/chrome-storage'
import {
  classifyStoredUserSettings,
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
      // read() と同じ分類を使う: undefined は missing、null は invalid、
      // 部分設定は既定値を補って available として通知する。
      listener(classifyStoredUserSettings(change.newValue))
    }
    storage.addListener(onChange)
    return () => {
      storage.removeListener(onChange)
    }
  },
})
