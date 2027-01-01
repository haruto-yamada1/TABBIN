import { defaultSettings } from '@/app/composition/defaultSettings'
import {
  mergeStoredUserSettingsDefaults,
  normalizeSavedTabsSettings,
} from '@/contexts/saved-tabs/public-api'
import {
  classifyStoredSettings,
  legacyStartupSettings,
  requireVerifiedSettings,
} from '@/contexts/settings/public-api'
import type {
  UserSettings,
  SettingsReadResult,
  StoredSettings,
} from '@/contexts/settings/public-api'
import { normalizeAiSystemPromptSettings } from '@/features/ai-chat/lib/systemPromptPresets'
import {
  getChromeStorageLocal,
  warnMissingChromeStorage,
} from '@/lib/browser/chrome-storage'
import {
  parseStoredUserSettings,
  strictStoredUserSettingsSchema,
  UserSettingsSchema,
} from '@/lib/storage/zod-storage'

const stripLegacyUserSettings = (settings: unknown): Partial<UserSettings> => {
  if (!isStrippableSettings(settings)) {
    return defaultSettings
  }
  const { aiChatEnabled: _ae, aiProvider: _ap, ...rest } = settings
  return rest
}

const isStrippableSettings = (
  settings: unknown,
): settings is Record<string, unknown> =>
  // OK: chrome.storage.local.get always returns object; safe after runtime type guard
  typeof settings === 'object' && settings !== null

const hasLegacyUserSettingsKeys = (settings: unknown): boolean =>
  typeof settings === 'object' &&
  settings !== null &&
  ('aiChatEnabled' in settings || 'aiProvider' in settings)
const mergeStoredUserSettings = (
  settings: Partial<UserSettings>,
): UserSettings => mergeStoredUserSettingsDefaults(defaultSettings, settings)

type GetUserSettingsOptions = {
  readonly repairStoredSettings?: boolean
}

// 既定値の定義は Settings Context（contexts/settings/domain/defaultSettings）
// へ移設した。既存の呼び出し元向けにここから互換再エクスポートする。
export { defaultSettings, legacyStartupSettings }

type StoredUserSettings = StoredSettings<UserSettings>

export type UserSettingsReadResult = SettingsReadResult<UserSettings>

export class UserSettingsReadError extends Error {
  public readonly status: 'unavailable' | 'invalid'

  public constructor(status: 'unavailable' | 'invalid') {
    super(
      'Settings could not be verified. Reload or recover settings in Options.',
    )
    this.name = 'UserSettingsReadError'
    this.status = status
  }
}

const normalizeStoredSettings = (stored: unknown): UserSettings =>
  normalizeAiSystemPromptSettings(
    mergeStoredUserSettings(
      parseStoredUserSettings(stripLegacyUserSettings(stored)),
    ),
  )

export const classifyStoredUserSettings = (
  stored: unknown,
): StoredUserSettings =>
  classifyStoredSettings(stored, {
    isValid: (value) => strictStoredUserSettingsSchema.safeParse(value).success,
    normalize: normalizeStoredSettings,
  })

/** Reads policy without repair writes. Missing legacy fields retain their defaults. */
export const readUserSettingsStrict =
  async (): Promise<UserSettingsReadResult> => {
    try {
      const storageLocal = getChromeStorageLocal()
      if (!storageLocal) {
        return { status: 'unavailable' }
      }
      const data: { readonly userSettings?: unknown } = await storageLocal.get([
        'userSettings',
      ])
      return classifyStoredUserSettings(data.userSettings)
    } catch {
      return { status: 'unavailable' }
    }
  }

const getVerifiedUserSettings = (
  result: UserSettingsReadResult,
): UserSettings =>
  requireVerifiedSettings(result, (status) => new UserSettingsReadError(status))

/** Use at mutation boundaries; never treat a display fallback as policy. */
export const requireUserSettings = async (): Promise<UserSettings> =>
  getVerifiedUserSettings(await readUserSettingsStrict())

// Display-only tolerant read. Repair cannot authorize a mutation or replace a valid read.
export const getUserSettings = async (
  options: GetUserSettingsOptions = {},
): Promise<UserSettings> => {
  try {
    const storageLocal = getChromeStorageLocal()
    if (!storageLocal) {
      warnMissingChromeStorage('設定読み込み')
      return { ...defaultSettings }
    }
    const data: { readonly userSettings?: unknown } = await storageLocal.get([
      'userSettings',
    ])
    const normalizedSettings = normalizeStoredSettings(data.userSettings ?? {})
    if (
      data.userSettings !== undefined &&
      strictStoredUserSettingsSchema.safeParse(data.userSettings).success &&
      options.repairStoredSettings !== false &&
      (hasLegacyUserSettingsKeys(data.userSettings) ||
        JSON.stringify(
          parseStoredUserSettings(data.userSettings).excludePatterns ?? [],
        ) !== JSON.stringify(normalizedSettings.excludePatterns))
    ) {
      try {
        await storageLocal.set({ userSettings: normalizedSettings })
      } catch {
        console.error('設定の修復に失敗しました')
      }
    }
    return { ...normalizedSettings }
  } catch {
    console.error('設定の読み込みに失敗しました')
    return normalizeStoredSettings({})
  }
}

