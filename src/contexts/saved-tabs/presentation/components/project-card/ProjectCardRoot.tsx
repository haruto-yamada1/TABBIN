import { useCallback, useMemo, useState } from 'react'

import { Card, CardContent, CardHeader } from '@/components/ui/card'
import type { GetProjectUrlsUseCase } from '@/contexts/saved-tabs/application/use-cases/GetProjectUrlsUseCase'
import { CardCollapseControl } from '@/contexts/saved-tabs/presentation/components/shared/CardCollapseControl'
import { CardFavoriteFilter } from '@/contexts/saved-tabs/presentation/components/shared/CardFavoriteFilter'
import { CardGroupActions } from '@/contexts/saved-tabs/presentation/components/shared/CardGroupActions'
import { CardGroupTitle } from '@/contexts/saved-tabs/presentation/components/shared/CardGroupTitle'
import { CardSortControl } from '@/contexts/saved-tabs/presentation/components/shared/CardSortControl'
import { LabeledCountBadge } from '@/contexts/saved-tabs/presentation/components/shared/LabeledCountBadge'
import { UrlReorderAvailabilityContext } from '@/contexts/saved-tabs/presentation/controllers/UrlReorderAvailabilityContext'
import { useCustomProjectCard } from '@/contexts/saved-tabs/presentation/hooks/useCustomProjectCard'
import { useSavedTabsCardCollapse } from '@/contexts/saved-tabs/presentation/hooks/useSavedTabsCardCollapse'
import { useSavedTabsSortOrder } from '@/contexts/saved-tabs/presentation/hooks/useSavedTabsSortOrder'
import type { SortOrder } from '@/contexts/saved-tabs/presentation/hooks/useSortOrder'
import { resolveCustomProjectDisplayName } from '@/contexts/saved-tabs/presentation/lib/custom-project-display-name'
import { getFavoriteDisplayUrls } from '@/contexts/saved-tabs/presentation/lib/favorite-display'
import type { CustomProjectCardProps } from '@/contexts/saved-tabs/presentation/types/CustomProjectCard.types'
import { useI18n } from '@/features/i18n/context/I18nProvider'

import { ProjectCardBody } from './ProjectCardBody'
import { ProjectCardContext } from './ProjectCardContext'
import type { ProjectCardContextType } from './ProjectCardContext'
import { ProjectManagementModal } from './ProjectManagementModal'
import { useProjectCardDragDrop } from './useProjectCardDragDrop'

const BULK_OPEN_THRESHOLD = 10

const sortProjectUrls = <
  T extends {
    savedAt?: number
    isFavorite?: boolean
  },
>(
  urls: T[],
  sortOrder: SortOrder,
) => {
  if (sortOrder === 'default') {
    return getFavoriteDisplayUrls(urls)
  }

  const sortedUrls = [...urls]
  sortedUrls.sort((a, b) => (a.savedAt ?? 0) - (b.savedAt ?? 0))
  if (sortOrder === 'desc') {
    sortedUrls.reverse()
  }

  return getFavoriteDisplayUrls(sortedUrls)
}

/** ProjectCardRoot の props */
type ProjectCardRootProps = {
  /** プロジェクトデータ */
  project: CustomProjectCardProps['project']
  /** 設定 */
  settings: CustomProjectCardProps['settings']
  /** ドラッグ中アイテム */
  draggedItem?: CustomProjectCardProps['draggedItem']
  /** ドロップターゲットか */
  isDropTarget?: boolean
  /** プロジェクト並び替え中か */
  isProjectReorderMode?: boolean
  /** URL のクロスプロジェクトドラッグ中か */
  isCrossProjectUrlDragActive?: boolean
  /** 操作ハンドラ */
  handlers: ProjectCardContextType['handlers']
  /** UseCustomProjectCard に渡すハンドラ */
  hookHandlers: {
    handleDeleteUrl: CustomProjectCardProps['handleDeleteUrl']
    handleSetUrlCategory: CustomProjectCardProps['handleSetUrlCategory']
    handleUpdateCategoryOrder: CustomProjectCardProps['handleUpdateCategoryOrder']
    handleReorderUrls: CustomProjectCardProps['handleReorderUrls']
  }
  /** プロジェクト URL 取得 use-case。useCustomProjectCard へ伝搬。*/
  getProjectUrlsUseCase?: GetProjectUrlsUseCase
  /** 子コンポーネント */
  children: React.ReactNode
}

const getProjectUrlCount = (
  project: ProjectCardRootProps['project'],
  loadedUrlCount: number,
) => project.urls?.length ?? project.memberships?.length ?? loadedUrlCount

