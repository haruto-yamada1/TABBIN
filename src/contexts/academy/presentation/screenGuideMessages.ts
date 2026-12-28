import { screenGuideMessages } from '@/contexts/academy/application/dto/screenGuideMessagesDto'
import { useI18n } from '@/features/i18n/context/I18nProvider'

export const useScreenGuideText = () => {
  const { language } = useI18n()
  return screenGuideMessages[language]
}

export { screenGuideMessages }
