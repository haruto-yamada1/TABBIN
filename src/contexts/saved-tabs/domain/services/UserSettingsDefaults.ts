import { DEFAULT_FONT_SIZE_PERCENT } from '@/constants/fontSize'
import type { UserSettingsDto } from '@/contexts/saved-tabs/domain/dto/UserSettingsDto'
import { savedTabsActionSettingsDefaults } from '@/contexts/saved-tabs/domain/services/SavedTabsActionSettingsPolicy'
import {
  DEFAULT_EXCLUDE_PATTERNS,
  mergeStoredUserSettingsDefaults,
} from '@/contexts/saved-tabs/domain/services/userSettingsDefaultsMerge'

/** Saved Tabs controls must not initialize a language or a prompt while rendering. */
export const defaultUserSettings: UserSettingsDto = {
  language: 'system',
  ...savedTabsActionSettingsDefaults,
  excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS],
  enableCategories: true,
  autoDeletePeriod: 'never',
  showRelativeSavedTime: false,
  showSavedTime: false,
  autoRemoveOpenTabs: false,
  showOpenTabs: true,
  clickBehavior: 'saveSameDomainTabs',
  excludePinnedTabs: true,
  openUrlInBackground: true,
  fontSizePercent: DEFAULT_FONT_SIZE_PERCENT,
  colors: {},
  ollamaModel: '',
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

const stripLegacyUserSettings = (
  settings: unknown,
): Partial<UserSettingsDto> => {
  if (!isStrippableSettings(settings)) {
    return defaultUserSettings
  }
  const { aiChatEnabled: _ae, aiProvider: _ap, ...rest } = settings
  return rest
}

type ParsedStoredUserSettings = {
  [K in keyof UserSettingsDto]?: UserSettingsDto[K] | undefined
}
type PromptSettings = Pick<
  ParsedStoredUserSettings,
  'aiSystemPrompts' | 'activeAiSystemPromptId'
>
type NormalizedSettings = Omit<
  UserSettingsDto,
  | keyof PromptSettings
  | 'language'
  | 'autoDeletePeriod'
  | 'colors'
  | 'fontSizePercent'
  | 'ollamaModel'
  | 'autoRemoveOpenTabs'
  | 'showOpenTabs'
> &
  ParsedStoredUserSettings

const toUserSettingsPresentationPatch = (
  settings: ParsedStoredUserSettings,
): Partial<UserSettingsDto> => ({
  ...(settings.autoRemoveOpenTabs !== undefined
    ? { autoRemoveOpenTabs: settings.autoRemoveOpenTabs }
    : {}),
  ...(settings.showOpenTabs !== undefined
    ? { showOpenTabs: settings.showOpenTabs }
    : {}),
  ...(settings.activeAiSystemPromptId !== undefined
    ? { activeAiSystemPromptId: settings.activeAiSystemPromptId }
    : {}),
  ...(settings.aiSystemPrompts !== undefined
    ? { aiSystemPrompts: settings.aiSystemPrompts }
    : {}),
  ...(settings.autoDeletePeriod !== undefined
    ? { autoDeletePeriod: settings.autoDeletePeriod }
    : {}),
  ...(settings.clickBehavior !== undefined
    ? { clickBehavior: settings.clickBehavior }
    : {}),
  ...(settings.colors !== undefined ? { colors: settings.colors } : {}),
  ...(settings.fontSizePercent !== undefined
    ? { fontSizePercent: settings.fontSizePercent }
    : {}),
  ...(settings.language !== undefined ? { language: settings.language } : {}),
  ...(settings.ollamaModel !== undefined
    ? { ollamaModel: settings.ollamaModel }
    : {}),
})

const toUserSettingsBehaviorPatch = (
  settings: ParsedStoredUserSettings,
): Partial<UserSettingsDto> => ({
  ...(settings.confirmDeleteAll !== undefined
    ? { confirmDeleteAll: settings.confirmDeleteAll }
    : {}),
  ...(settings.confirmDeleteEach !== undefined
    ? { confirmDeleteEach: settings.confirmDeleteEach }
    : {}),
  ...(settings.enableCategories !== undefined
    ? { enableCategories: settings.enableCategories }
    : {}),
  ...(settings.excludePatterns !== undefined
    ? { excludePatterns: settings.excludePatterns }
    : {}),
  ...(settings.excludePinnedTabs !== undefined
    ? { excludePinnedTabs: settings.excludePinnedTabs }
    : {}),
  ...(settings.openAllInNewWindow !== undefined
    ? { openAllInNewWindow: settings.openAllInNewWindow }
    : {}),
  ...(settings.openUrlInBackground !== undefined
    ? { openUrlInBackground: settings.openUrlInBackground }
    : {}),
  ...(settings.protectFavoriteFromAutoRemoval !== undefined
    ? {
        protectFavoriteFromAutoRemoval: settings.protectFavoriteFromAutoRemoval,
      }
    : {}),
  ...(settings.removeTabAfterExternalDrop !== undefined
    ? { removeTabAfterExternalDrop: settings.removeTabAfterExternalDrop }
    : {}),
  ...(settings.removeTabAfterOpen !== undefined
    ? { removeTabAfterOpen: settings.removeTabAfterOpen }
    : {}),
  ...(settings.focusExistingOpenTab !== undefined
    ? { focusExistingOpenTab: settings.focusExistingOpenTab }
    : {}),
  ...(settings.showRelativeSavedTime !== undefined
    ? { showRelativeSavedTime: settings.showRelativeSavedTime }
    : {}),
  ...(settings.showSavedTime !== undefined
    ? { showSavedTime: settings.showSavedTime }
    : {}),
})

