type PromptPreset = {
  id: string
  name: string
  template: string
  createdAt: number
  updatedAt: number
}

const isNonEmptyArray = <T>(arr: T[]): arr is [T, ...T[]] => arr.length > 0

const DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID = 'default-system-prompt'
const MAX_AI_SYSTEM_PROMPT_PRESETS = 50
const MAX_AI_SYSTEM_PROMPT_NAME_LENGTH = 25
const SAVED_URL_CONTEXT_PLACEHOLDER = '{{saved_url_context}}'

const normalizePromptName = (name: string): string =>
  name.trim().slice(0, MAX_AI_SYSTEM_PROMPT_NAME_LENGTH)

export const createPromptPolicy = (
  defaults: Record<'ja' | 'en', { name: string; template: string }>,
) => {
  const getDefaultAiSystemPromptName = (language: 'ja' | 'en') =>
    defaults[language].name
  const getDefaultAiSystemPromptTemplate = (language: 'ja' | 'en') =>
    defaults[language].template
  const createDefaultPromptPreset = (language: 'ja' | 'en'): PromptPreset => ({
    createdAt: 0,
    id: DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID,
    name: getDefaultAiSystemPromptName(language),
    template: getDefaultAiSystemPromptTemplate(language),
    updatedAt: 0,
  })

  type NonEmptyPromptPresets = [PromptPreset, ...PromptPreset[]]

  const isValidPromptPreset = (value: unknown): value is PromptPreset => {
    if (typeof value !== 'object' || value === null) {
      return false
    }

    if (
      !(
        'id' in value &&
        'name' in value &&
        'template' in value &&
        'createdAt' in value &&
        'updatedAt' in value
      )
    ) {
      return false
    }

    return (
      typeof value.id === 'string' &&
      value.id.length > 0 &&
      typeof value.name === 'string' &&
      value.name.trim().length > 0 &&
      typeof value.template === 'string' &&
      typeof value.createdAt === 'number' &&
      typeof value.updatedAt === 'number'
    )
  }

  const normalizePromptPreset = (
    preset: PromptPreset,
    language: 'ja' | 'en',
  ): PromptPreset => {
    const normalizedName = normalizePromptName(preset.name)
    const normalizedTemplate = preset.template.trim()
    const isBuiltInDefaultPreset =
      preset.id === DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID &&
      [
        getDefaultAiSystemPromptName('ja'),
        getDefaultAiSystemPromptName('en'),
      ].includes(normalizedName) &&
      [
        getDefaultAiSystemPromptTemplate('ja'),
        getDefaultAiSystemPromptTemplate('en'),
      ].includes(normalizedTemplate)

    return {
      ...preset,
      name: isBuiltInDefaultPreset
        ? getDefaultAiSystemPromptName(language)
        : normalizedName,
      template: isBuiltInDefaultPreset
        ? getDefaultAiSystemPromptTemplate(language)
        : normalizedTemplate,
    }
  }

  const normalizePromptPresets = (
    presets: PromptPreset[] | undefined,
    language: 'ja' | 'en',
  ): NonEmptyPromptPresets => {
    const normalizedPresets = Array.isArray(presets)
      ? presets
          .reduce<PromptPreset[]>((items, preset) => {
            if (!isValidPromptPreset(preset)) {
              return items
            }

            const normalizedPreset = normalizePromptPreset(preset, language)
            if (
              normalizedPreset.name.length > 0 &&
              normalizedPreset.template.length > 0
            ) {
              items.push(normalizedPreset)
            }
            return items
          }, [])
          .slice(0, MAX_AI_SYSTEM_PROMPT_PRESETS)
      : []

    return isNonEmptyArray(normalizedPresets)
      ? normalizedPresets
      : [createDefaultPromptPreset(language)]
  }

  return normalizePromptPresets
}

export const renderSystemPrompt = (
  template: string,
  savedUrlContext: string,
  policy: string,
): string => {
  const normalized = template.trim()
  const prompt = normalized.includes(SAVED_URL_CONTEXT_PLACEHOLDER)
    ? normalized.replace(SAVED_URL_CONTEXT_PLACEHOLDER, () => savedUrlContext)
    : [normalized, savedUrlContext].join('\n\n')
  return [prompt, policy].join('\n\n')
}

export {
  normalizePromptName,
  DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID,
  MAX_AI_SYSTEM_PROMPT_PRESETS,
  MAX_AI_SYSTEM_PROMPT_NAME_LENGTH,
  SAVED_URL_CONTEXT_PLACEHOLDER,
}
