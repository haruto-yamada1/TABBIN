import { useCallback } from 'react'
import type { ChangeEvent, ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { LoadingState } from '@/components/ui/loading-state'
import { STARTUP_PAGE_MODES } from '@/contexts/settings/public-api'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { legacyStartupSettings } from '@/lib/storage/settings'

import { DeletePolicySettings } from './DeletePolicySettings'
import { useSettings } from './hooks/useSettings'
import { LinkCaptureSettings } from './LinkCaptureSettings'
import { SavedTabTitleSettings } from './SavedTabTitleSettings'

export const PageAccessSettings = () => {
  const { isLoading, loadError, retryLoadSettings, settings, updateSetting } =
    useSettings()
  const { t } = useI18n()

  const handleRetryLoadSettings = useCallback(() => {
    void retryLoadSettings()
  }, [retryLoadSettings])

  const handleStartupModeChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      const mode = STARTUP_PAGE_MODES.find(
        (value) => value === event.currentTarget.value,
      )
      if (mode) {
        void updateSetting('startupPageMode', mode)
      }
    },
    [updateSetting],
  )
  const handleStartupPinChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      void updateSetting('pinStartupPage', event.currentTarget.checked)
    },
    [updateSetting],
  )

  // この画面専用の useSettings は読み込み完了まで defaultSettings を返すため、
  // 読み込み中・失敗時は既定値を保存済みの確認条件として見せない
  let settingsSections: ReactNode
  if (loadError) {
    settingsSections = (
      <div
        role='alert'
        className='mb-8 rounded-lg border border-border bg-card p-6 shadow-md'
      >
        <h2 className='mb-2 text-xl font-semibold text-foreground'>
          {t('options.deletePolicy.title')}
        </h2>
        <p className='text-sm text-muted-foreground'>
          {t(`options.settingsRead.${loadError}`)}
        </p>
        <div className='mt-4'>
          <Button onClick={handleRetryLoadSettings}>
            {t('options.settingsRead.retry')}
          </Button>
        </div>
      </div>
    )
  } else if (isLoading) {
    settingsSections = <LoadingState className='mb-8' />
  } else {
    settingsSections = (
      <>
        <section
          aria-labelledby='startup-page-heading'
          className='mb-8 rounded-lg border border-border bg-card p-6 shadow-md'
        >
          <h2
            id='startup-page-heading'
            className='mb-4 text-xl font-semibold text-foreground'
          >
            {t('options.startupPage.title')}
          </h2>
          <label
            htmlFor='startup-page-mode'
            className='mb-2 block text-sm font-medium'
          >
            {t('options.startupPage.modeLabel')}
          </label>
          <select
            id='startup-page-mode'
            className='mb-4 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring sm:w-auto'
            value={
              settings.startupPageMode ?? legacyStartupSettings.startupPageMode
            }
            onChange={handleStartupModeChange}
          >
            {STARTUP_PAGE_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t(`options.startupPage.${mode}`)}
              </option>
            ))}
          </select>
          <div className='flex items-start gap-2'>
            <input
              id='startup-page-pin'
              aria-describedby='startup-page-pin-description'
              type='checkbox'
              className='mt-0.5 size-4 shrink-0 accent-primary'
              checked={
                settings.pinStartupPage ?? legacyStartupSettings.pinStartupPage
              }
              onChange={handleStartupPinChange}
            />
            <label htmlFor='startup-page-pin' className='text-sm font-medium'>
              {t('options.startupPage.pinLabel')}
            </label>
          </div>
          <p
            id='startup-page-pin-description'
            className='mt-1 text-sm text-muted-foreground'
          >
            {t('options.startupPage.pinDescription')}
          </p>
        </section>
        <DeletePolicySettings
          confirmDeleteAll={settings.confirmDeleteAll}
          confirmDeleteEach={settings.confirmDeleteEach}
        />
      </>
    )
  }

  return (
    <>
      <SavedTabTitleSettings />
      <LinkCaptureSettings />
      <LinkCaptureSettings mode='click' />
      {settingsSections}
    </>
  )
}
