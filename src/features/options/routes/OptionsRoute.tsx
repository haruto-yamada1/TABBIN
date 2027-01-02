import { RotateCcw } from 'lucide-react'
import { useCallback, useState } from 'react'

import { ModeToggle } from '@/components/ModeToggle'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { isImeComposing } from '@/components/ui/ime-composition'
import { Label } from '@/components/ui/label'
import { LoadingState } from '@/components/ui/loading-state'
import { Toaster } from '@/components/ui/sonner'
import {
  DEFAULT_FONT_SIZE_PERCENT,
  FONT_SIZE_PERCENT_STEP,
  MAX_FONT_SIZE_PERCENT,
  MIN_FONT_SIZE_PERCENT,
  normalizeFontSizePercent,
} from '@/constants/fontSize'
import type { UserSettings } from '@/contexts/settings/public-api'
import { LanguageSelect } from '@/features/i18n/components/LanguageSelect'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { ClickBehaviorSelect } from '@/features/options/ClickBehaviorSelect'
import { useColorSettings } from '@/features/options/hooks/useColorSettings'
import { useSettings } from '@/features/options/hooks/useSettings'
import { ImportExportSettings } from '@/features/options/ImportExportSettings'
import { OllamaConnectionSettings } from '@/features/options/OllamaConnectionSettings'
import { OptionsColorSettings } from '@/features/options/OptionsColorSettings'
import { OptionsExcludePatternBadge } from '@/features/options/OptionsExcludePatternBadge'
import { OptionsExcludePatternInputRow } from '@/features/options/OptionsExcludePatternInputRow'
import { OptionsFontSizeInputColumn } from '@/features/options/OptionsFontSizeInputColumn'
import {
  OPTIONS_SECTION_IDS,
  OptionsTableOfContents,
  SettingsCrossLink,
} from '@/features/options/OptionsTableOfContents'
import { PageAccessSettings } from '@/features/options/PageAccessSettings'

import {
  openOptionsReleaseNotes as handleClickReleaseNotes,
  parseClickBehavior,
  resetFontSizeInputState,
} from './optionsRoute.helpers'

const resolveClickBehavior = (
  value: UserSettings['clickBehavior'] | undefined,
): UserSettings['clickBehavior'] => value ?? 'saveWindowTabs'

const FONT_SIZE_PERCENT_DIVISOR = 100

const applyFontSizePreview = (value: number) => {
  document.documentElement.style.setProperty(
    '--app-font-scale',
    String(normalizeFontSizePercent(value) / FONT_SIZE_PERCENT_DIVISOR),
  )
}

