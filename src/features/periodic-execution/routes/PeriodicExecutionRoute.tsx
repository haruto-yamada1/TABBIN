import { LoadingState } from '@/components/ui/loading-state'
import { Toaster } from '@/components/ui/sonner'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { ExtensionPageHeader } from '@/features/navigation/components/ExtensionPageHeader'
import { SettingsCrossLink } from '@/features/navigation/components/SettingsCrossLink'
import { useAutoDeletePeriod } from '@/features/options/hooks/useAutoDeletePeriod'
import { useSettings } from '@/features/options/hooks/useSettings'
import { AutoDeleteSettingsCard } from '@/features/periodic-execution/components/AutoDeleteSettingsCard'
import { ExpiredUrlRecoveryCard } from '@/features/periodic-execution/components/ExpiredUrlRecoveryCard'
import { ReviewReminderSettings } from '@/features/periodic-execution/components/ReviewReminderSettings'

export const PeriodicExecutionRoute = () => {
  const { t } = useI18n()
  const { settings, setSettings, isLoading } = useSettings()
  const {
    pendingAutoDeletePeriod,
    confirmationState,
    hideConfirmation,
    handleAutoDeletePeriodChange,
    prepareAutoDeletePeriod,
  } = useAutoDeletePeriod(settings, setSettings)

  if (isLoading) {
    return <LoadingState minHeightClassName='min-h-[300px]' />
  }

  return (
    <>
      <Toaster position='top-right' />
      <div className='h-full min-h-0 overflow-y-auto overscroll-contain px-4 py-6 sm:px-6'>
        <ExtensionPageHeader
          title={t('periodicExecution.title')}
          description={t('periodicExecution.description')}
        />

        <div className='space-y-5'>
          <ReviewReminderSettings />
          <AutoDeleteSettingsCard
            confirmationState={confirmationState}
            hideConfirmation={hideConfirmation}
            pendingAutoDeletePeriod={pendingAutoDeletePeriod}
            selectedAutoDeletePeriod={settings.autoDeletePeriod ?? 'never'}
            onAutoDeletePeriodChange={handleAutoDeletePeriodChange}
            onPrepareAutoDeletePeriod={prepareAutoDeletePeriod}
          />
          <ExpiredUrlRecoveryCard />

          <section
            aria-labelledby='periodic-execution-related-title'
            className='flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-border pt-4'
          >
            <h2
              id='periodic-execution-related-title'
              className='text-lg font-semibold'
            >
              {t('periodicExecution.related.title')}
            </h2>
            <p className='min-w-0 flex-[1_1_28rem] text-sm leading-6 text-muted-foreground'>
              {t('periodicExecution.related.optionsDescription')}
            </p>
            <p>
              <SettingsCrossLink item='options' label={t('options.title')} />
            </p>
          </section>
        </div>
      </div>
    </>
  )
}
