import { DEFAULT_FONT_SIZE_PERCENT } from '@/constants/fontSize'
import { OLLAMA_BASE_URL } from '@/constants/productionNetworkPolicy'

import type { UserSettings } from './UserSettingsSchema'

// Missing fields in existing profiles and older Backup V2 files retain the
// historical boot policy. Only a first install opts into the quieter defaults.
export const legacyStartupSettings = {
  startupPageMode: 'foreground',
  pinStartupPage: true,
} as const

// デフォルト設定
export const createDefaultSettings = (
  actions: Pick<
    UserSettings,
    | 'confirmDeleteAll'
    | 'confirmDeleteEach'
    | 'openAllInNewWindow'
    | 'protectFavoriteFromAutoRemoval'
    | 'removeTabAfterExternalDrop'
    | 'removeTabAfterOpen'
    | 'focusExistingOpenTab'
  >,
  excludePatterns: readonly string[],
  prompt: Pick<
    NonNullable<UserSettings['aiSystemPrompts']>[number],
    'id' | 'template'
  >,
): UserSettings => ({
  language: 'system',
  ...legacyStartupSettings,
  ...actions,
  excludePatterns: [...excludePatterns],
  enableCategories: true,
  // デフォルトは有効
  autoDeletePeriod: 'never',
  // デフォルトでは自動削除しない
  showRelativeSavedTime: false,
  showSavedTime: false,
  // デフォルトでは保存日時を表示しない
  autoRemoveOpenTabs: false,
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
  activeAiSystemPromptId: prompt.id,
  aiSystemPrompts: [
    {
      createdAt: 0,
      id: prompt.id,
      name: 'デフォルト',
      template: prompt.template,
      updatedAt: 0,
    },
  ],
})
