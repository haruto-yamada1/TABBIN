import type { ComponentProps, ReactNode } from 'react'
import { useCallback, useId, useMemo, useState } from 'react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { SemanticSearchService } from '@/contexts/saved-tabs/application/services/SemanticSearchService'
import { Header } from '@/contexts/saved-tabs/presentation/components/Header'
import { SemanticSearchPanel } from '@/contexts/saved-tabs/presentation/components/SemanticSearchPanel'
import { useSemanticSearch } from '@/contexts/saved-tabs/presentation/hooks/useSemanticSearch'
import { useI18n } from '@/features/i18n/context/I18nProvider'

type SavedTabsSearchViewProps = ComponentProps<typeof Header> &
  Readonly<{
    semanticSearch: SemanticSearchService | undefined
    includeParentCategories: boolean
    sourceCategories: object
    onOpenSavedTab: (id: string) => Promise<void>
    children: ReactNode
  }>

export const SavedTabsSearchView = ({
  semanticSearch,
  includeParentCategories,
  sourceCategories,
  onOpenSavedTab,
  children,
  ...headerProps
}: SavedTabsSearchViewProps) => {
  const { t } = useI18n()
  const settingsId = useId()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const { tabGroups, customProjects, currentMode, searchQuery } = headerProps
  const sourceKey = useMemo(
    () => ({ tabGroups, customProjects, sourceCategories }),
    [tabGroups, customProjects, sourceCategories],
  )
  const { state, loadError, onDismiss, onRetry, ...semantic } =
    useSemanticSearch(settingsOpen ? semanticSearch : undefined, {
      viewMode: currentMode,
      query: searchQuery,
      includeParents: includeParentCategories,
      sourceKey,
    })
  const toggleSettings = useCallback(() => {
    if (settingsOpen) {
      onDismiss()
    }
    setSettingsOpen(!settingsOpen)
  }, [onDismiss, settingsOpen])
  const onOpen = useCallback(
    (id: string) => {
      void onOpenSavedTab(id)
    },
    [onOpenSavedTab],
  )
  const showStandard = !settingsOpen || semantic.results === null

  return (
    <>
      <Header {...headerProps} showSearchSummary={showStandard} />
      {semanticSearch && (
        <div className='mb-2'>
          <Button
            type='button'
            size='sm'
            variant='outline'
            aria-expanded={settingsOpen}
            aria-controls={settingsId}
            onClick={toggleSettings}
          >
            {t('savedTabs.semanticSearch.settings')}
          </Button>
          <div id={settingsId} hidden={!settingsOpen}>
            {settingsOpen && (
              <div className='mt-2'>
                {loadError && (
                  <Alert variant='destructive' className='mb-2'>
                    <AlertDescription>
                      {t('savedTabs.semanticSearch.error.load')}
                    </AlertDescription>
                    <Button
                      type='button'
                      size='sm'
                      variant='outline'
                      className='mt-2'
                      onClick={onRetry}
                    >
                      {t('savedTabs.semanticSearch.retry')}
                    </Button>
                  </Alert>
                )}
                {state && (
                  <SemanticSearchPanel
                    {...semantic}
                    error={loadError ? null : semantic.error}
                    state={state}
                    onOpen={onOpen}
                  />
                )}
                {!state && !loadError && (
                  <output className='text-sm text-muted-foreground'>
                    {t('savedTabs.semanticSearch.loading')}
                  </output>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {showStandard && children}
    </>
  )
}
