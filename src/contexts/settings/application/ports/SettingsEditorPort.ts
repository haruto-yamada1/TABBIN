import type { SettingsReadResult } from '@/contexts/settings/application/readSettings'
import type { UserSettings } from '@/contexts/settings/domain/UserSettingsSchema'

/** presentation が domain へ直接依存しないよう、編集対象の設定型を application 契約経由で公開する。 */
export type { UserSettings } from '@/contexts/settings/domain/UserSettingsSchema'

/** UIから利用する設定編集契約。storageのraw値を公開しない。 */
export type SettingsEditorPort = {
  readonly defaults: UserSettings
  readonly read: () => Promise<SettingsReadResult<UserSettings>>
  readonly save: (settings: UserSettings) => Promise<void>
  readonly resetInvalid: () => Promise<void>
  readonly subscribe: (
    listener: (result: SettingsReadResult<UserSettings>) => void,
  ) => () => void
}

export type OptionsEditorPort = {
  readonly readCurrent: () => Promise<UserSettings>
  readonly save: (settings: UserSettings) => Promise<void>
  /** 利用者が自動削除の期間を選んだことも、設定と同時に記録する。 */
  readonly saveChosenAutoDeletePeriod: (settings: UserSettings) => Promise<void>
  readonly resetTheme: () => Promise<void>
}
