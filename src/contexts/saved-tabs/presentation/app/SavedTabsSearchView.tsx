import type { ComponentProps, ReactNode } from 'react'
import { useCallback, useMemo } from 'react'

import type { SemanticSearchService } from '@/contexts/saved-tabs/application/services/SemanticSearchService'
import { Header } from '@/contexts/saved-tabs/presentation/components/Header'
import { SemanticSearchPanel } from '@/contexts/saved-tabs/presentation/components/SemanticSearchPanel'
import { useSemanticSearch } from '@/contexts/saved-tabs/presentation/hooks/useSemanticSearch'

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
  const { tabGroups, customProjects, currentMode, searchQuery } = headerProps
  const sourceKey = useMemo(
    () => ({ tabGroups, customProjects, sourceCategories }),
    [tabGroups, customProjects, sourceCategories],
  )
  const { state, ...semantic } = useSemanticSearch(semanticSearch, {
    viewMode: currentMode,
    query: searchQuery,
    includeParents: includeParentCategories,
    sourceKey,
  })
  const onOpen = useCallback(
    (id: string) => {
      void onOpenSavedTab(id)
    },
    [onOpenSavedTab],
  )

  return (
    <>
      <Header {...headerProps} showSearchSummary={semantic.results === null} />
      {state && (
        <SemanticSearchPanel {...semantic} state={state} onOpen={onOpen} />
      )}
      {semantic.results === null && children}
    </>
  )
}
