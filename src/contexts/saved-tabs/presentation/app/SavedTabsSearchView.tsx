import { SlidersHorizontal } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { useCallback, useId, useMemo, useState } from 'react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import type { SemanticSearchService } from '@/contexts/saved-tabs/application/services/SemanticSearchService'
import { Header } from '@/contexts/saved-tabs/presentation/components/Header'
import { SemanticSearchPanel } from '@/contexts/saved-tabs/presentation/components/SemanticSearchPanel'
import { SavedTabsResponsiveLabel } from '@/contexts/saved-tabs/presentation/components/shared/SavedTabsResponsive'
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
  const settingsLabel = t('savedTabs.semanticSearch.settings')
  // eslint-disable-next-line react-perf/jsx-no-jsx-as-prop -- Header の searchActions は検索行へ任意の操作要素を渡す ReactNode 契約
  const searchActions = semanticSearch ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type='button'
          size='sm'
          variant='outline'
          aria-label={settingsLabel}
          aria-expanded={settingsOpen}
          aria-controls={settingsId}
          onClick={toggleSettings}
          className='flex h-9 shrink-0 cursor-pointer items-center gap-2'
        >
          <SlidersHorizontal size={16} />
          <SavedTabsResponsiveLabel>{settingsLabel}</SavedTabsResponsiveLabel>
        </Button>
      </TooltipTrigger>
      <TooltipContent side='top'>{settingsLabel}</TooltipContent>
    </Tooltip>
  ) : undefined

  return (
    <>
      <Header
        {...headerProps}
        showSearchSummary={showStandard}
        searchActions={searchActions}
      />
      {semanticSearch && (
        <div id={settingsId} hidden={!settingsOpen}>
          {settingsOpen && (
            <div className='mt-2 mb-2'>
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
      )}
      {showStandard && children}
    </>
  )
}
