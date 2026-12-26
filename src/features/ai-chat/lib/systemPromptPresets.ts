import {
  createPromptPolicy,
  renderSystemPrompt,
  normalizePromptName,
  DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID,
  MAX_AI_SYSTEM_PROMPT_PRESETS,
  MAX_AI_SYSTEM_PROMPT_NAME_LENGTH,
  SAVED_URL_CONTEXT_PLACEHOLDER,
} from '@/contexts/ai-chat/public-api'
import type {
  AiSystemPromptPreset,
  UserSettings,
} from '@/contexts/settings/public-api'
import {
  getBrowserUiLocale,
  getMessage,
  resolveLanguage,
} from '@/features/i18n/lib/language'
import type { AppLanguage } from '@/features/i18n/messages'

// Existing callers supply their settings here until locale and clock are injected by their composition roots.
const DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE = getMessage(
  'ja',
  'aiChat.systemPrompt.defaultTemplate',
)

const getCurrentUiLocale = () => getBrowserUiLocale('ja')

const getCurrentAppLanguage = (): AppLanguage =>
  resolveLanguage('system', getCurrentUiLocale())

const getDefaultAiSystemPromptName = (
  language: AppLanguage = getCurrentAppLanguage(),
): string => getMessage(language, 'aiChat.systemPrompt.defaultName')

const getDefaultAiSystemPromptTemplate = (
  language: AppLanguage = getCurrentAppLanguage(),
): string => getMessage(language, 'aiChat.systemPrompt.defaultTemplate')

const presetText = (language: AppLanguage) => ({
  name: getDefaultAiSystemPromptName(language),
  template: getDefaultAiSystemPromptTemplate(language),
})
const normalizePromptPresets = createPromptPolicy({
  ja: presetText('ja'),
  en: presetText('en'),
})

type NonEmptyAiSystemPromptPresets = [
  AiSystemPromptPreset,
  ...AiSystemPromptPreset[],
]

type NormalizedAiSystemPromptSettings = Omit<
  UserSettings,
  'activeAiSystemPromptId' | 'aiSystemPrompts'
> & {
  activeAiSystemPrompt: AiSystemPromptPreset
  activeAiSystemPromptId: string
  aiSystemPrompts: NonEmptyAiSystemPromptPresets
}

const normalizeAiSystemPromptSettings = (
  settings: UserSettings,
): NormalizedAiSystemPromptSettings => {
  const language = resolveLanguage(
    settings.language ?? 'system',
    getCurrentUiLocale(),
  )
  const aiSystemPrompts = normalizePromptPresets(
    settings.aiSystemPrompts,
    language,
  )
  const activeAiSystemPrompt =
    aiSystemPrompts.find(
      (prompt) => prompt.id === settings.activeAiSystemPromptId,
    ) ?? aiSystemPrompts[0]

  return {
    ...settings,
    activeAiSystemPrompt,
    activeAiSystemPromptId: activeAiSystemPrompt.id,
    aiSystemPrompts,
  }
}

const getActiveAiSystemPrompt = (
  settings: Pick<
    UserSettings,
    'activeAiSystemPromptId' | 'aiSystemPrompts' | 'language'
  >,
): AiSystemPromptPreset => {
  const language = resolveLanguage(
    settings.language ?? 'system',
    getCurrentUiLocale(),
  )
  const aiSystemPrompts = normalizePromptPresets(
    settings.aiSystemPrompts,
    language,
  )
  return (
    aiSystemPrompts.find(
      (prompt) => prompt.id === settings.activeAiSystemPromptId,
    ) ?? aiSystemPrompts[0]
  )
}

const buildFinalSystemPrompt = ({
  language = getCurrentAppLanguage(),
  savedUrlContext,
  template,
}: {
  language?: AppLanguage
  savedUrlContext: string
  template: string
}): string => {
  return renderSystemPrompt(
    template,
    savedUrlContext,
    getMessage(language, 'aiChat.systemPrompt.untrustedDataPolicy'),
  )
}

const createAiSystemPromptPreset = ({
  id,
  language = getCurrentAppLanguage(),
  name,
  now = Date.now(),
  template = getDefaultAiSystemPromptTemplate(language),
}: {
  id: string
  language?: AppLanguage
  name: string
  now?: number
  template?: string
}): AiSystemPromptPreset => ({
  createdAt: now,
  id,
  name: normalizePromptName(name),
  template,
  updatedAt: now,
})

export {
  DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID,
  DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
  MAX_AI_SYSTEM_PROMPT_NAME_LENGTH,
  MAX_AI_SYSTEM_PROMPT_PRESETS,
  SAVED_URL_CONTEXT_PLACEHOLDER,
  buildFinalSystemPrompt,
  createAiSystemPromptPreset,
  getActiveAiSystemPrompt,
  normalizeAiSystemPromptSettings,
}
