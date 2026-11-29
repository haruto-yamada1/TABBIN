import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { Toaster } from '@/components/ui/sonner'
import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/createSavedTabsUseCases'
import { savedTabsDefaultUserSettings as defaultUserSettings } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDefaultsDto'
import type { SavedTabsPresentationPorts } from '@/contexts/saved-tabs/application/ports/SavedTabsPresentationPorts'
import { CategoryReorderFooter } from '@/contexts/saved-tabs/presentation/components/Footer'
import { CustomModeContainer } from '@/contexts/saved-tabs/presentation/containers/CustomModeContainer'
import { DomainModeContainer } from '@/contexts/saved-tabs/presentation/containers/DomainModeContainer'
import { useDomainModeController } from '@/contexts/saved-tabs/presentation/controllers/useDomainModeController'
import type { UseSavedTabsControllerReturn } from '@/contexts/saved-tabs/presentation/controllers/useSavedTabsController'
import { useCategoryManagement } from '@/contexts/saved-tabs/presentation/hooks/useCategoryManagement'
import { useCategorySync } from '@/contexts/saved-tabs/presentation/hooks/useCategorySync'
import { useFilteredCustomProjects } from '@/contexts/saved-tabs/presentation/hooks/useFilteredCustomProjects'
import { useProjectManagement } from '@/contexts/saved-tabs/presentation/hooks/useProjectManagement'
import { useSavedTabsSensors } from '@/contexts/saved-tabs/presentation/hooks/useSavedTabsSensors'
import { useTabData } from '@/contexts/saved-tabs/presentation/hooks/useTabData'
import {
  toSavedTabsTabGroupViewModel,
  toTabGroupFromViewModel,
} from '@/contexts/saved-tabs/presentation/mappers/SavedTabsCompatibilityViewModelMapper'
import type { ViewMode } from '@/contexts/saved-tabs/presentation/types/mode'
import type { ResolveActiveRef } from '@/contexts/saved-tabs/presentation/types/ResolveActiveRef'
import type {
  SavedTabsTabGroupDto as TabGroup,
  SavedTabsUserSettingsDto as UserSettingsDto,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import { useI18n } from '@/features/i18n/context/I18nProvider'

import {
  useProjectMoveHandlers,
  useTabGroupDeletionHandlers,
  useTabOpeningHandlers,
  useUncategorizedReorderHandlers,
} from './handlers'
import { useSelectedSavedTabsDeletion } from './handlers/useSelectedSavedTabsDeletion'
import {
  SAVED_TABS_CARD_COLLAPSE_THRESHOLD,
  SavedTabsCardCollapseContext,
  buildPresentationCategoryLookup,
  countTabGroupUrls,
  createCategorizedDisplayState,
  organizeTabGroupsWithCategories,
  shouldWaitForInitialViewMode,
  syncSavedTabsViewModeLocation,
  syncStorageChanges,
  useOpenTabsRows,
  useSavedTabsStorageSync,
} from './savedTabsApp.helpers'
import { SavedTabsSearchView } from './SavedTabsSearchView'

// eslint-disable-next-line import/no-unassigned-import
import '@/assets/global.css'

type SavedTabsAppProps = {
  readonly controller: UseSavedTabsControllerReturn
  readonly deps: SavedTabsPresentationPorts
  readonly initialViewMode?: ViewMode
  readonly isAiSidebarOpen?: boolean
  readonly onViewModeNavigate?: (mode: ViewMode) => void
  readonly resolveActiveRef: ResolveActiveRef
  readonly useCases: SavedTabsUseCases
}

// 空状態 CTA (issue #1131): MessagingPort 経由で保存を依頼する。
const useSaveAllOpenTabs = (
  messagingPort: SavedTabsPresentationPorts['messagingPort'],
) =>
  useCallback(async () => {
    const response = await messagingPort.send({ action: 'saveAllOpenTabs' })
    if (response?.status === 'error') {
      throw new Error('saveAllOpenTabs failed in background')
    }
  }, [messagingPort])

const selectCategoryManagementUseCases = (useCases: SavedTabsUseCases) => ({
  renameParentCategory: useCases.renameParentCategory,
  addDomainToParentCategory: useCases.addDomainToParentCategory,
  removeDomainFromParentCategory: useCases.removeDomainFromParentCategory,
  deleteParentCategory: useCases.deleteParentCategory,
})

const useSavedTabsAppView = ({
  controller,
  deps,
  initialViewMode,
  isAiSidebarOpen = false,
  onViewModeNavigate,
  resolveActiveRef,
  useCases: savedTabsUseCases,
}: SavedTabsAppProps) => {
  const { t } = useI18n()
  const [settings, setSettings] = useState<UserSettingsDto>(defaultUserSettings)
  const hasResolvedInitialViewModeRef = useRef(!initialViewMode)
  const previousInitialViewModeRef = useRef(initialViewMode)

  // コミット済みの設定だけを BrowserTabPort へ公開する。
  useLayoutEffect(() => {
    resolveActiveRef.current = () => !settings.openUrlInBackground
  }, [resolveActiveRef, settings.openUrlInBackground])

  // presentation 層の controller は composition root である
  // `SavedTabsPage` 側で組み立てて props 注入する。`SavedTabsApp` 側では
  // UI 派生 state のために `useDomainModeController` を controller に対して
  // 適用するだけに留め、use-case / repository / port の再生成は行わない。
  const domainController = useDomainModeController({
    controller,
  })
  const searchQuery = domainController.searchQuery
  const setSearchQuery = domainController.setSearchQuery
  // 検索 0 件時の案内から検索を解除する操作 (issue #890)。
  const handleClearSearch = useCallback(() => {
    setSearchQuery('')
  }, [setSearchQuery])

  const handleSaveAllOpenTabs = useSaveAllOpenTabs(deps.messagingPort)
  // 未分類ドメインの並び替えモード状態管理
  const [isUncategorizedReorderMode, setIsUncategorizedReorderMode] =
    useState(false)
  const [tempUncategorizedOrder, setTempUncategorizedOrder] = useState<
    TabGroup[]
  >([])

  const categoryState = useCategoryManagement({
    reorderParentCategoriesUseCase: savedTabsUseCases.reorderParentCategories,
    removeSubCategoryFromTabGroupsUseCase:
      savedTabsUseCases.removeSubCategoryFromTabGroups,
    moveDomainBetweenCategoriesUseCase:
      savedTabsUseCases.moveDomainBetweenCategories,
    reorderDomainsInCategoryUseCase: savedTabsUseCases.reorderDomainsInCategory,
    deleteParentCategoryUseCase: savedTabsUseCases.deleteParentCategory,
  })
  const tabDataState = useTabData({
    loadTabGroupsWithUrlsUseCase: savedTabsUseCases.loadTabGroupsWithUrls,
    getSavedTabsPageDataQuery: savedTabsUseCases.getSavedTabsPageData,
    getSavedTabsQuery: savedTabsUseCases.getSavedTabs,
    repairTabGroupParentCategoryIdsUseCase:
      savedTabsUseCases.repairTabGroupParentCategoryIds,
    onCategoriesLoaded: categoryState.setCategories,
    onSettingsLoaded: setSettings,
  })
  const projectState = useProjectManagement(
    savedTabsUseCases.getCustomProjects,
    savedTabsUseCases.getCustomProjectOrder,
    savedTabsUseCases.getCustomProjectUndoSnapshot,
    savedTabsUseCases.getCustomProjectRaws,
    tabDataState.tabGroups,
    settings,
    initialViewMode,
    // issue #540 範囲: `customProjectsCommandService` パラメータ
    // を撤去し、`addCategoryToProject` /
    // `removeCategoryFromProject` を含むすべての操作を
    // SavedTabsUseCases 経由の use-case 関数として渡す形へ統一。
    savedTabsUseCases.createCustomProject,
    savedTabsUseCases.deleteCustomProject,
    savedTabsUseCases.updateCustomProjectName,
    savedTabsUseCases.saveCustomProjectOrder,
    savedTabsUseCases.restoreCustomProjectsSnapshot,
    savedTabsUseCases.addUrlToCustomProject,
    savedTabsUseCases.removeUrlFromCustomProject,
    savedTabsUseCases.removeUrlsFromCustomProject,
    savedTabsUseCases.setCustomProjectUrlCategory,
    savedTabsUseCases.updateCustomProjectCategoryOrder,
    savedTabsUseCases.reorderCustomProjectUrls,
    savedTabsUseCases.renameCustomProjectCategory,
    savedTabsUseCases.updateCustomProjectKeywords,
    savedTabsUseCases.addCategoryToCustomProject,
    savedTabsUseCases.removeCategoryFromCustomProject,
  )
  const {
    categories,
    setCategories,
    categoryOrder,
    isCategoryReorderMode,
    tempCategoryOrder,
    handleDeleteCategory,
    handleDeleteEmptyCategory,
    handleCategoryDragEnd,
    handleConfirmCategoryReorder,
    handleCancelCategoryReorder,
    handleUpdateDomainsOrder,
    handleMoveDomainToCategory,
  } = categoryState
  const { tabGroups, isLoading, tabGroupsWithUrls, refreshTabGroupsWithUrls } =
    tabDataState
  const {
    customProjects,
    setCustomProjects,
    viewMode,
    viewModeRef,
    syncDomainDataToCustomProjects,
    handleViewModeChange,
    handleCreateProject,
    handleDeleteProject,
    handleRenameProject,
    handleUpdateProjectKeywords,
    handleAddUrlToProject,
    handleDeleteUrlFromProject,
    handleDeleteUrlsFromProject,
    handleDeleteSelectedUrls: handleDeleteSelectedCustomUrls,
    handleAddCategory,
    handleDeleteProjectCategory,
    handleSetUrlCategory,
    handleUpdateCategoryOrder,
    handleReorderUrls,
    handleReorderProjects,
    handleRenameCategory,
  } = projectState
  const collapseByDefault = useMemo(() => {
    const rowCount =
      viewMode === 'domain'
        ? tabGroupsWithUrls.reduce(
            (total, group) => total + countTabGroupUrls(group),
            0,
          )
        : customProjects.reduce(
            (total, project) =>
              total +
              (project.urls?.length ?? project.memberships?.length ?? 0),
            0,
          )
    return rowCount >= SAVED_TABS_CARD_COLLAPSE_THRESHOLD
  }, [viewMode, tabGroupsWithUrls, customProjects])
  const isSearching = searchQuery.trim().length > 0
  const cardCollapsePolicy = useMemo(
    () => ({ collapseByDefault, isSearching }),
    [collapseByDefault, isSearching],
  )
  const openTabsRows = useOpenTabsRows({
    enabled: viewMode === 'domain' && settings.showOpenTabs !== false,
    searchQuery,
    tabGroups,
  })
  const categoryLookup = useMemo(
    () => buildPresentationCategoryLookup(categories),
    [categories],
  )
  const { handleOpenTab, handleOpenSavedTab, handleOpenAllTabs } =
    useTabOpeningHandlers({
      savedTabsUseCases,
      deps,
      settings,
      categories,
      refreshTabGroupsWithUrls,
      setCustomProjects,
      t,
    })

  const {
    handleDeleteGroup,
    handleDeleteGroups,
    handleDeleteUrl,
    handleDeleteUrls,
    handleUpdateUrls,
  } = useTabGroupDeletionHandlers({
    isUncategorizedReorderMode,
    setTempUncategorizedOrder,
    categories,
    refreshTabGroupsWithUrls,
    savedTabsUseCases,
    setCustomProjects,
    setCategories,
    t,
  })

  const sensors = useSavedTabsSensors()
  const handleDeleteSelectedUrls = useSelectedSavedTabsDeletion({
    savedTabsUseCases,
    refreshTabGroupsWithUrls,
    setCustomProjects,
    setCategories,
    t,
  })

  // タブグループをカテゴリごとに整理する関数を強化
  const organizeTabGroups = useCallback((): {
    categorized: Record<string, TabGroup[]>
    uncategorized: TabGroup[]
  } => {
    const organized = organizeTabGroupsWithCategories({
      categoryLookup,
      enableCategories: settings.enableCategories,
      searchQuery,
      tabGroupsWithUrls: tabGroupsWithUrls.map(toTabGroupFromViewModel),
    })
    return {
      categorized: Object.fromEntries(
        Object.entries(organized.categorized).map(([id, groups]) => [
          id,
          groups.map(toSavedTabsTabGroupViewModel),
        ]),
      ),
      uncategorized: organized.uncategorized.map(toSavedTabsTabGroupViewModel),
    }
  }, [
    tabGroupsWithUrls,
    categoryLookup,
    settings.enableCategories,
    searchQuery,
  ])

  // TabGroupsWithUrls と categories が変わったとき、カテゴリ割り当ての不一致を
  // ストレージに反映するための副作用。同期本体は custom hook
  // `useCategorySync` 側に切り出してあり、effect 内のクロージャに catch 句の
  // `error` 変数が残らないため `react-doctor/no-pass-data-to-parent` が誤検出
  // しない設計。
  const syncCategoryAssignments = useCategorySync(savedTabsUseCases)
  useEffect(() => {
    if (!settings.enableCategories) {
      return
    }
    if (tabGroupsWithUrls.length === 0 || categories.length === 0) {
      return
    }
    void syncCategoryAssignments()
  }, [
    tabGroupsWithUrls,
    categories,
    categoryLookup,
    settings.enableCategories,
    syncCategoryAssignments,
  ])

  // 検索・フィルタ適用後のグループを整理（メモ化）
  const { categorized, uncategorized } = useMemo(
    () => organizeTabGroups(),
    [organizeTabGroups],
  )

  const {
    handleCancelUncategorizedReorder,
    handleUncategorizedDragEnd,
    handleConfirmUncategorizedReorder,
  } = useUncategorizedReorderHandlers({
    isUncategorizedReorderMode,
    setIsUncategorizedReorderMode,
    tempUncategorizedOrder,
    setTempUncategorizedOrder,
    uncategorized,
    categorized,
    refreshTabGroupsWithUrls,
    savedTabsUseCases,
    t,
  })
  console.log('表示判定デバッグ:')
  console.log('- categorized:', categorized)
  console.log('- uncategorized:', uncategorized)

  const [customSearchRevision, setCustomSearchRevision] = useState(0)
  const filteredCustomProjectsResult = useFilteredCustomProjects(
    savedTabsUseCases,
    customProjects,
    viewMode === 'custom' ? searchQuery : '',
    {
      storageRevision: customSearchRevision,
      defaultUncategorizedName: t('savedTabs.uncategorized'),
    },
  )
  const filteredCustomProjects = filteredCustomProjectsResult.projects

  // 表示判定・表示用整形は `createCategorizedDisplayState` へ移設（issue #504）。
  // domain / chrome API / storage に依存しない pure 関数として
  // `presentation/lib/categorized-display.ts` に切り出し済み。
  // `filteredCustomProjects` は `useFilteredCustomProjects` hook 内で
  // 非同期 filter された値（customProjects / searchQuery / savedTabsUseCases
  // 変更時に更新）。
  const {
    hasContentTabGroups,
    hasVisibleCategoryGroups,
    headerFilteredTabGroups,
    shouldShowUncategorizedList,
    shouldShowUncategorizedSectionHeader,
    uncategorizedForDisplay,
  } = useMemo(
    () =>
      createCategorizedDisplayState({
        categorized,
        enableCategories: settings.enableCategories,
        filteredCustomProjects,
        isUncategorizedReorderMode,
        searchQuery,
        tempUncategorizedOrder,
        uncategorized,
        viewMode,
      }),
    [
      categorized,
      settings.enableCategories,
      filteredCustomProjects,
      isUncategorizedReorderMode,
      searchQuery,
      tempUncategorizedOrder,
      uncategorized,
      viewMode,
    ],
  )

  const handleDeleteUrlFromCustomMode = useCallback(
    async (projectId: string, url: string) => {
      await handleDeleteUrlFromProject(projectId, url)
    },
    [handleDeleteUrlFromProject],
  )
  const handleDeleteCategoryWithRefresh = useCallback(
    async (groupId: string, categoryName: string) =>
      handleDeleteCategory(groupId, categoryName, refreshTabGroupsWithUrls),
    [handleDeleteCategory, refreshTabGroupsWithUrls],
  )

  useSavedTabsStorageSync(
    deps.storageChangePort,
    async (changes) => {
      if (changes.some((change) => change.key === 'urls')) {
        // URL metadata can change without changing any project membership.
        setCustomSearchRevision((revision) => revision + 1)
        const pageData = await savedTabsUseCases.getSavedTabsPageData()
        await refreshTabGroupsWithUrls(
          pageData.tabGroups.map(toSavedTabsTabGroupViewModel),
        )
        setCategories([...pageData.parentCategories])
        setSettings(pageData.userSettings)
        await syncDomainDataToCustomProjects()
      }
      await syncStorageChanges({
        changes: changes.filter((change) => change.key !== 'urls'),
        refreshTabGroupsWithUrls,
        setCategories,
        setCustomProjects,
        setSettings,
        syncDomainDataToCustomProjects,
        viewModeRef,
      })
    },
    !isLoading,
  )

  useEffect(() => {
    if (previousInitialViewModeRef.current !== initialViewMode) {
      previousInitialViewModeRef.current = initialViewMode
      hasResolvedInitialViewModeRef.current = !initialViewMode
    }
    if (
      shouldWaitForInitialViewMode({
        hasResolvedInitialViewMode: hasResolvedInitialViewModeRef.current,
        ...(initialViewMode !== undefined ? { initialViewMode } : {}),
        viewMode,
      })
    ) {
      return
    }

    if (initialViewMode && !hasResolvedInitialViewModeRef.current) {
      hasResolvedInitialViewModeRef.current = true
    }

    syncSavedTabsViewModeLocation({
      ...(onViewModeNavigate !== undefined ? { onViewModeNavigate } : {}),
      viewMode,
    })
  }, [initialViewMode, onViewModeNavigate, viewMode])

  const { handleMoveUrlBetweenProjects } = useProjectMoveHandlers({
    savedTabsUseCases,
    setCustomProjects,
    t,
  })

  // カテゴリ間でURLを移動するハンドラ
  const handleMoveUrlsBetweenCategories = useCallback(async () => {}, [])
  const customProjectsForDisplay = filteredCustomProjects
  const shouldShowCategoryReorderFooter =
    isCategoryReorderMode && viewMode === 'domain'
  const categoryOrderForDisplay = isCategoryReorderMode
    ? tempCategoryOrder
    : categoryOrder
  const domainState = useMemo(
    () => ({
      hasVisibleCategoryGroups,
      isCategoryReorderMode,
      isLoading,
      isUncategorizedReorderMode,
      shouldShowUncategorizedList,
      shouldShowUncategorizedSectionHeader,
    }),
    [
      hasVisibleCategoryGroups,
      isCategoryReorderMode,
      isLoading,
      isUncategorizedReorderMode,
      shouldShowUncategorizedList,
      shouldShowUncategorizedSectionHeader,
    ],
  )
  const categoryManagementModalDeps = useMemo(
    () => ({
      categoryAssignmentPort: deps.categoryAssignmentPort,
      getSavedTabsPageDataQuery: savedTabsUseCases.getSavedTabsPageData,
    }),
    [deps.categoryAssignmentPort, savedTabsUseCases.getSavedTabsPageData],
  )
  const categoryManagementModalUseCases = useMemo(
    () => selectCategoryManagementUseCases(savedTabsUseCases),
    [savedTabsUseCases],
  )
  const mainContent =
    viewMode === 'domain' ? (
      <DomainModeContainer
        state={domainState}
        settings={settings}
        categories={categories}
        categorized={categorized}
        categoryOrderForDisplay={categoryOrderForDisplay}
        tabGroups={tabGroups}
        searchQuery={searchQuery}
        sensors={sensors}
        handleCategoryDragEnd={handleCategoryDragEnd}
        handleOpenAllTabs={handleOpenAllTabs}
        handleDeleteGroup={handleDeleteGroup}
        handleDeleteGroups={handleDeleteGroups}
        handleDeleteUrl={handleDeleteUrl}
        handleDeleteUrls={handleDeleteUrls}
        handleDeleteSelectedUrls={handleDeleteSelectedUrls}
        handleOpenTab={handleOpenTab}
        handleUpdateUrls={handleUpdateUrls}
        handleUpdateDomainsOrder={handleUpdateDomainsOrder}
        handleMoveDomainToCategory={handleMoveDomainToCategory}
        handleDeleteCategory={handleDeleteCategoryWithRefresh}
        handleCancelUncategorizedReorder={handleCancelUncategorizedReorder}
        handleConfirmUncategorizedReorder={handleConfirmUncategorizedReorder}
        uncategorizedForDisplay={uncategorizedForDisplay}
        handleUncategorizedDragEnd={handleUncategorizedDragEnd}
        hasContentTabGroupsCount={hasContentTabGroups.length}
        onClearSearch={handleClearSearch}
        onDeleteEmptyCategory={handleDeleteEmptyCategory}
        onSaveAllOpenTabs={handleSaveAllOpenTabs}
        reorderTabGroupUrlsUseCase={savedTabsUseCases.reorderTabGroupUrls}
        openTabsRows={openTabsRows}
        renameParentCategoryUseCase={savedTabsUseCases.renameParentCategory}
        categoryManagementModalDeps={categoryManagementModalDeps}
        categoryManagementModalUseCases={categoryManagementModalUseCases}
      />
    ) : (
      <CustomModeContainer
        isLoading={isLoading}
        projects={customProjectsForDisplay}
        settings={settings}
        handleOpenUrl={handleOpenTab}
        handleDeleteUrl={handleDeleteUrlFromCustomMode}
        handleDeleteUrlsFromProject={handleDeleteUrlsFromProject}
        handleAddUrl={handleAddUrlToProject}
        handleCreateProject={handleCreateProject}
        handleDeleteProject={handleDeleteProject}
        handleRenameProject={handleRenameProject}
        handleUpdateProjectKeywords={handleUpdateProjectKeywords}
        handleAddCategory={handleAddCategory}
        handleDeleteCategory={handleDeleteProjectCategory}
        handleSetUrlCategory={handleSetUrlCategory}
        handleUpdateCategoryOrder={handleUpdateCategoryOrder}
        handleReorderUrls={handleReorderUrls}
        handleOpenAllUrls={handleOpenAllTabs}
        handleDeleteSelectedUrls={handleDeleteSelectedCustomUrls}
        handleMoveUrlBetweenProjects={handleMoveUrlBetweenProjects}
        handleMoveUrlsBetweenCategories={handleMoveUrlsBetweenCategories}
        handleReorderProjects={handleReorderProjects}
        handleRenameCategory={handleRenameCategory}
        getProjectUrlsUseCase={savedTabsUseCases.getProjectUrls}
        searchQuery={searchQuery}
        onClearSearch={handleClearSearch}
        totalProjectsCount={customProjects.length}
        isSearchFilterSettled={filteredCustomProjectsResult.isSettled}
      />
    )
  // ドメインモードの空状態では、空表示をヘッダーを含めた画面全体の
  // 垂直中央に配置するため、レイアウトを空表示 (absolute inset-0) の
  // 配置基準にする (issue #1131 フォローアップ)。タブがある通常表示の
  // レイアウトには影響しないよう、空状態のときだけ有効にする。
  const isDomainEmptyState =
    viewMode === 'domain' && hasContentTabGroups.length === 0
  return (
    <>
      <Toaster />
      <div
        data-testid='saved-tabs-layout'
        className={`${
          isAiSidebarOpen
            ? 'min-h-screen w-full'
            : 'container mx-auto min-h-screen'
        } py-2${isDomainEmptyState ? ' relative' : ''}`}
      >
        <h1 className='sr-only'>{t('sidebar.tabList')}</h1>
        <SavedTabsSearchView
          semanticSearch={savedTabsUseCases.semanticSearch}
          includeParentCategories={settings.enableCategories}
          sourceCategories={categories}
          onOpenSavedTab={handleOpenSavedTab}
          tabGroups={tabGroups}
          filteredTabGroups={headerFilteredTabGroups}
          customProjects={customProjects}
          filteredCustomProjects={filteredCustomProjects}
          // eslint-disable-next-line typescript/no-misused-promises
          onCreateProject={handleCreateProject}
          currentMode={viewMode}
          // eslint-disable-next-line typescript/no-misused-promises
          onModeChange={handleViewModeChange}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchHistoryPort={deps.searchHistoryPort}
          getSavedTabsPageDataQuery={savedTabsUseCases.getSavedTabsPageData}
          createParentCategoryUseCase={savedTabsUseCases.createParentCategory}
          deleteParentCategoryUseCase={savedTabsUseCases.deleteParentCategory}
          assignDomainToCategoryUseCase={
            savedTabsUseCases.assignDomainToCategory
          }
        >
          <SavedTabsCardCollapseContext value={cardCollapsePolicy}>
            {mainContent}
          </SavedTabsCardCollapseContext>
        </SavedTabsSearchView>
        {shouldShowCategoryReorderFooter && (
          <CategoryReorderFooter
            // eslint-disable-next-line typescript/no-misused-promises
            onConfirmCategoryReorder={handleConfirmCategoryReorder}
            onCancelCategoryReorder={handleCancelCategoryReorder}
          />
        )}
      </div>
    </>
  )
}

const SavedTabsApp = (props: SavedTabsAppProps) => useSavedTabsAppView(props)

// eslint-disable-next-line react/only-export-components -- useSavedTabsAppView is exported for testing the view in isolation
export { SavedTabsApp, useSavedTabsAppView }
