import { DEFAULT_FONT_SIZE_PERCENT } from '@/constants/fontSize'
import { OLLAMA_BASE_URL } from '@/constants/productionNetworkPolicy'
import {
  DEFAULT_EXCLUDE_PATTERNS,
  savedTabsActionSettingsDefaults,
} from '@/contexts/saved-tabs/public-api'
import {
  DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID,
  DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
} from '@/features/ai-chat/lib/systemPromptPresets'

import type { UserSettings } from './UserSettingsSchema'

// Missing fields in existing profiles and older Backup V2 files retain the
// historical boot policy. Only a first install opts into the quieter defaults.
export const legacyStartupSettings = {
  startupPageMode: 'foreground',
  pinStartupPage: true,
} as const

// デフォルト設定
export const defaultSettings: UserSettings = {
  language: 'system',
  ...legacyStartupSettings,
  ...savedTabsActionSettingsDefaults,
  excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS],
  enableCategories: true,
  // デフォルトは有効
  autoDeletePeriod: 'never',
  // デフォルトでは自動削除しない
  showRelativeSavedTime: false,
  showSavedTime: false,
  // デフォルトでは保存日時を表示しない
  showOpenTabs: true,
  clickBehavior: 'saveSameDomainTabs',
  // デフォルトは「現在開いているドメインのタブをすべて保存」
  excludePinnedTabs: true,
  // デフォルトでは固定タブを除外する
  openUrlInBackground: true,
  // デフォルト: URLをバックグラウンドで開く
  fontSizePercent: DEFAULT_FONT_SIZE_PERCENT,
  colors: {}, // デフォルト: カラー設定まとめ
  ollamaModel: '',
  ollamaBaseUrl: OLLAMA_BASE_URL,
  activeAiSystemPromptId: DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID,
  aiSystemPrompts: [
    {
      createdAt: 0,
      id: DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID,
      name: 'デフォルト',
      template: DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
      updatedAt: 0,
    },
  ],
}
