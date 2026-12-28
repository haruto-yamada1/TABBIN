import {
  DEFAULT_EXCLUDE_PATTERNS,
  savedTabsActionSettingsDefaults,
} from '@/contexts/saved-tabs/public-api'
import { createDefaultSettings } from '@/contexts/settings/public-api'
import {
  DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID,
  DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
} from '@/features/ai-chat/lib/systemPromptPresets'

export const defaultSettings = createDefaultSettings(
  savedTabsActionSettingsDefaults,
  DEFAULT_EXCLUDE_PATTERNS,
  {
    id: DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID,
    template: DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
  },
)