/** Returns the settings that the storage writer will persist. */
export const normalizeUserSettingsForStorage = (
  settings: UserSettings,
): UserSettings => {
  UserSettingsSchema.shape.ollamaBaseUrl.parse(settings.ollamaBaseUrl)
  const validatedSettings = parseStoredUserSettings(settings)
  return normalizeAiSystemPromptSettings(
    mergeStoredUserSettings(validatedSettings),
  )
}

/** 利用者が自動削除の期間を保存するたびに変わる値。設定やバックアップには含めない。 */
const AUTO_DELETE_PERIOD_CHOICE_KEY = 'autoDeletePeriodChoiceId'

const writeUserSettings = async (
  settings: UserSettings,
  extraItems: Readonly<Record<string, string>> = {},
): Promise<void> => {
  const normalizedSettings = normalizeUserSettingsForStorage(settings)
  await requireUserSettings()
  const storageLocal = getChromeStorageLocal()
  if (!storageLocal) {
    throw new UserSettingsReadError('unavailable')
  }
  await storageLocal.set({ ...extraItems, userSettings: normalizedSettings })
}

// Settings writes require a verified current value, even when a caller displayed defaults.
export const saveUserSettings = async (settings: UserSettings): Promise<void> =>
  writeUserSettings(settings)

/**
 * 利用者が選んだ自動削除の期間を保存する。
 * 取り込み中の一時停止と同じ「自動削除しない」を選んでも区別できるよう、
 * 選んだことを示す値も同じ書き込みで更新する。
 */
export const saveChosenAutoDeletePeriod = async (
  settings: UserSettings,
): Promise<void> =>
  writeUserSettings(settings, {
    [AUTO_DELETE_PERIOD_CHOICE_KEY]: crypto.randomUUID(),
  })

/** 前回の値と違えば、その間に利用者が自動削除の期間を保存している。 */
export const readAutoDeletePeriodChoiceId = async (): Promise<unknown> => {
  const storageLocal = getChromeStorageLocal()
  if (!storageLocal) {
    throw new UserSettingsReadError('unavailable')
  }
  const stored = await storageLocal.get([AUTO_DELETE_PERIOD_CHOICE_KEY])
  return stored[AUTO_DELETE_PERIOD_CHOICE_KEY]
}

const finishUserSettingsInstall = async (
  storageLocal: NonNullable<ReturnType<typeof getChromeStorageLocal>>,
  result: StoredUserSettings,
): Promise<StoredUserSettings> => {
  if (result.status !== 'missing') {
    await storageLocal.set({ userSettingsInstallPending: false })
    return result
  }

  const settings = {
    ...result.settings,
    startupPageMode: 'off',
    pinStartupPage: false,
  } satisfies UserSettings
  await storageLocal.set({
    userSettings: settings,
    userSettingsInstallPending: false,
  })
  return { status: 'available', settings }
}

export const initializeUserSettingsForInstall = async (): Promise<void> => {
  const storageLocal = getChromeStorageLocal()
  if (!storageLocal) {
    throw new UserSettingsReadError('unavailable')
  }
  // Keep the install intent across browser restarts if the following read or
  // write fails. The defaults and completion flag are committed together.
  await storageLocal.set({ userSettingsInstallPending: true })
  const stored: unknown = await storageLocal.get('userSettings')
  if (!isStrippableSettings(stored)) {
    throw new UserSettingsReadError('unavailable')
  }
  const userSettings = stored.userSettings
  await finishUserSettingsInstall(
    storageLocal,
    classifyStoredUserSettings(userSettings),
  )
}

export const requireUserSettingsForStartup =
  async (): Promise<UserSettings> => {
    const storageLocal = getChromeStorageLocal()
    if (!storageLocal) {
      throw new UserSettingsReadError('unavailable')
    }
    const { userSettings, userSettingsInstallPending } = await storageLocal.get(
      ['userSettings', 'userSettingsInstallPending'],
    )
    const current = classifyStoredUserSettings(userSettings)
    const result =
      userSettingsInstallPending === true
        ? await finishUserSettingsInstall(storageLocal, current)
        : current
    return getVerifiedUserSettings(result)
  }

/** Explicit recovery action. Never reset settings automatically after a read failure. */
export const resetInvalidUserSettings = async (): Promise<void> => {
  const result = await readUserSettingsStrict()
  if (result.status === 'unavailable') {
    throw new UserSettingsReadError(result.status)
  }
  if (result.status !== 'invalid') {
    return
  }
  const storageLocal = getChromeStorageLocal()
  if (!storageLocal) {
    throw new UserSettingsReadError('unavailable')
  }
  await storageLocal.set({ userSettings: normalizeStoredSettings({}) })
}

/** The settings adapter supplies the legacy codec and localized prompt policy. */
export const normalizeUserSettings = (stored: unknown) =>
  normalizeSavedTabsSettings(stored, {
    prompts: {
      activeAiSystemPromptId: defaultSettings.activeAiSystemPromptId,
      aiSystemPrompts: defaultSettings.aiSystemPrompts,
    },
    parseStoredUserSettings,
    normalizeAiSystemPromptSettings,
  })