// eslint-disable-next-line eslint/max-lines-per-function -- JSX heavy settings page
const useOptionsRouteView = () => {
  const { t } = useI18n()
  const {
    addExcludePattern,
    excludePatternInput,
    handleExcludePatternInputChange,
    settings,
    setSettings,
    isLoading,
    loadError,
    retryLoadSettings,
    resetInvalidSettings,
    removeExcludePattern,
    updateSetting,
  } = useSettings()

  const { handleApplyPreset, handleColorChange, handleResetColors } =
    useColorSettings(settings, setSettings)
  const fontSizePercent = normalizeFontSizePercent(settings.fontSizePercent)
  const [fontSizeValues, setFontSizeValues] = useState({
    fontSizeInputValue: String(fontSizePercent),
    fontSizeSliderValue: String(fontSizePercent),
  })
  const [prevFontSizePercent, setPrevFontSizePercent] =
    useState(fontSizePercent)
  const { fontSizeInputValue, fontSizeSliderValue } = fontSizeValues

  if (prevFontSizePercent !== fontSizePercent) {
    setPrevFontSizePercent(fontSizePercent)
    const nextFontSizeValue = String(fontSizePercent)
    setFontSizeValues({
      fontSizeInputValue: nextFontSizeValue,
      fontSizeSliderValue: nextFontSizeValue,
    })
  }

  const updateFontSizePercent = useCallback(
    async (value: number) => {
      const normalizedValue = normalizeFontSizePercent(value)
      setFontSizeValues((prev) => ({
        ...prev,
        fontSizeInputValue: String(normalizedValue),
      }))
      applyFontSizePreview(normalizedValue)
      await updateSetting('fontSizePercent', normalizedValue)
    },
    [updateSetting],
  )

  const handleFontSizeSliderChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setFontSizeValues({
        fontSizeInputValue: event.target.value,
        fontSizeSliderValue: event.target.value,
      })
    },
    [],
  )

  const commitFontSizeSliderValue = useCallback(async () => {
    await updateFontSizePercent(Number(fontSizeSliderValue))
  }, [fontSizeSliderValue, updateFontSizePercent])

  const handleFontSizeInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setFontSizeValues((prev) => ({
        ...prev,
        fontSizeInputValue: event.target.value,
      }))
    },
    [],
  )

  const commitFontSizeInputValue = useCallback(async () => {
    const trimmedValue = fontSizeInputValue.trim()
    if (!trimmedValue) {
      resetFontSizeInputState(setFontSizeValues, fontSizePercent)
      return
    }

    const nextValue = Number(trimmedValue)
    await updateFontSizePercent(nextValue)
  }, [fontSizeInputValue, fontSizePercent, updateFontSizePercent])

  const handleResetFontSize = useCallback(async () => {
    await updateFontSizePercent(DEFAULT_FONT_SIZE_PERCENT)
  }, [updateFontSizePercent])

  const handleClickBehaviorChange = useCallback(
    async (value: string) => {
      await updateSetting('clickBehavior', parseClickBehavior(value))
    },
    [updateSetting],
  )

  const handleOllamaBaseUrlChange = useCallback(
    (baseUrl: NonNullable<UserSettings['ollamaBaseUrl']>) => {
      void updateSetting('ollamaBaseUrl', baseUrl)
    },
    [updateSetting],
  )

  const handleToggleRemoveAfterOpen = useCallback(
    async (checked: boolean) => {
      await updateSetting('removeTabAfterOpen', checked)
    },
    [updateSetting],
  )

  const handleToggleAutoRemoveOpenTabs = useCallback(
    (checked: boolean) => {
      void updateSetting('autoRemoveOpenTabs', checked)
    },
    [updateSetting],
  )

  const handleToggleFocusExistingOpenTab = useCallback(
    async (checked: boolean) => {
      await updateSetting('focusExistingOpenTab', checked)
    },
    [updateSetting],
  )

  const handleToggleRemoveAfterExternalDrop = useCallback(
    async (checked: boolean) => {
      await updateSetting('removeTabAfterExternalDrop', checked)
    },
    [updateSetting],
  )

  const handleToggleProtectFavorites = useCallback(
    async (checked: boolean) => {
      await updateSetting('protectFavoriteFromAutoRemoval', checked)
    },
    [updateSetting],
  )

  const handleToggleExcludePinnedTabs = useCallback(
    async (checked: boolean) => {
      await updateSetting('excludePinnedTabs', checked)
    },
    [updateSetting],
  )

  const handleToggleShowSavedTime = useCallback(
    async (checked: boolean) => {
      await updateSetting('showSavedTime', checked)
    },
    [updateSetting],
  )

  const handleToggleShowOpenTabs = useCallback(
    async (checked: boolean) => {
      await updateSetting('showOpenTabs', checked)
    },
    [updateSetting],
  )

  const handleToggleRelativeSavedTime = useCallback(
    async (checked: boolean) => {
      await updateSetting('showRelativeSavedTime', checked)
    },
    [updateSetting],
  )

  const handleToggleOpenUrlInBackground = useCallback(
    async (checked: boolean) => {
      await updateSetting('openUrlInBackground', checked)
    },
    [updateSetting],
  )

  const handleToggleOpenAllInNewWindow = useCallback(
    async (checked: boolean) => {
      await updateSetting('openAllInNewWindow', checked)
    },
    [updateSetting],
  )

  const handleToggleConfirmDeleteEach = useCallback(
    async (checked: boolean) => {
      await updateSetting('confirmDeleteEach', checked)
    },
    [updateSetting],
  )

  const handleToggleConfirmDeleteAll = useCallback(
    async (checked: boolean) => {
      await updateSetting('confirmDeleteAll', checked)
    },
    [updateSetting],
  )

  const handleExcludePatternKeyDown = useCallback(
    async (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== 'Enter' || isImeComposing(event)) {
        return
      }

      event.preventDefault()
      await addExcludePattern()
    },
    [addExcludePattern],
  )

  const handleBlurExcludePattern = useCallback(() => {
    void addExcludePattern()
  }, [addExcludePattern])

  const handleClickAddExcludePattern = useCallback(() => {
    void addExcludePattern()
  }, [addExcludePattern])

  const handleCommitFontSizeSlider = useCallback(() => {
    void commitFontSizeSliderValue()
  }, [commitFontSizeSliderValue])

  const handleKeyUpFontSizeSlider = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (
        ![
          'ArrowLeft',
          'ArrowRight',
          'ArrowUp',
          'ArrowDown',
          'Home',
          'End',
          'PageUp',
          'PageDown',
        ].includes(event.key)
      ) {
        return
      }

      void commitFontSizeSliderValue()
    },
    [commitFontSizeSliderValue],
  )

  const handleBlurFontSizeInput = useCallback(() => {
    void commitFontSizeInputValue()
  }, [commitFontSizeInputValue])

  const handleKeyDownFontSizeInput = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== 'Enter' || isImeComposing(event)) {
        return
      }

      event.preventDefault()
      void commitFontSizeInputValue()
    },
    [commitFontSizeInputValue],
  )

  const handleClickContact = useCallback(() => {
    window.open(
      'https://forms.gle/c9gBiF2TmgXaeU7J6',
      '_blank',
      'noopener,noreferrer',
    )
  }, [])

  const handleRetryLoadSettings = useCallback(() => {
    void retryLoadSettings()
  }, [retryLoadSettings])
  const handleResetInvalidSettings = useCallback(() => {
    void resetInvalidSettings()
  }, [resetInvalidSettings])

  if (isLoading) {
    return <LoadingState minHeightClassName='min-h-[300px]' />
  }
  if (loadError) {
    return (
      <main className='mx-auto max-w-xl p-6'>
        <h1 className='mb-6 text-3xl font-semibold'>{t('options.title')}</h1>
        <div role='alert' className='rounded-lg border border-border p-6'>
          <h2 className='mb-2 text-xl font-semibold'>
            {t('options.settingsRead.title')}
          </h2>
          <p>{t(`options.settingsRead.${loadError}`)}</p>
          <div className='mt-4 flex flex-wrap gap-3'>
            <Button onClick={handleRetryLoadSettings}>
              {t('options.settingsRead.retry')}
            </Button>
            {loadError === 'invalid' && (
              <Button variant='outline' onClick={handleResetInvalidSettings}>
                {t('options.settingsRead.reset')}
              </Button>
            )}
          </div>
        </div>
      </main>
    )
  }
  const activeExcludePatterns = settings.excludePatterns.filter((pattern) =>
    pattern.trim(),
  )

  return (
    <div className='flex h-screen items-stretch overflow-hidden p-3 sm:p-4'>
      <div className='min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain'>
        <Toaster position='top-right' />

        <header className='mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3'>
          <h1 className='min-w-0 text-2xl font-semibold break-words text-foreground sm:text-3xl'>
            {t('options.title')}
          </h1>
          <div className='flex max-w-full flex-wrap items-end gap-2'>
            <LanguageSelect className='w-40 max-w-full sm:w-44' />
            <ModeToggle />
          </div>
        </header>

        <OptionsTableOfContents />

        <div
          id={OPTIONS_SECTION_IDS.backup}
          className='mb-6 scroll-mt-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5'
        >
          <h2 className='mb-4 text-xl font-semibold text-foreground'>
            {t('options.backupRestore')}
          </h2>
          <ImportExportSettings />
        </div>

        <div id={OPTIONS_SECTION_IDS.ollama} className='scroll-mt-4'>
          <OllamaConnectionSettings
            baseUrl={settings.ollamaBaseUrl}
            onBaseUrlChange={handleOllamaBaseUrlChange}
          />
        </div>

        <div id={OPTIONS_SECTION_IDS.pageAccess} className='scroll-mt-4'>
          <PageAccessSettings />
        </div>

        <div
          id={OPTIONS_SECTION_IDS.behavior}
          className='mb-6 scroll-mt-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5'
        >
          <h2 className='mb-4 text-xl font-semibold text-foreground'>
            {t('options.behaviorSettings')}
          </h2>

          <ClickBehaviorSelect
            value={resolveClickBehavior(settings.clickBehavior)}
            // eslint-disable-next-line typescript/no-misused-promises
            onValueChange={handleClickBehaviorChange}
          />

          <div className='mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='remove-after-open'
              checked={settings.removeTabAfterOpen}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleRemoveAfterOpen}
              className='cursor-pointer'
            />
            <Label
              htmlFor='remove-after-open'
              className='cursor-pointer text-foreground'
            >
              {t('options.autoDelete.openAfter')}
            </Label>
          </div>
          <p className='mt-1 ml-6 text-sm text-muted-foreground'>
            {t('options.autoDelete.openAfterDescription')}
          </p>

          <div className='mt-6 mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='auto-remove-open-tabs'
              aria-describedby='auto-remove-open-tabs-description'
              checked={settings.autoRemoveOpenTabs === true}
              onCheckedChange={handleToggleAutoRemoveOpenTabs}
              className='cursor-pointer'
            />
            <Label
              htmlFor='auto-remove-open-tabs'
              className='cursor-pointer text-foreground'
            >
              {t('options.autoDelete.openTabs')}
            </Label>
          </div>
          <p
            id='auto-remove-open-tabs-description'
            className='mt-1 ml-6 text-sm text-muted-foreground'
          >
            {t('options.autoDelete.openTabsDescription')}
          </p>

          <div className='mt-6 mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='focus-existing-open-tab'
              checked={settings.focusExistingOpenTab}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleFocusExistingOpenTab}
              className='cursor-pointer'
            />
            <Label
              htmlFor='focus-existing-open-tab'
              className='cursor-pointer text-foreground'
            >
              {t('options.autoDelete.focusExistingOpenTab')}
            </Label>
          </div>
          <p className='mt-1 ml-6 text-sm text-muted-foreground'>
            {t('options.autoDelete.focusExistingOpenTabDescription')}
          </p>

          <div className='mt-6 mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='remove-after-external-drop'
              checked={settings.removeTabAfterExternalDrop}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleRemoveAfterExternalDrop}
              className='cursor-pointer'
            />
            <Label
              htmlFor='remove-after-external-drop'
              className='cursor-pointer text-foreground'
            >
              {t('options.autoDelete.externalDrop')}
            </Label>
          </div>
          <p className='mt-1 ml-6 text-sm text-muted-foreground'>
            {t('options.autoDelete.externalDropDescription')}
          </p>

          <div className='mt-6 mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='protect-favorites'
              checked={settings.protectFavoriteFromAutoRemoval}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleProtectFavorites}
              className='cursor-pointer'
            />
            <Label
              htmlFor='protect-favorites'
              className='cursor-pointer text-foreground'
            >
              {t('options.autoDelete.protectFavorites')}
            </Label>
          </div>
          <p className='mt-1 ml-6 text-sm text-muted-foreground'>
            {t('options.autoDelete.protectFavoritesDescription')}
          </p>

          <div className='mt-6 mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='exclude-pinned-tabs'
              checked={settings.excludePinnedTabs}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleExcludePinnedTabs}
              className='cursor-pointer'
            />
            <Label
              htmlFor='exclude-pinned-tabs'
              className='cursor-pointer text-foreground'
            >
              {t('options.autoDelete.excludePinned')}
            </Label>
          </div>
          <p className='mt-1 ml-6 text-sm text-muted-foreground'>
            {t('options.autoDelete.excludePinnedDescription')}
          </p>

          <div className='mt-6 mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='open-url-in-blank'
              checked={settings.openUrlInBackground}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleOpenUrlInBackground}
              className='cursor-pointer'
            />
            <Label
              htmlFor='open-url-in-blank'
              className='cursor-pointer text-foreground'
            >
              {t('options.autoDelete.background')}
            </Label>
          </div>
          <p className='mt-1 ml-6 text-sm text-muted-foreground'>
            {t('options.autoDelete.saveInBackgroundDescription')}
          </p>

          <div className='mt-6 mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='open-all-in-new-window'
              checked={settings.openAllInNewWindow}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleOpenAllInNewWindow}
              className='cursor-pointer'
            />
            <Label
              htmlFor='open-all-in-new-window'
              className='cursor-pointer text-foreground'
            >
              {t('options.autoDelete.allWindows')}
            </Label>
          </div>
          <p className='mt-1 ml-6 text-sm text-muted-foreground'>
            {t('options.autoDelete.allWindowsDescription')}
          </p>

          <div className='mt-6 mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='show-open-tabs'
              checked={settings.showOpenTabs !== false}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleShowOpenTabs}
              className='cursor-pointer'
            />
            <Label
              htmlFor='show-open-tabs'
              className='cursor-pointer text-foreground'
            >
              {t('options.showOpenTabs')}
            </Label>
          </div>
          <p className='mt-1 ml-6 text-sm text-muted-foreground'>
            {t('options.showOpenTabsDescription')}
          </p>

          <div className='mt-6 mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='show-saved-time'
              checked={settings.showSavedTime}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleShowSavedTime}
              className='cursor-pointer'
            />
            <Label
              htmlFor='show-saved-time'
              className='cursor-pointer text-foreground'
            >
              {t('options.autoDelete.savedTime')}
            </Label>
          </div>
          <p className='mt-1 ml-6 text-sm text-muted-foreground'>
            {t('options.autoDelete.savedTimeDescription')}
          </p>

          <div className='mt-4 ml-6 flex items-center gap-x-2'>
            <Checkbox
              id='show-relative-saved-time'
              checked={settings.showRelativeSavedTime}
              disabled={!settings.showSavedTime}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleRelativeSavedTime}
              className='cursor-pointer'
            />
            <Label
              htmlFor='show-relative-saved-time'
              className='cursor-pointer text-foreground peer-disabled:cursor-not-allowed peer-disabled:opacity-70'
            >
              {t('options.showRelativeSavedTime')}
            </Label>
          </div>

          <div className='mt-6 mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='confirm-delete-each'
              checked={settings.confirmDeleteEach}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleConfirmDeleteEach}
              className='cursor-pointer'
            />
            <Label
              htmlFor='confirm-delete-each'
              className='cursor-pointer text-foreground'
            >
              {t('options.autoDelete.confirmDeleteEach')}
            </Label>
          </div>
          <p className='mt-1 ml-6 text-sm text-muted-foreground'>
            {t('options.autoDelete.confirmDeleteEachDescription')}
          </p>

          <div className='mt-6 mb-4 flex items-center gap-x-2'>
            <Checkbox
              id='confirm-delete-all'
              checked={settings.confirmDeleteAll}
              // eslint-disable-next-line typescript/no-misused-promises
              onCheckedChange={handleToggleConfirmDeleteAll}
              className='cursor-pointer'
            />
            <Label
              htmlFor='confirm-delete-all'
              className='cursor-pointer text-foreground'
            >
              {t('options.autoDelete.confirmDeleteAll')}
            </Label>
          </div>
          <p className='mt-1 ml-6 text-sm text-muted-foreground'>
            {t('options.autoDelete.confirmDeleteAllDescription')}
          </p>

          <div className='mt-6 border-t border-border pt-4'>
            <p className='mb-2 text-sm text-muted-foreground'>
              {t('options.related.periodicExecutionDescription')}
            </p>
            <SettingsCrossLink
              item='periodic-execution'
              label={t('periodicExecution.title')}
            />
          </div>
        </div>

        <div
          id={OPTIONS_SECTION_IDS.excludePatterns}
          className='mb-6 scroll-mt-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5'
        >
          <h2 className='mb-4 text-xl font-semibold text-foreground'>
            {t('options.excludePatterns.title')}
          </h2>
          <div className='mb-4'>
            <Label
              htmlFor='excludePatterns'
              className='mb-2 block text-foreground'
            >
              {t('options.excludePatterns.label')}
            </Label>
            <OptionsExcludePatternInputRow
              excludePatternInput={excludePatternInput}
              onInputChange={handleExcludePatternInputChange}
              onBlur={handleBlurExcludePattern}
              // eslint-disable-next-line typescript/no-misused-promises
              onKeyDown={handleExcludePatternKeyDown}
              onAdd={handleClickAddExcludePattern}
            />
            <div className='mt-3 flex flex-wrap gap-2 rounded-md border border-border bg-background/40 p-3'>
              {activeExcludePatterns.length === 0 ? (
                <p className='text-sm text-muted-foreground'>
                  {t('options.excludePatterns.empty')}
                </p>
              ) : (
                activeExcludePatterns.map((pattern) => (
                  <OptionsExcludePatternBadge
                    key={pattern}
                    pattern={pattern}
                    // eslint-disable-next-line typescript/no-misused-promises
                    onRemove={removeExcludePattern}
                  />
                ))
              )}
            </div>
            <p className='mt-1 text-sm text-muted-foreground'>
              {t('options.excludePatterns.help')}
            </p>
          </div>
        </div>

        <div
          id={OPTIONS_SECTION_IDS.fontSize}
          className='mb-6 scroll-mt-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5'
        >
          <div className='mb-4 flex flex-wrap items-center justify-between gap-2'>
            <div className='min-w-0'>
              <h2 className='text-xl font-semibold text-foreground'>
                {t('options.previewFontSizeCustomization')}
              </h2>
              <p className='mt-1 text-sm text-muted-foreground'>
                {t('options.fontSize.description')}
              </p>
            </div>
            <Button
              variant='outline'
              size='sm'
              // eslint-disable-next-line typescript/no-misused-promises
              onClick={handleResetFontSize}
              className='flex cursor-pointer items-center gap-1'
            >
              <RotateCcw size={16} />
              {t('common.reset')}
            </Button>
          </div>

          <div className='grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_200px]'>
            <div>
              <Label
                htmlFor='font-size-range'
                className='mb-2 block text-foreground'
              >
                {t('options.fontSize.rangeLabel')}
              </Label>
              <input
                id='font-size-range'
                aria-label={t('options.fontSize.rangeLabel')}
                type='range'
                min={MIN_FONT_SIZE_PERCENT}
                max={MAX_FONT_SIZE_PERCENT}
                step={FONT_SIZE_PERCENT_STEP}
                value={fontSizeSliderValue}
                onChange={handleFontSizeSliderChange}
                onMouseUp={handleCommitFontSizeSlider}
                onTouchEnd={handleCommitFontSizeSlider}
                onBlur={handleCommitFontSizeSlider}
                onKeyUp={handleKeyUpFontSizeSlider}
                className='h-9 w-full cursor-pointer accent-primary'
              />
            </div>

            <OptionsFontSizeInputColumn
              value={fontSizeInputValue}
              onValueChange={handleFontSizeInputChange}
              onBlur={handleBlurFontSizeInput}
              onKeyDown={handleKeyDownFontSizeInput}
            />
          </div>
        </div>

        <OptionsColorSettings
          colors={settings.colors}
          onApplyPreset={handleApplyPreset}
          onColorChange={handleColorChange}
          onResetColors={handleResetColors}
          sectionId={OPTIONS_SECTION_IDS.colors}
        />

        <div className='mt-4 flex flex-wrap gap-2'>
          <Button
            type='button'
            variant='outline'
            onClick={handleClickContact}
            className='cursor-pointer'
          >
            {t('options.contact')}
          </Button>
          <Button
            type='button'
            variant='outline'
            className='cursor-pointer'
            onClick={handleClickReleaseNotes}
          >
            {t('options.releaseNotes')}
          </Button>
        </div>
        <p className='mt-2 mb-10 text-sm text-muted-foreground'>
          {t('options.contactDescription')}
        </p>
      </div>
    </div>
  )
}

const OptionsRoute = () => useOptionsRouteView()

export { OptionsRoute, OptionsRoute as OptionsPage }
