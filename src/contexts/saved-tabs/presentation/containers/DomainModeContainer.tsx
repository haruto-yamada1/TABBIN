import { DndContext as DndKitContext, closestCenter } from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Check, X } from 'lucide-react'
import { useCallback, useMemo } from 'react'
import type { ComponentProps } from 'react'

import { Button } from '@/components/ui/button'
import { LoadingState } from '@/components/ui/loading-state'
import { Tooltip, TooltipTrigger } from '@/components/ui/tooltip'
import { savedTabsDefaultUserSettings as defaultUserSettings } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDefaultsDto'
import type { RenameParentCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/RenameParentCategoryUseCase'
import type { ReorderTabGroupUrlsUseCase } from '@/contexts/saved-tabs/application/use-cases/ReorderTabGroupUrlsUseCase'
import { CategoryGroup } from '@/contexts/saved-tabs/presentation/components/CategoryGroup'
import type {
  CategoryManagementModalDeps,
  CategoryManagementModalUseCases,
} from '@/contexts/saved-tabs/presentation/components/CategoryManagementModal'
import { EmptyCategoriesCleanup } from '@/contexts/saved-tabs/presentation/components/EmptyCategoriesCleanup'
import { OpenTabsSection } from '@/contexts/saved-tabs/presentation/components/OpenTabsSection'
import { parentHeaderRef } from '@/contexts/saved-tabs/presentation/components/savedTabsPresentationLayout.helpers'
import {
  SavedTabsEmptyState,
  SearchNoResultsNotice,
} from '@/contexts/saved-tabs/presentation/components/SearchNoResultsNotice'
import {
  SavedTabsSelectionProvider,
  useSavedTabsMarkdownCopyHandler,
} from '@/contexts/saved-tabs/presentation/components/selection/SavedTabsSelectionProvider'
import type { SavedTabSelectionItem } from '@/contexts/saved-tabs/presentation/components/selection/SavedTabsSelectionProvider'
import { CardGroupActions } from '@/contexts/saved-tabs/presentation/components/shared/CardGroupActions'
import { LabeledCountBadge } from '@/contexts/saved-tabs/presentation/components/shared/LabeledCountBadge'
import {
  SavedTabsResponsiveLabel,
  SavedTabsResponsiveTooltipContent,
} from '@/contexts/saved-tabs/presentation/components/shared/SavedTabsResponsive'
import { SortableDomainCard } from '@/contexts/saved-tabs/presentation/components/SortableDomainCard'
import { useDndAccessibility } from '@/contexts/saved-tabs/presentation/hooks/useDndAccessibility'
import { getScopedNounActionLabel } from '@/contexts/saved-tabs/presentation/lib/accessibility'
import type {
  SavedTabsParentCategoryDto as ParentCategory,
  SavedTabsTabGroupDto as TabGroup,
  SavedTabsUserSettingsDto as UserSettingsDto,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import { useI18n } from '@/features/i18n/context/I18nProvider'

const BULK_OPEN_THRESHOLD = 10
const EMPTY_TAB_GROUPS: TabGroup[] = []

const UncategorizedReorderActions = ({
  handleCancelReorder,
  handleConfirmReorder,
  t,
}: {
  handleCancelReorder: () => void
  handleConfirmReorder: () => void | Promise<void>
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
}) => {
  const handleConfirmClick = useCallback(() => {
    void handleConfirmReorder()
  }, [handleConfirmReorder])

  return (
    <div className='pointer-events-auto ml-auto flex shrink-0 flex-wrap justify-end gap-1.5 sm:gap-2'>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant='outline'
            size='sm'
            onClick={handleCancelReorder}
            className='flex cursor-pointer items-center gap-1'
            aria-label={t('savedTabs.reorder.cancelAria')}
          >
            <X size={14} />
            <SavedTabsResponsiveLabel>
              {t('savedTabs.reorder.cancel')}
            </SavedTabsResponsiveLabel>
          </Button>
        </TooltipTrigger>
        <SavedTabsResponsiveTooltipContent side='top'>
          {t('savedTabs.reorder.cancelAria')}
        </SavedTabsResponsiveTooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant='default'
            size='sm'
            onClick={handleConfirmClick}
            className='flex cursor-pointer items-center gap-1'
            aria-label={t('savedTabs.reorder.confirmAria')}
          >
            <Check size={14} />
            <SavedTabsResponsiveLabel>
              {t('savedTabs.reorder.confirm')}
            </SavedTabsResponsiveLabel>
          </Button>
        </TooltipTrigger>
        <SavedTabsResponsiveTooltipContent side='top'>
          {t('savedTabs.reorder.confirmAria')}
        </SavedTabsResponsiveTooltipContent>
      </Tooltip>
    </div>
  )
}

type DndSensors = NonNullable<ComponentProps<typeof DndKitContext>['sensors']>

type DomainModeContainerProps = {
  state: {
    hasVisibleCategoryGroups: boolean
    isCategoryReorderMode: boolean
    isLoading: boolean
    isUncategorizedReorderMode: boolean
    shouldShowUncategorizedList: boolean
    shouldShowUncategorizedSectionHeader: boolean
  }
  settings: UserSettingsDto
  categories: ParentCategory[]
  categorized: Record<string, TabGroup[]>
  categoryOrderForDisplay: string[]
  tabGroups: TabGroup[]
  searchQuery: string
  sensors: DndSensors
  handleCategoryDragEnd: (event: DragEndEvent) => void
  handleOpenAllTabs: (urls: { url: string; title: string }[]) => Promise<void>
  handleDeleteGroup: (id: string) => Promise<void>
  handleDeleteGroups?: (ids: string[]) => Promise<void>
  handleDeleteUrl: (groupId: string, url: string) => Promise<void>
  handleDeleteUrls?: (groupId: string, urls: string[]) => Promise<void>
  handleDeleteSelectedUrls?: (items: SavedTabSelectionItem[]) => Promise<void>
  handleOpenTab: (url: string) => Promise<void>
  handleUpdateUrls: (
    groupId: string,
    updatedUrls: TabGroup['urls'],
  ) => Promise<void>
  handleUpdateDomainsOrder: (
    categoryId: string,
    updatedDomains: TabGroup[],
  ) => Promise<void>
  handleMoveDomainToCategory: (
    domainId: string,
    fromCategoryId: string | null,
    toCategoryId: string,
    tabGroups: TabGroup[],
  ) => Promise<void>
  handleDeleteCategory: (groupId: string, categoryName: string) => Promise<void>
  handleCancelUncategorizedReorder: () => void
  handleConfirmUncategorizedReorder: () => Promise<void>
  uncategorizedForDisplay: TabGroup[]
  handleUncategorizedDragEnd: (event: DragEndEvent) => void
  hasContentTabGroupsCount: number
  /** 検索解除操作 (issue #890)。検索 0 件時の案内から呼ばれる。 */
  onClearSearch?: () => void
  /** 空カテゴリの削除 (issue #898)。整理候補の確認後に呼ばれる。 */
  onDeleteEmptyCategory?: (categoryId: string) => Promise<void>
  /**
   * 空状態 CTA「このウィンドウのタブをすべて保存」(issue #1131)。
   * background の既存キャプチャフローへ委譲する。未指定のときは
   * CTA を出さず従来の空表示にする。保存タブが 1 件以上ある状態では
   * CTA を表示しない (CodeRabbit 指摘対応: 検索で 0 件でも保存済み
   * がある場合は空状態の前提を満たさないため)。
   */
  onSaveAllOpenTabs?: (() => Promise<void>) | undefined
  reorderTabGroupUrlsUseCase: ReorderTabGroupUrlsUseCase
  /**
   * 「今開いているタブ」行。コンテンツ最上部に表示する。空または未指定の
   * ときはセクションを出さない (issue: currently open tabs)。
   */
  openTabsRows?: ComponentProps<typeof OpenTabsSection>['rows']
  /**
   * 親カテゴリリネーム use-case（issue #502）。
   */
  renameParentCategoryUseCase: RenameParentCategoryUseCase
  /**
   * `CategoryManagementModal` の repository 群。`chrome.storage.local`
   * 直叩きを置換（issue #502）。
   */
  categoryManagementModalDeps: CategoryManagementModalDeps
  /**
   * `CategoryManagementModal` が直接実行する use-case 群。
   * 旧 `onCategoryUpdate` コールバックを置換（issue #502）。
   */
  categoryManagementModalUseCases: CategoryManagementModalUseCases
}

const getVisibleGroupUrls = (group: TabGroup): string[] =>
  (group.urls ?? []).map((item) => item.url)

/** 設定だけが残る URL 0件のサイトは、保存タブとして数えない (#1347)。 */
const countGroupsWithUrls = (groups: readonly TabGroup[]): number =>
  groups.filter((group) => (group.urls ?? group.memberships ?? []).length > 0)
    .length

type SearchNoResults = {
  query: string
  handleClearSearch: () => void
}

/**
 * 検索で 0 件になった場合だけ「保存データなし」と区別した案内を出す
 * ための判定 (issue #890)。保存データ自体がない場合や、「今開いている
 * タブ」に一致がある場合は従来表示のままにするため undefined を返す。
 */
const resolveSearchNoResults = ({
  hasContentTabGroupsCount,
  onClearSearch,
  openTabsRows,
  searchQuery,
  tabGroupsCount,
}: {
  hasContentTabGroupsCount: number
  onClearSearch: (() => void) | undefined
  openTabsRows: ComponentProps<typeof OpenTabsSection>['rows'] | undefined
  searchQuery: string
  tabGroupsCount: number
}): SearchNoResults | undefined => {
  const query = searchQuery.trim()
  if (
    onClearSearch === undefined ||
    query.length === 0 ||
    hasContentTabGroupsCount > 0 ||
    tabGroupsCount === 0 ||
    (openTabsRows?.length ?? 0) > 0
  ) {
    return undefined
  }
  return { handleClearSearch: onClearSearch, query }
}
const deleteVisibleUrlsForGroups = async (
  groups: TabGroup[],
  handleDeleteUrls: (groupId: string, urls: string[]) => Promise<void>,
): Promise<void> => {
  await Promise.all(
    groups.map(async (group) => {
      const visibleUrls = getVisibleGroupUrls(group)
      if (visibleUrls.length === 0) {
        return
      }
      await handleDeleteUrls(group.id, visibleUrls)
    }),
  )
}

type UncategorizedDomainSectionState = {
  showSavedTime: boolean
  showRelativeSavedTime: boolean
  shouldShowSectionHeader: boolean
  hasVisibleCategoryGroups: boolean
  confirmDeleteAll: boolean
  isReorderMode: boolean
  shouldShowList: boolean
}

type UncategorizedDomainSectionProps = {
  state: UncategorizedDomainSectionState
  displayedDomainCount: number
  displayedTabCount: number
  targetName: string
  handleOpenAll: () => void
  handleDeleteAll: () => Promise<void>
  handleCancelReorder: () => void
  handleConfirmReorder: () => Promise<void>
  sensors: DndSensors
  handleDragEnd: (event: DragEndEvent) => void
  uncategorizedForDisplay: TabGroup[]
  handleOpenAllTabs: (urls: { url: string; title: string }[]) => Promise<void>
  handleDeleteGroup: (id: string) => Promise<void>
  handleDeleteGroups?: (ids: string[]) => Promise<void>
  handleDeleteUrl: (groupId: string, url: string) => Promise<void>
  handleDeleteUrls?: (groupId: string, urls: string[]) => Promise<void>
  handleOpenTab: (url: string) => Promise<void>
  handleUpdateUrls: (
    groupId: string,
    urls: TabGroup['urls'],
  ) => void | Promise<void>
  handleDeleteCategory?: (groupId: string, categoryName: string) => void
  searchQuery: string
  hasContentCount: number
  /**
   * 保存タブグループの総数 (検索フィルタ前)。空状態 CTA は保存タブ
   * 0 件のときにだけ表示するため、検索で 0 件になった場合と区別する
   * (CodeRabbit 指摘対応)。
   */
  savedTabGroupsCount: number
  /**
   * 検索中かつ保存データがあるのに表示が 0 件のとき、空表示の代わりに
   * 検索語と解除操作を示すための情報 (issue #890)。未指定または条件を
   * 満たさないときは従来の「保存タブなし」表示を使う。
   */
  searchNoResults: SearchNoResults | undefined
  reorderTabGroupUrlsUseCase: ReorderTabGroupUrlsUseCase
  /** 空状態 CTA の保存操作 (issue #1131)。未指定時は CTA を出さない。 */
  onSaveAllOpenTabs?: (() => Promise<void>) | undefined
}

const UncategorizedDomainSection = ({
  state: {
    shouldShowSectionHeader,
    hasVisibleCategoryGroups,
    confirmDeleteAll,
    showSavedTime,
    showRelativeSavedTime,
    isReorderMode,
    shouldShowList,
  },
  displayedDomainCount,
  displayedTabCount,
  targetName,
  handleOpenAll,
  handleDeleteAll,
  handleCancelReorder,
  handleConfirmReorder,
  sensors,
  handleDragEnd,
  uncategorizedForDisplay,
  handleOpenAllTabs,
  handleDeleteGroup,
  handleDeleteGroups,
  handleDeleteUrl,
  handleDeleteUrls,
  handleOpenTab,
  handleUpdateUrls,
  handleDeleteCategory,
  searchQuery,
  hasContentCount,
  savedTabGroupsCount,
  searchNoResults,
  reorderTabGroupUrlsUseCase,
  onSaveAllOpenTabs,
}: UncategorizedDomainSectionProps) => {
  const { t } = useI18n()
  const accessibility = useDndAccessibility()
  const uncategorizedSettings = useMemo(
    () => ({
      ...defaultUserSettings,
      confirmDeleteAll,
      showSavedTime,
      showRelativeSavedTime,
    }),
    [confirmDeleteAll, showSavedTime, showRelativeSavedTime],
  )

  const uncategorizedDomainIds = useMemo(
    () => uncategorizedForDisplay.map((group) => group.id),
    [uncategorizedForDisplay],
  )
  const handleDeleteGroupsForCard = useCallback(
    (ids: string[]) => {
      void handleDeleteGroups?.(ids)
    },
    [handleDeleteGroups],
  )

  return (
    <div
      data-saved-tabs-scroll-target={
        shouldShowSectionHeader ? 'parent' : undefined
      }
    >
      {shouldShowSectionHeader && (
        <div
          className={`sticky top-[max(0px,calc(var(--saved-selection-height,0px)-1px))] z-50 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-x border-transparent bg-card px-2 py-1 sm:px-3 sm:py-2 ${hasVisibleCategoryGroups ? 'mt-6' : 'mt-2'}`}
          ref={parentHeaderRef}
          data-testid='uncategorized-section-header'
        >
          <div className='flex min-w-0 flex-[1_1_14rem] flex-wrap items-center gap-x-2 gap-y-1 max-sm:contents'>
            <h2 className='min-w-0 flex-auto text-xl font-semibold text-balance wrap-anywhere text-foreground max-sm:basis-full sm:max-w-max'>
              {t('savedTabs.uncategorizedDomainsTitle')}
            </h2>
            {displayedDomainCount > 0 && (
              <div className='flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground max-sm:min-w-0 max-sm:flex-1'>
                <LabeledCountBadge
                  count={displayedTabCount}
                  label={t('savedTabs.sortableCategory.tabCountLabel')}
                />
                <LabeledCountBadge
                  count={displayedDomainCount}
                  label={t('savedTabs.domainCountLabel')}
                />
              </div>
            )}
          </div>

          <div className='ml-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2'>
            {displayedDomainCount > 0 && (
              <CardGroupActions
                onOpenAll={handleOpenAll}
                // eslint-disable-next-line typescript/no-misused-promises
                onDeleteAll={handleDeleteAll}
                openAllAriaLabel={getScopedNounActionLabel(
                  t,
                  targetName,
                  t('savedTabs.openAllTabs'),
                )}
                openAllTooltip={getScopedNounActionLabel(
                  t,
                  targetName,
                  t('savedTabs.openAllTabs'),
                )}
                deleteAllAriaLabel={getScopedNounActionLabel(
                  t,
                  targetName,
                  t('savedTabs.deleteAllTabs'),
                )}
                deleteAllTooltip={getScopedNounActionLabel(
                  t,
                  targetName,
                  t('savedTabs.deleteAllTabs'),
                )}
                onConfirmOpenAll={displayedTabCount >= BULK_OPEN_THRESHOLD}
                onConfirmDeleteAll={confirmDeleteAll}
                openAllThreshold={10}
                openAllCount={displayedTabCount}
                openAllConfirmDescription={t(
                  'savedTabs.openAllConfirmDescriptionWithName',
                  undefined,
                  {
                    count: String(displayedTabCount),
                    name: targetName,
                  },
                )}
                itemName={t('savedTabs.uncategorizedDomainsTitle')}
                warningMessage={t('savedTabs.domain.deleteAllWarning')}
                deleteAllConfirmDescription={t(
                  'savedTabs.deleteAllConfirmDescriptionWithCount',
                  undefined,
                  {
                    categoryName: targetName,
                    count: String(displayedTabCount),
                  },
                )}
              />
            )}

            {isReorderMode && (
              <UncategorizedReorderActions
                handleCancelReorder={handleCancelReorder}
                handleConfirmReorder={handleConfirmReorder}
                t={t}
              />
            )}
          </div>
        </div>
      )}

      {shouldShowList && (
        <DndKitContext
          accessibility={accessibility}
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={uncategorizedDomainIds}
            strategy={verticalListSortingStrategy}
          >
            <div className='mt-2 flex flex-col gap-1'>
              {uncategorizedForDisplay.map((group) => (
                <SortableDomainCard
                  group={group}
                  // eslint-disable-next-line typescript/no-misused-promises
                  handleOpenAllTabs={handleOpenAllTabs}
                  // eslint-disable-next-line typescript/no-misused-promises
                  handleDeleteGroup={handleDeleteGroup}
                  {...(handleDeleteGroups !== undefined
                    ? { handleDeleteGroups: handleDeleteGroupsForCard }
                    : {})}
                  // eslint-disable-next-line typescript/no-misused-promises
                  handleDeleteUrl={handleDeleteUrl}
                  {...(handleDeleteUrls !== undefined
                    ? { handleDeleteUrls }
                    : {})}
                  // eslint-disable-next-line typescript/no-misused-promises
                  handleOpenTab={handleOpenTab}
                  handleUpdateUrls={handleUpdateUrls}
                  {...(handleDeleteCategory !== undefined
                    ? { handleDeleteCategory }
                    : {})}
                  settings={uncategorizedSettings}
                  isReorderMode={isReorderMode}
                  searchQuery={searchQuery}
                  reorderTabGroupUrlsUseCase={reorderTabGroupUrlsUseCase}
                  key={group.id}
                />
              ))}
            </div>
          </SortableContext>
        </DndKitContext>
      )}

      {hasContentCount === 0 &&
        (searchNoResults ? (
          <SearchNoResultsNotice
            query={searchNoResults.query}
            onClearSearch={searchNoResults.handleClearSearch}
          />
        ) : (
          <SavedTabsEmptyState
            // 空表示はヘッダーを含めた画面全体の垂直中央に配置する
            // (issue #1131 フォローアップ)。配置基準は SavedTabsApp が
            // 空状態のときだけ付与する relative なレイアウト。
            centerInViewport
            onSaveAllOpenTabs={
              savedTabGroupsCount === 0 ? onSaveAllOpenTabs : undefined
            }
          />
        ))}
    </div>
  )
}

type EmptyCategoriesCleanupSectionProps = {
  categories: ParentCategory[]
  enableCategories: boolean
  onDeleteEmptyCategory: ((categoryId: string) => Promise<void>) | undefined
  searchQuery: string
  hasContentTabGroupsCount: number
}

/**
 * 空カテゴリの整理候補セクション (issue #898)。カテゴリ機能が有効で、
 * 検索中でなく、削除ハンドラがある場合だけ候補を提示する。保存タブが
 * 0 件のときは空表示が画面全体の中央に absolute 配置されるため通常
 * フローのこのセクションと重なるので、その場合は表示しない。
 */
const EmptyCategoriesCleanupSection = ({
  categories,
  enableCategories,
  onDeleteEmptyCategory,
  searchQuery,
  hasContentTabGroupsCount,
}: EmptyCategoriesCleanupSectionProps) => {
  const emptyCategories = useMemo(
    () => categories.filter((category) => category.collections.length === 0),
    [categories],
  )
  if (
    !enableCategories ||
    searchQuery.trim().length > 0 ||
    onDeleteEmptyCategory === undefined ||
    emptyCategories.length === 0 ||
    hasContentTabGroupsCount === 0
  ) {
    return null
  }
  return (
    <EmptyCategoriesCleanup
      categories={emptyCategories}
      onDeleteCategory={onDeleteEmptyCategory}
    />
  )
}

export const DomainModeContainer = ({
  state,
  settings,
  categories,
  categorized,
  categoryOrderForDisplay,
  tabGroups,
  searchQuery,
  sensors,
  handleCategoryDragEnd,
  handleOpenAllTabs,
  handleDeleteGroup,
  handleDeleteGroups,
  handleDeleteUrl,
  handleDeleteUrls,
  handleDeleteSelectedUrls,
  handleOpenTab,
  handleUpdateUrls,
  handleUpdateDomainsOrder,
  handleMoveDomainToCategory,
  handleDeleteCategory,
  handleCancelUncategorizedReorder,
  handleConfirmUncategorizedReorder,
  uncategorizedForDisplay,
  handleUncategorizedDragEnd,
  hasContentTabGroupsCount,
  onClearSearch,
  onDeleteEmptyCategory,
  onSaveAllOpenTabs,
  reorderTabGroupUrlsUseCase,
  openTabsRows,
  renameParentCategoryUseCase,
  categoryManagementModalDeps,
  categoryManagementModalUseCases,
}: DomainModeContainerProps) => {
  const {
    hasVisibleCategoryGroups,
    isCategoryReorderMode,
    isLoading,
    isUncategorizedReorderMode,
    shouldShowUncategorizedList,
    shouldShowUncategorizedSectionHeader,
  } = state
  const { t } = useI18n()
  const hasSelectableTabs =
    hasContentTabGroupsCount > 0 || (openTabsRows?.length ?? 0) > 0
  const accessibility = useDndAccessibility()
  const handleCopyMarkdown = useSavedTabsMarkdownCopyHandler()
  const handleDeleteGroupsForCategory = useCallback(
    (ids: string[]) => {
      void handleDeleteGroups?.(ids)
    },
    [handleDeleteGroups],
  )
  const categoryMap = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  )
  const handleMoveDomainToCategoryWithTabGroups = useCallback(
    (domainId: string, fromCategoryId: string | null, toCategoryId: string) => {
      void handleMoveDomainToCategory(
        domainId,
        fromCategoryId,
        toCategoryId,
        tabGroups,
      )
    },
    [handleMoveDomainToCategory, tabGroups],
  )
  const displayedUncategorizedDomainCount = uncategorizedForDisplay.length
  const savedTabGroupsCount = countGroupsWithUrls(tabGroups)
  const searchNoResults = resolveSearchNoResults({
    hasContentTabGroupsCount,
    onClearSearch,
    openTabsRows,
    searchQuery,
    tabGroupsCount: savedTabGroupsCount,
  })

  const uncategorizedTargetName = t('savedTabs.uncategorizedDomainsTitle')
  const uncategorizedUrlsToOpen = useMemo(
    () => uncategorizedForDisplay.flatMap((group) => group.urls ?? []),
    [uncategorizedForDisplay],
  )
  const displayedUncategorizedTabCount = uncategorizedUrlsToOpen.length
  const handleOpenAllUncategorized = useCallback(() => {
    void handleOpenAllTabs(uncategorizedUrlsToOpen)
  }, [handleOpenAllTabs, uncategorizedUrlsToOpen])
  const handleDeleteAllUncategorized = useCallback(async () => {
    if (searchQuery.trim().length > 0 && handleDeleteUrls) {
      await deleteVisibleUrlsForGroups(
        uncategorizedForDisplay,
        handleDeleteUrls,
      )
      return
    }

    const uncategorizedIds = uncategorizedForDisplay.map((group) => group.id)
    if (handleDeleteGroups) {
      await handleDeleteGroups(uncategorizedIds)
      return
    }
    await Promise.all(uncategorizedIds.map(async (id) => handleDeleteGroup(id)))
  }, [
    handleDeleteGroup,
    handleDeleteGroups,
    handleDeleteUrls,
    searchQuery,
    uncategorizedForDisplay,
  ])

  const uncategorizedSectionState = useMemo(
    () => ({
      shouldShowSectionHeader: shouldShowUncategorizedSectionHeader,
      hasVisibleCategoryGroups,
      confirmDeleteAll: settings.confirmDeleteAll,
      showSavedTime: settings.showSavedTime,
      showRelativeSavedTime: settings.showRelativeSavedTime,
      isReorderMode: isUncategorizedReorderMode,
      shouldShowList: shouldShowUncategorizedList,
    }),
    [
      shouldShowUncategorizedSectionHeader,
      hasVisibleCategoryGroups,
      settings.confirmDeleteAll,
      settings.showSavedTime,
      settings.showRelativeSavedTime,
      isUncategorizedReorderMode,
      shouldShowUncategorizedList,
    ],
  )

  if (isLoading) {
    return <LoadingState />
  }

  const content = (
    <>
      {settings.showOpenTabs !== false &&
        openTabsRows !== undefined &&
        openTabsRows.length > 0 && (
          <OpenTabsSection
            mode='domain'
            rows={openTabsRows}
            settings={settings}
            handleOpenAllTabs={handleOpenAllTabs}
            handleOpenTab={handleOpenTab}
            handleDeleteUrl={handleDeleteUrl}
            {...(handleDeleteUrls !== undefined ? { handleDeleteUrls } : {})}
            {...(handleDeleteSelectedUrls !== undefined
              ? { handleDeleteRows: handleDeleteSelectedUrls }
              : {})}
          />
        )}

      {settings.enableCategories && Object.keys(categorized).length > 0 && (
        <DndKitContext
          accessibility={accessibility}
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleCategoryDragEnd}
        >
          <SortableContext
            items={categoryOrderForDisplay}
            strategy={verticalListSortingStrategy}
          >
            <div className='flex flex-col gap-1'>
              {categoryOrderForDisplay.map((categoryId) => {
                if (!categoryId) {
                  return null
                }
                const category = categoryMap.get(categoryId)
                if (!category) {
                  return null
                }
                const domainGroups = categorized[categoryId] ?? EMPTY_TAB_GROUPS
                if (domainGroups.length === 0) {
                  return null
                }
                return (
                  <CategoryGroup
                    category={category}
                    domains={domainGroups}
                    // eslint-disable-next-line typescript/no-misused-promises
                    handleOpenAllTabs={handleOpenAllTabs}
                    // eslint-disable-next-line typescript/no-misused-promises
                    handleDeleteGroup={handleDeleteGroup}
                    {...(handleDeleteGroups !== undefined
                      ? { handleDeleteGroups: handleDeleteGroupsForCategory }
                      : {})}
                    // eslint-disable-next-line typescript/no-misused-promises
                    handleDeleteUrl={handleDeleteUrl}
                    {...(handleDeleteUrls !== undefined
                      ? { handleDeleteUrls }
                      : {})}
                    // eslint-disable-next-line typescript/no-misused-promises
                    handleOpenTab={handleOpenTab}
                    handleUpdateUrls={handleUpdateUrls}
                    handleUpdateDomainsOrder={handleUpdateDomainsOrder}
                    handleMoveDomainToCategory={
                      handleMoveDomainToCategoryWithTabGroups
                    }
                    // eslint-disable-next-line typescript/no-misused-promises
                    handleDeleteCategory={handleDeleteCategory}
                    settings={settings}
                    isCategoryReorderMode={isCategoryReorderMode}
                    searchQuery={searchQuery}
                    reorderTabGroupUrlsUseCase={reorderTabGroupUrlsUseCase}
                    renameParentCategoryUseCase={renameParentCategoryUseCase}
                    categoryManagementModalDeps={categoryManagementModalDeps}
                    categoryManagementModalUseCases={
                      categoryManagementModalUseCases
                    }
                    key={categoryId}
                  />
                )
              })}
            </div>
          </SortableContext>
        </DndKitContext>
      )}

      <UncategorizedDomainSection
        state={uncategorizedSectionState}
        displayedDomainCount={displayedUncategorizedDomainCount}
        displayedTabCount={displayedUncategorizedTabCount}
        targetName={uncategorizedTargetName}
        handleOpenAll={handleOpenAllUncategorized}
        handleDeleteAll={handleDeleteAllUncategorized}
        handleCancelReorder={handleCancelUncategorizedReorder}
        handleConfirmReorder={handleConfirmUncategorizedReorder}
        sensors={sensors}
        handleDragEnd={handleUncategorizedDragEnd}
        uncategorizedForDisplay={uncategorizedForDisplay}
        handleOpenAllTabs={handleOpenAllTabs}
        handleDeleteGroup={handleDeleteGroup}
        {...(handleDeleteGroups !== undefined ? { handleDeleteGroups } : {})}
        handleDeleteUrl={handleDeleteUrl}
        {...(handleDeleteUrls !== undefined ? { handleDeleteUrls } : {})}
        handleOpenTab={handleOpenTab}
        handleUpdateUrls={handleUpdateUrls}
        // eslint-disable-next-line typescript/no-misused-promises
        handleDeleteCategory={handleDeleteCategory}
        searchQuery={searchQuery}
        hasContentCount={hasContentTabGroupsCount}
        savedTabGroupsCount={savedTabGroupsCount}
        searchNoResults={searchNoResults}
        reorderTabGroupUrlsUseCase={reorderTabGroupUrlsUseCase}
        onSaveAllOpenTabs={onSaveAllOpenTabs}
      />

      <EmptyCategoriesCleanupSection
        categories={categories}
        enableCategories={settings.enableCategories}
        onDeleteEmptyCategory={onDeleteEmptyCategory}
        searchQuery={searchQuery}
        hasContentTabGroupsCount={hasContentTabGroupsCount}
      />
    </>
  )

  return handleDeleteSelectedUrls ? (
    <SavedTabsSelectionProvider
      scopeKey={`${searchQuery}\0${String(isCategoryReorderMode)}\0${String(isUncategorizedReorderMode)}`}
      confirmDeleteAll={settings.confirmDeleteAll}
      hasSelectableTabs={hasSelectableTabs}
      onOpen={handleOpenAllTabs}
      onDelete={handleDeleteSelectedUrls}
      onCopyMarkdown={handleCopyMarkdown}
    >
      {content}
    </SavedTabsSelectionProvider>
  ) : (
    content
  )
}
