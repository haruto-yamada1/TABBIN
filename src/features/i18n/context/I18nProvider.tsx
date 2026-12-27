import { I18nContext } from './I18nContext'
import type { I18nContextValue } from './I18nContext'

export { useI18n, useOptionalI18n } from './I18nContext'
export type TranslateFn = I18nContextValue['t']

/** Only the app shell connects language settings to browser storage. */
export const I18nProvider = ({
  children,
  value,
}: {
  children: React.ReactNode
  value: I18nContextValue
}) => <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
