import { z } from 'zod'

import { OLLAMA_BASE_URL_VALUES } from '@/constants/productionNetworkPolicy'

export const aiSystemPromptPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  template: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
})

const AUTO_DELETE_PERIOD_VALUES = new Set([
  'never',
  '30sec',
  '1min',
  '1hour',
  '1day',
  '7days',
  '14days',
  '30days',
  '180days',
  '365days',
])

const autoDeletePeriodField = z
  .string()
  .refine((val) => AUTO_DELETE_PERIOD_VALUES.has(val), {
    message: 'Invalid auto delete period',
  })
  .optional()

export const STARTUP_PAGE_MODES = ['off', 'background', 'foreground'] as const
const startupPageModeSchema = z.enum(STARTUP_PAGE_MODES)

/**
 * `UserSettings` の canonical Zod schema。
 *
 * 各 field の型・enum を検証する。`autoDeletePeriod` は有効な値のみ許可し、
 * `aiSystemPrompts` の各 preset は id / name が空文字でないことを確認する。
 * 出力型は `UserSettings` と構造完全一致するため、`z.infer` で型を導出できる。
 */
export const UserSettingsSchema = z.object({
  language: z.enum(['system', 'ja', 'en']).optional(),
  removeTabAfterOpen: z.boolean(),
  removeTabAfterExternalDrop: z.boolean(),
  focusExistingOpenTab: z.boolean(),
  protectFavoriteFromAutoRemoval: z.boolean(),
  excludePatterns: z.array(z.string()),
  enableCategories: z.boolean(),
  autoDeletePeriod: autoDeletePeriodField,
  showRelativeSavedTime: z.boolean(),
  showSavedTime: z.boolean(),
  showOpenTabs: z.boolean().optional(),
  clickBehavior: z.enum([
    'saveCurrentTab',
    'saveWindowTabs',
    'saveSameDomainTabs',
    'saveAllWindowsTabs',
  ]),
  excludePinnedTabs: z.boolean(),
  openUrlInBackground: z.boolean(),
  startupPageMode: startupPageModeSchema.optional(),
  pinStartupPage: z.boolean().optional(),
  openAllInNewWindow: z.boolean(),
  confirmDeleteAll: z.boolean(),
  confirmDeleteEach: z.boolean(),
  fontSizePercent: z.number().optional(),
  colors: z.record(z.string(), z.string()).optional(),
  ollamaModel: z.string().optional(),
  ollamaBaseUrl: z.enum(OLLAMA_BASE_URL_VALUES).optional(),
  aiSystemPrompts: z.array(aiSystemPromptPresetSchema).optional(),
  activeAiSystemPromptId: z.string().optional(),
})

/** Strict policy read: older absent fields are valid, malformed present fields are not. */
export const strictStoredUserSettingsSchema = UserSettingsSchema.partial()

/**
 * `chrome.storage.local` / import から読み込んだ unknown 値を安全に検証する
 * stored variant。全 field を optional + `.catch(undefined)` とし、
 * 型不正や enum 外れの値は undefined へ fallback する。
 *
 * `parseStoredUserSettings` が undefined 値を取り除いて `Partial<UserSettings>`
 * を返すため、merge 先の default が上書きされない。
 */
/* eslint-disable unicorn/prefer-top-level-await -- Zod .catch() not Promise .catch() */
export const storedUserSettingsSchema = z.object({
  language: z.enum(['system', 'ja', 'en']).optional().catch(undefined),
  removeTabAfterOpen: z.boolean().optional().catch(undefined),
  removeTabAfterExternalDrop: z.boolean().optional().catch(undefined),
  focusExistingOpenTab: z.boolean().optional().catch(undefined),
  protectFavoriteFromAutoRemoval: z.boolean().optional().catch(undefined),
  excludePatterns: z
    .preprocess(
      (val) =>
        Array.isArray(val)
          ? val.filter((v): v is string => typeof v === 'string')
          : undefined,
      z.array(z.string()).optional(),
    )
    .catch(undefined),
  enableCategories: z.boolean().optional().catch(undefined),
  autoDeletePeriod: autoDeletePeriodField.catch(undefined),
  showRelativeSavedTime: z.boolean().optional().catch(undefined),
  showSavedTime: z.boolean().optional().catch(undefined),
  showOpenTabs: z.boolean().optional().catch(undefined),
  clickBehavior: z
    .enum([
      'saveCurrentTab',
      'saveWindowTabs',
      'saveSameDomainTabs',
      'saveAllWindowsTabs',
    ])
    .optional()
    .catch(undefined),
  excludePinnedTabs: z.boolean().optional().catch(undefined),
  openUrlInBackground: z.boolean().optional().catch(undefined),
  startupPageMode: startupPageModeSchema.optional().catch(undefined),
  pinStartupPage: z.boolean().optional().catch(undefined),
  openAllInNewWindow: z.boolean().optional().catch(undefined),
  confirmDeleteAll: z.boolean().optional().catch(undefined),
  confirmDeleteEach: z.boolean().optional().catch(undefined),
  fontSizePercent: z.number().optional().catch(undefined),
  colors: z.record(z.string(), z.string()).optional().catch(undefined),
  ollamaModel: z.string().optional().catch(undefined),
  ollamaBaseUrl: z.enum(OLLAMA_BASE_URL_VALUES).optional().catch(undefined),
  aiSystemPrompts: z
    .preprocess((val) => {
      if (!Array.isArray(val)) {
        return undefined
      }
      const filtered = val.filter(
        (item): item is z.infer<typeof aiSystemPromptPresetSchema> =>
          aiSystemPromptPresetSchema.safeParse(item).success,
      )
      return filtered.length > 0 ? filtered : undefined
    }, z.array(aiSystemPromptPresetSchema).optional())
    .catch(undefined),
  activeAiSystemPromptId: z.string().optional().catch(undefined),
})
/* eslint-enable unicorn/prefer-top-level-await */

/**
 * unknown 値を `storedUserSettingsSchema` で safeParse し、
 * 有効な field だけを抽出した `Partial<UserSettings>` を返す。
 *
 * 型不正・enum 外れの field は除外され、呼び出し側で default と merge される。
 * parse 全体が失敗した場合は空 object を返す。
 */
export const parseStoredUserSettings = (
  input: unknown,
): Partial<z.infer<typeof UserSettingsSchema>> => {
  if (typeof input !== 'object' || input === null) {
    return {}
  }
  let data: z.infer<typeof storedUserSettingsSchema>
  try {
    data = storedUserSettingsSchema.parse(input)
  } catch {
    return {}
  }
  const filtered: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      filtered[key] = value
    }
  }
  // eslint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/consistent-type-assertions -- Zod 検証済みの Record を Partial<UserSettings> へ変換
  return filtered as Partial<z.infer<typeof UserSettingsSchema>>
}

export type UserSettings = z.infer<typeof UserSettingsSchema>
export type AiSystemPromptPreset = z.infer<typeof aiSystemPromptPresetSchema>
