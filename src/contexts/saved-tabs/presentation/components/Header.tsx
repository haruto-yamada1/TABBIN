import { Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { useCallback, useId, useRef, useState } from 'react'

import { KeyboardShortcutKeys } from '@/components/KeyboardShortcutKeys'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import type { SavedTabsSearchHistoryPort } from '@/contexts/saved-tabs/application/ports/SavedTabsSearchHistoryPort'
import type { GetSavedTabsPageDataQuery } from '@/contexts/saved-tabs/application/queries/GetSavedTabsPageDataQuery'
import type { AssignDomainToCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/AssignDomainToCategoryUseCase'
import type { CreateParentCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/CreateParentCategoryUseCase'
import type { DeleteParentCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/DeleteParentCategoryUseCase'
import { useSearchHistory } from '@/contexts/saved-tabs/presentation/hooks/useSearchHistory'
import type { ViewMode } from '@/contexts/saved-tabs/presentation/types/mode'
import type {
  SavedTabsCustomProjectDto as CustomProject,
  SavedTabsTabGroupDto as TabGroup,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts'
import { getAriaShortcut, keyboardShortcuts } from '@/lib/keyboardShortcuts'

import { CategoryModal } from './CategoryModal'
import { HeaderCounts } from './HeaderCounts'
import { NewProjectDialog } from './NewProjectDialog'
import { useSavedTabsResponsiveLayout } from './SavedTabsResponsiveLayoutContext'
import { SearchHistoryInput } from './SearchHistoryInput'
import { SavedTabsResponsiveLabel } from './shared/SavedTabsResponsive'
import { ViewModeToggle } from './ViewModeToggle'

const EMPTY_CUSTOM_PROJECTS: CustomProject[] = []
const noopCreateProject = () => {}
const SEARCH_SCOPE_MESSAGE = {
  custom: 'savedTabs.searchCustomScope',
  domain: 'savedTabs.searchDomainScope',
} as const

type HeaderProps = {
  tabGroups: TabGroup[]
  filteredTabGroups?: TabGroup[]
  currentMode: ViewMode
  onModeChange: (mode: ViewMode) => void
  searchQuery: string
  showSearchSummary?: boolean
  searchActions?: ReactNode
  onSearchChange: (query: string) => void
  searchHistoryPort?: SavedTabsSearchHistoryPort | undefined
  onOpenFilter?: () => void
  customProjects?: CustomProject[]
  filteredCustomProjects?: CustomProject[]
  onCreateProject?: (name: string) => void
  /**
   * `CategoryModal` 配下の `useCategoryModal` が
   * `lib/storage/categories` / `lib/storage/migration` の直叩きを
   * 避けるために必要とする依存 (issue #509)。
   * issue #510 で `parentCategoryRepository` は page data query に
   * 統合されたため、query 1 つへ集約。
   */
  getSavedTabsPageDataQuery: GetSavedTabsPageDataQuery
  createParentCategoryUseCase?: CreateParentCategoryUseCase
  deleteParentCategoryUseCase?: DeleteParentCategoryUseCase
  assignDomainToCategoryUseCase?: AssignDomainToCategoryUseCase
}

const categoryActions = (
  assignDomainToCategoryUseCase: AssignDomainToCategoryUseCase | undefined,
  createParentCategoryUseCase: CreateParentCategoryUseCase | undefined,
  deleteParentCategoryUseCase: DeleteParentCategoryUseCase | undefined,
) => ({
  ...(assignDomainToCategoryUseCase !== undefined
    ? { assignDomainToCategoryUseCase }
    : {}),
  ...(createParentCategoryUseCase !== undefined
    ? { createParentCategoryUseCase }
    : {}),
  ...(deleteParentCategoryUseCase !== undefined
    ? { deleteParentCategoryUseCase }
    : {}),
})

const getDescriptionId = (
  visible: boolean,
  query: string,
  id: string,
): string | undefined => (visible && query.trim() ? id : undefined)

export const Header = ({
  tabGroups,
  filteredTabGroups,
  currentMode,
  onModeChange,
  searchQuery,
  showSearchSummary = true,
  searchActions,
  onSearchChange,
  searchHistoryPort,
  customProjects = EMPTY_CUSTOM_PROJECTS,
  filteredCustomProjects,
  onCreateProject = noopCreateProject,
  getSavedTabsPageDataQuery,
  createParentCategoryUseCase,
  deleteParentCategoryUseCase,
  assignDomainToCategoryUseCase,
}: HeaderProps) => {
  const { t } = useI18n()
  const { isCompactLayout } = useSavedTabsResponsiveLayout()
  const [isComposing, setIsComposing] = useState(false)
  const history = useSearchHistory(searchHistoryPort, searchQuery, isComposing)
  const searchScopeId = useId()
  const descriptionId = getDescriptionId(
    showSearchSummary,
    searchQuery,
    searchScopeId,
  )
  const managementButtonRef = useRef<HTMLButtonElement>(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isCustomProjectModalOpen, setIsCustomProjectModalOpen] =
    useState(false)

  const handleOpenModal = useCallback(() => {
    setIsModalOpen(true)
  }, [])

  const handleOpenCustomProjectModal = useCallback(() => {
    setIsCustomProjectModalOpen(true)
  }, [])

  const handleCloseModal = useCallback(() => {
    setIsModalOpen(false)
  }, [])

  const restoreManagementFocus = useCallback((event: Event) => {
    event.preventDefault()
    managementButtonRef.current?.focus()
  }, [])

  const isDomain = currentMode === 'domain'
  const managementShortcut = isDomain ? 'manageCategories' : 'addProject'
  const managementLabel = t(keyboardShortcuts[managementShortcut].label)
  const handleOpenManagement = isDomain
    ? handleOpenModal
    : handleOpenCustomProjectModal
  useKeyboardShortcuts([[managementShortcut, handleOpenManagement]])

  // 件数ピル (#1134) は単一の HeaderCounts を使い、狭幅では検索バーの
  // 下段へ逃がす (#1138)。表示位置だけを切り替え、二重管理しない。
  const counts = showSearchSummary ? (
    <HeaderCounts
      currentMode={currentMode}
      searchQuery={searchQuery}
      tabGroups={tabGroups}
      filteredTabGroups={filteredTabGroups}
      customProjects={customProjects}
      filteredCustomProjects={filteredCustomProjects}
    />
  ) : null

  return (
    <div className='mb-3 flex flex-wrap items-center gap-2'>
      <div className='flex min-w-0 flex-[1_1_14rem] items-center gap-1'>
        <SearchHistoryInput
          query={searchQuery}
          entries={history.entries}
          historyError={history.error}
          descriptionId={descriptionId}
          onQueryChange={onSearchChange}
          onRemove={history.handleRemove}
          onCompositionChange={setIsComposing}
        />
        {searchActions}
      </div>
      <div className='flex shrink-0 items-center gap-1 whitespace-nowrap'>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              ref={managementButtonRef}
              variant='outline'
              size='sm'
              onClick={handleOpenManagement}
              data-tour={isDomain ? 'academy-parent-categories' : undefined}
              aria-label={managementLabel}
              aria-keyshortcuts={getAriaShortcut(managementShortcut)}
              className='flex h-9 cursor-pointer items-center gap-2'
            >
              <Plus size={16} />
              <SavedTabsResponsiveLabel>
                {managementLabel}
              </SavedTabsResponsiveLabel>
            </Button>
          </TooltipTrigger>
          <TooltipContent side='top' className='flex items-center gap-2'>
            {managementLabel}
            <KeyboardShortcutKeys shortcut={managementShortcut} />
          </TooltipContent>
        </Tooltip>
        <ViewModeToggle currentMode={currentMode} onChange={onModeChange} />
        {!isCompactLayout && counts}
      </div>
      {isCompactLayout && showSearchSummary && (
        <div data-testid='header-counts-row'>{counts}</div>
      )}
      {descriptionId && (
        <p id={descriptionId} className='w-full text-sm text-muted-foreground'>
          {t(SEARCH_SCOPE_MESSAGE[currentMode])}
        </p>
      )}
      {currentMode === 'domain' && isModalOpen && (
        <CategoryModal
          onClose={handleCloseModal}
          onCloseAutoFocus={restoreManagementFocus}
          tabGroups={tabGroups}
          {...categoryActions(
            assignDomainToCategoryUseCase,
            createParentCategoryUseCase,
            deleteParentCategoryUseCase,
          )}
          getSavedTabsPageDataQuery={getSavedTabsPageDataQuery}
        />
      )}
      <NewProjectDialog
        open={currentMode === 'custom' && isCustomProjectModalOpen}
        onOpenChange={setIsCustomProjectModalOpen}
        onCloseAutoFocus={restoreManagementFocus}
        customProjects={customProjects}
        onCreateProject={onCreateProject}
      />
    </div>
  )
}
