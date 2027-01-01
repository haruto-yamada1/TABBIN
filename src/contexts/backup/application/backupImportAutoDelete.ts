import { resolveExpirationCutoff } from '@/contexts/extension-runtime/public-api'
import { selectExpiredUrlIds } from '@/contexts/saved-tabs/public-api'
import type { UserSettings } from '@/contexts/settings/public-api'

import { BackupV2ImportError } from './BackupImportError'
import { selectBackupImportData } from './BackupV2ImportDiff'
import type {
  BackupImportOptions,
  BackupImportSelection,
} from './BackupV2ImportDiff'
import type { BackupDataV2 } from './BackupV2Schema'

/** 自動削除の確認は30秒ごと。取り込み中に期限を迎える URL も「直後」に含める。 */
const IMMEDIATE_EXPIRY_WINDOW_MS = 60_000

/** 指定した設定のまま置くと、次の確認で一覧から消える URL の件数。 */
const countExpiringUrls = (
  savedTabs: BackupDataV2['savedTabs'],
  settings: UserSettings,
  now: number,
): number => {
  const cutoff = resolveExpirationCutoff(
    settings.autoDeletePeriod ?? 'never',
    now + IMMEDIATE_EXPIRY_WINDOW_MS,
  )
  return cutoff === null
    ? 0
    : selectExpiredUrlIds(savedTabs, {
        cutoff,
        protectFavorite: settings.protectFavoriteFromAutoRemoval,
      }).candidates.size
}

type ImportTarget = {
  readonly current: BackupDataV2
  readonly incoming: BackupDataV2
  readonly selection: BackupImportSelection
}

/** 選択した内容を取り込んだ直後に、自動削除で一覧から消える URL の件数。 */
export const countImmediatelyExpiringUrls = (
  { current, incoming, selection }: ImportTarget,
  now: number,
): number => {
  if (!selection.savedTabs && !selection.userSettings) {
    return 0
  }
  const { savedTabs, userSettings } = selectBackupImportData(
    current,
    incoming,
    selection,
  )
  return countExpiringUrls(savedTabs, userSettings, now)
}

const pauseAutoDelete = (settings: UserSettings): UserSettings => ({
  ...settings,
  autoDeletePeriod: 'never',
})

/** 利用者が選ばない限り、直後に URL が消える取り込みでは自動削除を止める。 */
export const resolveImportedSettings = (
  savedTabs: BackupDataV2['savedTabs'],
  settings: UserSettings,
  now: number,
  options?: BackupImportOptions,
): { readonly autoDeletePaused: boolean; readonly settings: UserSettings } => {
  const changesExpiry =
    !options || options.selection.savedTabs || options.selection.userSettings
  const autoDeletePaused =
    changesExpiry &&
    options?.allowImmediateExpiry !== true &&
    countExpiringUrls(savedTabs, settings, now) > 0
  return {
    autoDeletePaused,
    settings: autoDeletePaused ? pauseAutoDelete(settings) : settings,
  }
}

type ResumeAutoDelete = () => Promise<void>

export type AutoDeleteSettingsPort = {
  /** 利用者が自動削除の期間を保存するたびに変わる値を読む。 */
  readonly readAutoDeletePeriodChoiceId: () => Promise<unknown>
  readonly readUserSettings: () => Promise<UserSettings>
  readonly writeUserSettings: (settings: UserSettings) => Promise<void>
}

const suspendAutoDelete = async (
  {
    readAutoDeletePeriodChoiceId,
    readUserSettings,
    writeUserSettings,
  }: AutoDeleteSettingsPort,
  savedTabs: BackupDataV2['savedTabs'],
  now: number,
  options?: BackupImportOptions,
): Promise<ResumeAutoDelete | undefined> => {
  const keepsCurrentPolicy =
    options?.allowImmediateExpiry === true && !options.selection.userSettings
  if (options?.selection.savedTabs === false || keepsCurrentPolicy) {
    return undefined
  }
  // 選んだ記録を先に読む。後に読むと、読む間の選択を見落とす。
  const [choiceId, settings] = await Promise.all([
    readAutoDeletePeriodChoiceId(),
    readUserSettings(),
  ])
  const { autoDeletePeriod } = settings
  if (
    autoDeletePeriod === undefined ||
    countExpiringUrls(savedTabs, settings, now) === 0
  ) {
    return undefined
  }
  await writeUserSettings(pauseAutoDelete(settings))
  return async () => {
    const latest = await readUserSettings()
    // 取り込み中に利用者が選び直した期間は上書きしない。
    // 一時停止と同じ「自動削除しない」を選んだ場合は、選んだ記録で見分ける。
    if (
      latest.autoDeletePeriod === 'never' &&
      (await readAutoDeletePeriodChoiceId()) === choiceId
    ) {
      await writeUserSettings({ ...latest, autoDeletePeriod })
    }
  }
}

/**
 * 保存一覧と設定は別の保存先なので、同時には置き換えられない。
 * 置き換えた URL を古い設定の自動削除が消さないよう、置き換え前に止める。
 * 止めた場合は、取り込みに失敗したときに元の期間へ戻す関数を返す。
 */
export const suspendAutoDeleteForImport = async (
  ...args: Parameters<typeof suspendAutoDelete>
): Promise<ResumeAutoDelete | undefined> => {
  try {
    return await suspendAutoDelete(...args)
  } catch {
    throw new BackupV2ImportError('SETTINGS_WRITE_FAILED')
  }
}

/** 何も置き換えずに中止したとき、止めた自動削除を戻してから伝える。 */
export const resumeAndThrowStale = async (
  resumeAutoDelete: ResumeAutoDelete | undefined,
): Promise<never> => {
  try {
    await resumeAutoDelete?.()
  } catch {
    throw new BackupV2ImportError('RECOVERY_RESTORE_FAILED')
  }
  throw new BackupV2ImportError('IMPORT_PREVIEW_STALE')
}