const ProjectCardManagementModal = ({
  isOpen,
  onClose,
  project,
  handlers,
}: {
  isOpen: boolean
  onClose: () => void
  project: ProjectCardRootProps['project']
  handlers: ProjectCardRootProps['handlers']
}) => (
  <ProjectManagementModal
    isOpen={isOpen}
    onClose={onClose}
    project={project}
    {...(handlers.handleRenameProject !== undefined
      ? { onRenameProject: handlers.handleRenameProject }
      : {})}
    {...(handlers.handleUpdateProjectKeywords !== undefined
      ? { onUpdateProjectKeywords: handlers.handleUpdateProjectKeywords }
      : {})}
    {...(handlers.handleDeleteProject !== undefined
      ? { onDeleteProject: handlers.handleDeleteProject }
      : {})}
  />
)

const getProjectCardHeaderBorderClass = (isCollapsed: boolean): string =>
  isCollapsed ? '' : 'border-b border-border'

/**
 * ProjectCard の複合コンポーネントルート
 * Card + useSortable + useDroppable + useCustomProjectCard + DndContext を提供する
 * @param props ProjectCardRootProps
 */
export const ProjectCardRoot = ({
  project,
  settings,
  isDropTarget = false,
  isProjectReorderMode = false,
  isCrossProjectUrlDragActive = false,
  handlers,
  hookHandlers,
  getProjectUrlsUseCase,
  children,
}: ProjectCardRootProps) => {
  const { t } = useI18n()
  const displayName = resolveCustomProjectDisplayName(project, t)
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const {
    sortOrder,
    setSortOrder,
    isPending: isSortPending,
    canReorderUrls,
  } = useSavedTabsSortOrder({ scope: 'project', id: project.id })
  const hookState = useCustomProjectCard({
    ...(getProjectUrlsUseCase !== undefined ? { getProjectUrlsUseCase } : {}),
    handleDeleteUrl: hookHandlers.handleDeleteUrl,
    handleReorderUrls: hookHandlers.handleReorderUrls,
    handleSetUrlCategory: hookHandlers.handleSetUrlCategory,
    handleUpdateCategoryOrder: hookHandlers.handleUpdateCategoryOrder,
    project,
    allowUrlReorder: canReorderUrls,
  })

  const [isManagementModalOpen, setIsManagementModalOpen] = useState(false)

  const [userCollapsedState, setUserCollapsedState] = useSavedTabsCardCollapse()
  const isCollapsed =
    isProjectReorderMode || isCrossProjectUrlDragActive || userCollapsedState

  const handleOpenManagement = useCallback(() => {
    setIsManagementModalOpen(true)
  }, [])

  const handleCloseManagement = useCallback(() => {
    setIsManagementModalOpen(false)
  }, [])

  const { urls, dnd, categoryOrder } = hookState
  const sortedProjectUrls = useMemo(
    () =>
      getFavoriteDisplayUrls(
        sortProjectUrls(urls.projectUrls, sortOrder),
        favoritesOnly,
      ),
    [urls.projectUrls, sortOrder, favoritesOnly],
  )
  const sortedUncategorizedUrls = useMemo(
    () => sortedProjectUrls.filter((url) => !url.category),
    [sortedProjectUrls],
  )

  const {
    attributes,
    setActivatorNodeRef,
    listeners,
    style,
    setCombinedRefs,
    setProjectHeaderDroppableRef,
    setUncategorizedDropRef,
    isUncategorizedOver,
    isProjectOver,
    isProjectHeaderOver,
  } = useProjectCardDragDrop(project, dnd, isCollapsed)

  // 別プロジェクトからドラッグされているかを判定
  const isExternalItemOver =
    !isProjectReorderMode &&
    (isProjectOver || isProjectHeaderOver || isDropTarget)

  const projectUrlCount = getProjectUrlCount(project, sortedProjectUrls.length)
  const bulkUrlCount = sortedProjectUrls.length
  const canBulkAct = !urls.isLoadingUrls && bulkUrlCount > 0

  const handleOpenAllUrls = useCallback(() => {
    if (!canBulkAct) {
      return
    }
    handlers.handleOpenAllUrls?.(
      sortedProjectUrls.map((u) => ({
        title: u.title || '',
        url: u.url,
      })),
    )
  }, [canBulkAct, handlers, sortedProjectUrls])

  const handleDeleteAllUrls = useCallback(() => {
    if (!canBulkAct) {
      return
    }
    if (handlers.handleDeleteUrlsFromProject) {
      handlers.handleDeleteUrlsFromProject(
        project.id,
        sortedProjectUrls.map((u) => u.url),
      )
    } else {
      // プロジェクト内のすべてのURLを削除
      for (const urlItem of sortedProjectUrls) {
        hookHandlers.handleDeleteUrl(project.id, urlItem.url)
      }
    }
  }, [canBulkAct, handlers, hookHandlers, project.id, sortedProjectUrls])

  const contextValue: ProjectCardContextType = useMemo(
    () => ({
      categoryOrder,
      handlers,
      hookState: {
        ...hookState,
        urls: {
          ...hookState.urls,
          projectUrls: sortedProjectUrls,
          uncategorizedUrls: sortedUncategorizedUrls,
        },
      },
      isExternalItemOver,
      isUncategorizedOver,
      project,
      setUncategorizedDropRef,
      settings,
    }),
    [
      hookState,
      project,
      settings,
      isUncategorizedOver,
      isExternalItemOver,
      setUncategorizedDropRef,
      categoryOrder,
      handlers,
      sortedProjectUrls,
      sortedUncategorizedUrls,
    ],
  )

  const titleBadges = useMemo(
    () => (
      <LabeledCountBadge
        count={projectUrlCount}
        label={t('savedTabs.sortableCategory.tabCountLabel')}
      />
    ),
    [projectUrlCount, t],
  )

  return (
    <ProjectCardContext value={contextValue}>
      <Card
        className={`mb-4 w-full overflow-clip rounded-lg shadow-sm ${
          isExternalItemOver
            ? 'border-2 border-primary bg-primary/5 shadow-md'
            : ''
        }`}
        data-saved-tabs-scroll-target='project'
        ref={setCombinedRefs}
        style={style}
      >
        <CardHeader
          className={`@container sticky top-[max(0px,calc(var(--saved-selection-height,0px)-2px))] z-50 flex-row flex-wrap items-center gap-x-2 gap-y-1.5 bg-card px-2 py-2 text-foreground sm:px-3 ${getProjectCardHeaderBorderClass(isCollapsed)}`}
          ref={setProjectHeaderDroppableRef}
        >
          <div className='flex min-w-0 flex-[1_1_14rem] flex-wrap items-center gap-x-2 gap-y-1 @max-[26rem]:contents'>
            <CardCollapseControl
              isCollapsed={isCollapsed}
              setIsCollapsed={setUserCollapsedState}
              setUserCollapsedState={setUserCollapsedState}
              isDisabled={isProjectReorderMode}
              targetName={displayName}
            />
            <CardSortControl
              disabled={isSortPending || isProjectReorderMode}
              sortOrder={sortOrder}
              setSortOrder={setSortOrder}
            />
            <CardGroupTitle
              title={displayName}
              badges={titleBadges}
              sortableAttributes={attributes}
              activatorRef={setActivatorNodeRef}
              sortableListeners={listeners}
              className='py-2 @max-[26rem]:order-first @max-[26rem]:basis-full @max-[26rem]:py-0'
            />
            <CardFavoriteFilter
              only={favoritesOnly}
              setOnly={setFavoritesOnly}
              name={displayName}
              hasFavorites={urls.projectUrls.some((url) => url.isFavorite)}
            />
          </div>
          <CardGroupActions
            {...(canBulkAct
              ? {
                  onOpenAll: handleOpenAllUrls,
                  onDeleteAll: handleDeleteAllUrls,
                }
              : {})}
            onManage={handleOpenManagement}
            onConfirmOpenAll={bulkUrlCount >= BULK_OPEN_THRESHOLD}
            // eslint-disable-next-line react/jsx-handler-names -- boolean toggle prop for CardGroupActions
            onConfirmDeleteAll={settings.confirmDeleteAll}
            openAllThreshold={BULK_OPEN_THRESHOLD}
            openAllCount={bulkUrlCount}
            openAllConfirmDescription={t(
              'savedTabs.openAllConfirmDescriptionWithName',
              undefined,
              { count: String(bulkUrlCount), name: displayName },
            )}
            itemName={t('savedTabs.project.deleteAllItemName')}
            warningMessage={t('savedTabs.project.deleteAllWarning')}
            deleteAllConfirmDescription={t(
              'savedTabs.deleteAllConfirmDescriptionWithCount',
              undefined,
              { categoryName: displayName, count: String(bulkUrlCount) },
            )}
          />
        </CardHeader>
        <CardContent>
          {!isCollapsed && (
            <ProjectCardBody
              isLoading={urls.isLoadingUrls}
              isEmpty={urls.projectUrls.length === 0}
              isExternalItemOver={isExternalItemOver}
            >
              <UrlReorderAvailabilityContext value={canReorderUrls}>
                {children}
              </UrlReorderAvailabilityContext>
            </ProjectCardBody>
          )}
        </CardContent>
      </Card>
      <ProjectCardManagementModal
        isOpen={isManagementModalOpen}
        onClose={handleCloseManagement}
        project={project}
        handlers={handlers}
      />
    </ProjectCardContext>
  )
}
