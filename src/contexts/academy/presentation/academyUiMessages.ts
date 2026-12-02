import { ACADEMY_MESSAGES } from '@/contexts/academy/application/dto/AcademyCatalogViewDto'
import { academyUiMessages } from '@/contexts/academy/application/dto/academyUiMessagesDto'
import { useI18n } from '@/features/i18n/context/I18nProvider'

export type AcademyUiKey = keyof typeof academyUiMessages.en
export const useAcademyText = () => {
  const { language } = useI18n()
  return {
    language,
    text: (key: AcademyUiKey) => academyUiMessages[language][key],
    content: (key: string) => ACADEMY_MESSAGES[language][key] ?? key,
  }
}

export { academyUiMessages }
