import { Check } from 'lucide-react'
import type React from 'react'

import { ThemeProvider } from '@/components/ThemeProvider'
import { Card } from '@/components/ui/card'
import { DocumentTitleSync } from '@/features/i18n/components/DocumentTitleSync'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { StoredLanguageProvider as I18nProvider } from '@/features/i18n/context/StoredLanguageProvider'
import { formatLocalizedDate } from '@/features/i18n/lib/date-format'
import { getChangelogItems } from '@/features/i18n/messages'
import type { AppLanguage } from '@/features/i18n/messages'
import { mountToElement } from '@/lib/react/render-root'

import { getChangelogFeatureClassName } from './main.styles'

// eslint-disable-next-line import/no-unassigned-import
import '@/assets/global.css'

const App: React.FC = () => (
  <I18nProvider>
    <DocumentTitleSync page='changelog' />
    <div className='min-h-screen bg-background px-4 py-8 sm:px-6 sm:py-12 lg:px-8'>
      <ChangelogContent />
    </div>
  </I18nProvider>
)

const FeatureItem = ({
  version,
  feature,
}: {
  version: string
  feature: { text: string; highlight?: boolean }
}) => (
  <li
    key={`${version}-${feature.text}`}
    className='group flex items-start gap-2 py-1.5'
  >
    <div className='shrink-0'>
      <Check aria-hidden='true' className='mt-0.5 size-4 text-primary' />
    </div>
    <p className={getChangelogFeatureClassName(feature.highlight)}>
      {feature.text}
    </p>
  </li>
)

const VersionCard = ({
  item,
  language,
}: {
  item: {
    version: string
    date: string
    features: { text: string; highlight?: boolean }[]
  }
  language: AppLanguage
}) => (
  <Card className='overflow-hidden rounded-xl border-border shadow-sm'>
    <div className='p-5 sm:p-6'>
      <div className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-border pb-3'>
        <h2 className='text-xl font-semibold text-primary'>v{item.version}</h2>
        <time className='text-sm text-muted-foreground'>
          {formatLocalizedDate(language, item.date)}
        </time>
      </div>

      <div className='mt-3'>
        <ul className='space-y-0.5'>
          {item.features.map((feature) => (
            <FeatureItem
              key={`${item.version}-${feature.text}`}
              version={item.version}
              feature={feature}
            />
          ))}
        </ul>
      </div>
    </div>
  </Card>
)

const ChangelogContent: React.FC = () => {
  const { language, t } = useI18n()
  const changelog = getChangelogItems(language)

  return (
    <div className='mx-auto max-w-4xl'>
      <div className='mb-8'>
        <h1 className='text-3xl font-semibold text-foreground sm:text-4xl'>
          {t('changelog.heading', 'Release Notes')}
        </h1>
      </div>
      <div className='space-y-6'>
        {changelog.map((item) => (
          <VersionCard key={item.version} item={item} language={language} />
        ))}
      </div>
    </div>
  )
}

document.addEventListener('DOMContentLoaded', () => {
  mountToElement(
    'app',
    <ThemeProvider defaultTheme='system' storageKey='tab-manager-theme'>
      <App />
    </ThemeProvider>,
    'Failed to find the app container',
  )
})

export { App }
