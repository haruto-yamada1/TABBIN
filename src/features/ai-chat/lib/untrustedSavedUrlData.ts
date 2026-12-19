import { buildSavedUrlContextSummary as buildSummary } from '@/contexts/ai-chat/public-api'
import type { AiSavedUrlRecord } from '@/features/ai-chat/types'
import { getMessage } from '@/features/i18n/lib/language'
import type { AppLanguage } from '@/features/i18n/messages'

export {
  MAX_UNTRUSTED_SAVED_URL_FIELD_LENGTH,
  RECENT_SAVED_URL_CONTEXT_LIMIT,
  sanitizeUntrustedSavedUrlText,
  UNTRUSTED_SAVED_URL_DATA_CLOSE,
  UNTRUSTED_SAVED_URL_DATA_OPEN,
} from '@/contexts/ai-chat/public-api'

/** 言語別文言を注入し、未信頼な保存済みURLの context summary を作る互換入口。 */
export const buildSavedUrlContextSummary = (
  records: readonly AiSavedUrlRecord[],
  language: AppLanguage,
): string =>
  buildSummary(records, {
    recentTabs: getMessage(language, 'background.aiChat.recentTabs'),
    savedTabsCount: (count) =>
      getMessage(language, 'background.aiChat.savedTabsCount', undefined, {
        count: String(count),
      }),
    untrustedSavedUrlNotice: getMessage(
      language,
      'background.aiChat.untrustedSavedUrlNotice',
    ),
  })