const toUserSettingsDtoPatch = (
  settings: ParsedStoredUserSettings,
): Partial<UserSettingsDto> => ({
  ...toUserSettingsPresentationPatch(settings),
  ...toUserSettingsBehaviorPatch(settings),
})

const toStorageUserSettingsForNormalization = (
  dto: UserSettingsDto,
): UserSettingsDto => {
  const { aiSystemPrompts, colors, ...settings } = dto
  return {
    ...settings,
    excludePatterns: [...dto.excludePatterns],
    ...(aiSystemPrompts !== undefined
      ? { aiSystemPrompts: aiSystemPrompts.map((preset) => ({ ...preset })) }
      : {}),
    ...(colors !== undefined ? { colors: { ...colors } } : {}),
  }
}

/**
 * `normalizeAiSystemPromptSettings` の戻り値を `UserSettingsDto` へ
 * 逆投影する。
 */
const fromNormalizedStorageUserSettings = (
  storage: NormalizedSettings,
): UserSettingsDto => {
  const {
    activeAiSystemPromptId,
    aiSystemPrompts,
    autoDeletePeriod,
    colors,
    fontSizePercent,
    language,
    ollamaModel,
    autoRemoveOpenTabs,
    showOpenTabs,
    ...settings
  } = storage
  return {
    ...settings,
    excludePatterns: [...storage.excludePatterns],
    ...(activeAiSystemPromptId !== undefined ? { activeAiSystemPromptId } : {}),
    ...(aiSystemPrompts !== undefined
      ? { aiSystemPrompts: aiSystemPrompts.map((preset) => ({ ...preset })) }
      : {}),
    ...(autoDeletePeriod !== undefined ? { autoDeletePeriod } : {}),
    ...(colors !== undefined ? { colors: { ...colors } } : {}),
    ...(fontSizePercent !== undefined ? { fontSizePercent } : {}),
    ...(language !== undefined ? { language } : {}),
    ...(ollamaModel !== undefined ? { ollamaModel } : {}),
    ...(autoRemoveOpenTabs !== undefined ? { autoRemoveOpenTabs } : {}),
    ...(showOpenTabs !== undefined ? { showOpenTabs } : {}),
  }
}

/**
 * 保存済み `UserSettingsDto` の merge / 正規化 / 旧キー除去を 1 箇所に
 * 集約した純関数。`UserSettingsRepository` の chrome 実装が load / save
 * 時に必ず通す。
 */
export const normalizeSavedTabsSettings = (
  stored: unknown,
  ports: {
    readonly prompts: PromptSettings
    readonly parseStoredUserSettings: (raw: unknown) => ParsedStoredUserSettings
    readonly normalizeAiSystemPromptSettings: (
      settings: UserSettingsDto,
    ) => NormalizedSettings
  },
): {
  normalized: UserSettingsDto
  hasLegacyKeys: boolean
  excludePatternsChanged: boolean
} => {
  const { parseStoredUserSettings, normalizeAiSystemPromptSettings } = ports
  const defaults = {
    ...defaultUserSettings,
    ...toUserSettingsDtoPatch(ports.prompts),
  }
  if (isStrippableSettings(stored) && Boolean(stored.userSettings)) {
    const raw = stored.userSettings
    const sanitizedStoredSettings = parseStoredUserSettings(
      stripLegacyUserSettings(raw),
    )
    const mergedStoredSettings = mergeStoredUserSettingsDefaults(
      defaults,
      toUserSettingsDtoPatch(sanitizedStoredSettings),
    )
    const normalized = normalizeAiSystemPromptSettings(
      toStorageUserSettingsForNormalization({
        ...defaults,
        ...mergedStoredSettings,
      }),
    )
    const excludePatternsChanged =
      JSON.stringify(sanitizedStoredSettings.excludePatterns ?? []) !==
      JSON.stringify(mergedStoredSettings.excludePatterns)
    return {
      excludePatternsChanged,
      hasLegacyKeys: hasLegacyUserSettingsKeys(raw),
      normalized: fromNormalizedStorageUserSettings(normalized),
    }
  }
  return {
    excludePatternsChanged: false,
    hasLegacyKeys: false,
    normalized: fromNormalizedStorageUserSettings(
      normalizeAiSystemPromptSettings(
        toStorageUserSettingsForNormalization({
          ...defaults,
        }),
      ),
    ),
  }
}
