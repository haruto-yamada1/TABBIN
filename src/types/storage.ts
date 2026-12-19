/* eslint-disable eslint/no-restricted-imports -- 型の実体は Settings Context の domain schema。public-api 経由にすると defaultSettings（domain）→ ai-chat presets → 本 file → public-api の循環ができるため、型のみ schema から直接再エクスポートする */
export type {
  UserSettings,
  AiSystemPromptPreset,
} from '@/contexts/settings/domain/UserSettingsSchema'

export type ViewMode = 'domain' | 'custom'
