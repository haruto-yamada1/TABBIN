import { DndContext, closestCenter } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { useCallback } from 'react'

import { CardContent } from '@/components/ui/card'
import type { ReorderTabGroupUrlsUseCase } from '@/contexts/saved-tabs/application/use-cases/ReorderTabGroupUrlsUseCase'
import { SortableCategorySection } from '@/contexts/saved-tabs/presentation/components/SortableCategorySection'
import { CategorySection } from '@/contexts/saved-tabs/presentation/components/TimeRemaining'
import { useDndAccessibility } from '@/contexts/saved-tabs/presentation/hooks/useDndAccessibility'
import { useSavedTabsSensors } from '@/contexts/saved-tabs/presentation/hooks/useSavedTabsSensors'
import type {
  SavedTabsTabGroupDto as TabGroup,
  SavedTabsUserSettingsDto as UserSettingsDto,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import { useI18n } from '@/features/i18n/context/I18nProvider'

import { useDomainCard } from './DomainCardContext'

/* eslint-disable react/jsx-handler-names -- handlers from context use handle* naming */
const EMPTY_CATEGORY_URLS: TabGroup['urls'] = []

type CategorySectionItemProps = {
  categoryName: string
  manualUrls?: TabGroup['urls']
  urls: TabGroup['urls']
  groupId: string
  handleDeleteUrl: (groupId: string, url: string) => void
  handleOpenTab: (url: string) => void
  handleUpdateUrls: (
    groupId: string,
    updatedUrls: TabGroup['urls'],
  ) => void | Promise<void>
  handleOpenAllTabs: (urls: { url: string; title: string }[]) => void
  handleDeleteAllTabsInCategory: (
    categoryName: string,
    urls: { url: string }[],
  ) => Promise<void>
  settings: UserSettingsDto
  isCategoryReorderMode: boolean
  reorderTabGroupUrlsUseCase: ReorderTabGroupUrlsUseCase
}

const CategorySectionItem = ({
  categoryName,
  manualUrls,
  urls,
  groupId,
  handleDeleteUrl,
  handleOpenTab,
  handleUpdateUrls,
  handleOpenAllTabs,
  handleDeleteAllTabsInCategory,
  settings,
  isCategoryReorderMode,
  reorderTabGroupUrlsUseCase,
}: CategorySectionItemProps) => {
  const handleDeleteAllTabs = useCallback(
    (deleteUrls: { url: string }[]) => {
      void handleDeleteAllTabsInCategory(categoryName, deleteUrls)
    },
    [handleDeleteAllTabsInCategory, categoryName],
  )

  return (
    <SortableCategorySection
      id={categoryName}
      categoryName={categoryName}
      urls={urls}
      {...(manualUrls !== undefined ? { manualUrls } : {})}
      groupId={groupId}
      handleDeleteUrl={handleDeleteUrl}
      handleOpenTab={handleOpenTab}
      handleUpdateUrls={handleUpdateUrls}
      handleOpenAllTabs={handleOpenAllTabs}
      handleDeleteAllTabs={handleDeleteAllTabs}
      settings={settings}
      stickyTop='top-[calc(var(--saved-selection-height,0px)+var(--saved-parent-height,0px)+var(--saved-domain-height,0px)-5px)]'
      isReorderMode={isCategoryReorderMode}
      reorderTabGroupUrlsUseCase={reorderTabGroupUrlsUseCase}
    />
  )
}

/**
 * DomainCard の展開時コンテンツ
 * カテゴリセクション一覧を DndContext 付きで表示する
 * 折りたたみ時は何も表示しない
 */
export const DomainCardContent = () => {
  const accessibility = useDndAccessibility('confirm')
  const { t } = useI18n()
  const {
    state,
    group,
    manualUrls,
    settings,
    handlers,
    reorderTabGroupUrlsUseCase,
  } = useDomainCard()
  const { collapse, categoryReorder, computed, categoryActions } = state

  // DnDのセンサー設定
  const sensors = useSavedTabsSensors()

  if (collapse.isCollapsed) {
    return null
  }

  const hasUrls = (group.urls?.length ?? 0) > 0
  const categoryIds = categoryReorder.isCategoryReorderMode
    ? categoryReorder.tempCategoryOrder
    : categoryReorder.allCategoryIds

  if (!hasUrls) {
    return (
      <CardContent className='flex flex-col gap-2 pb-2'>
        <div className='py-4 text-center text-muted-foreground'>
          {(group.urls?.length ?? 0) === 0
            ? t('savedTabs.domain.emptyNoTabs')
            : t('savedTabs.domain.emptyManageCategoriesHint')}
        </div>
      </CardContent>
    )
  }

  if (categoryReorder.allCategoryIds.length <= 1) {
    const singleCategoryName =
      categoryReorder.allCategoryIds[0] ?? '__uncategorized'
    return (
      <CardContent className='flex flex-col gap-2 pb-2'>
        <CategorySection
          categoryName={singleCategoryName}
          {...(manualUrls !== undefined ? { manualUrls } : {})}
          urls={computed.categorizedUrls[singleCategoryName]}
          groupId={group.id}
          handleDeleteUrl={handlers.handleDeleteUrl}
          handleOpenTab={handlers.handleOpenTab}
          handleUpdateUrls={handlers.handleUpdateUrls}
          handleOpenAllTabs={handlers.handleOpenAllTabs}
          settings={settings}
          reorderTabGroupUrlsUseCase={reorderTabGroupUrlsUseCase}
        />
      </CardContent>
    )
  }

  return (
    <CardContent className='flex flex-col gap-2 pb-2'>
      <DndContext
        accessibility={accessibility}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={categoryReorder.handleCategoryDragEnd}
      >
        <SortableContext
          items={categoryIds}
          strategy={verticalListSortingStrategy}
        >
          {categoryIds.map((categoryName) => {
            const urls =
              computed.categorizedUrls[categoryName] ?? EMPTY_CATEGORY_URLS
            if (urls.length === 0) {
              return null
            }
            return (
              <CategorySectionItem
                key={categoryName}
                {...(manualUrls !== undefined ? { manualUrls } : {})}
                categoryName={categoryName}
                urls={urls}
                groupId={group.id}
                handleDeleteUrl={handlers.handleDeleteUrl}
                handleOpenTab={handlers.handleOpenTab}
                handleUpdateUrls={handlers.handleUpdateUrls}
                handleOpenAllTabs={handlers.handleOpenAllTabs}
                handleDeleteAllTabsInCategory={
                  categoryActions.handleDeleteAllTabsInCategory
                }
                settings={settings}
                isCategoryReorderMode={categoryReorder.isCategoryReorderMode}
                reorderTabGroupUrlsUseCase={reorderTabGroupUrlsUseCase}
              />
            )
          })}
        </SortableContext>
      </DndContext>
    </CardContent>
  )
}
