import type { UserSettings } from '../domain/UserSettingsSchema'
import type { SettingsReadResult } from './readSettings'

/** UIから利用する設定編集契約。storageのraw値を公開しない。 */
export type SettingsEditorPort = {
  readonly defaults: UserSettings
  readonly read: () => Promise<SettingsReadResult<UserSettings>>
  readonly save: (settings: UserSettings) => Promise<void>
  readonly resetInvalid: () => Promise<void>
  readonly subscribe: (listener: (result: SettingsReadResult<UserSettings>) => void) => () => void
}
