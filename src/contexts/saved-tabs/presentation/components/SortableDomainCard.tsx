import { memo, useMemo } from 'react'

import type { ReorderTabGroupUrlsUseCase } from '@/contexts/saved-tabs/application/use-cases/ReorderTabGroupUrlsUseCase'
import type { SavedTabsUserSettingsDto as UserSettings } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import type { SortableDomainCardProps } from '@/contexts/saved-tabs/presentation/types/SavedTabsComponentProps'

import { DomainCardActions } from './domain-card/DomainCardActions'
import { DomainCardContent } from './domain-card/DomainCardContent'
import {
  DomainCardCollapseControl,
  DomainCardFavoriteControl,
  DomainCardReorderControl,
  DomainCardSortControl,
} from './domain-card/DomainCardControls'
import { DomainCardHeader } from './domain-card/DomainCardHeader'
import { DomainCardRoot } from './domain-card/DomainCardRoot'
import { DomainCardTitle } from './domain-card/DomainCardTitle'

/**
 * ドメインごとのタブグループを表示するソート可能なカードコンポーネント
 * 複合コンポーネントパターンで構成される薄いラッパー
 * @param props SortableDomainCardProps & { settings: UserSettings }
 */
const SortableDomainCardComponent = ({
  group,
  handleOpenAllTabs,
  handleDeleteGroup,
  handleDeleteGroups,
  handleDeleteUrl,
  handleDeleteUrls,
  handleOpenTab,
  handleUpdateUrls,
  handleDeleteCategory,
  categoryId,
  isDraggingOver: _isDraggingOver,
  settings,
  isReorderMode = false,
  searchQuery = '',
  reorderTabGroupUrlsUseCase,
}: SortableDomainCardProps & {
  settings: UserSettings
  /**
   * URL 並び替え use-case。`@/lib/storage/tabs.reorderTabGroupUrls`
   * 直叩きを置換（issue #501）。
   */
  reorderTabGroupUrlsUseCase: ReorderTabGroupUrlsUseCase
}) => {
  const handlers = useMemo(
    () => ({
      handleDeleteGroup,
      handleDeleteUrl,
      handleOpenAllTabs,
      handleOpenTab,
      handleUpdateUrls,
      ...(handleDeleteGroups !== undefined ? { handleDeleteGroups } : {}),
      ...(handleDeleteUrls !== undefined ? { handleDeleteUrls } : {}),
    }),
    [
      handleOpenAllTabs,
      handleDeleteGroup,
      handleDeleteGroups,
      handleDeleteUrl,
      handleDeleteUrls,
      handleOpenTab,
      handleUpdateUrls,
    ],
  )

  return (
    <DomainCardRoot
      group={group}
      settings={settings}
      {...(categoryId !== undefined ? { categoryId } : {})}
      isReorderMode={isReorderMode}
      searchQuery={searchQuery}
      handlers={handlers}
      {...(handleDeleteCategory !== undefined ? { handleDeleteCategory } : {})}
      reorderTabGroupUrlsUseCase={reorderTabGroupUrlsUseCase}
    >
      <DomainCardHeader>
        <DomainCardCollapseControl />
        <DomainCardSortControl />
        <DomainCardTitle />
        <DomainCardFavoriteControl />
        <DomainCardReorderControl />
        <DomainCardActions />
      </DomainCardHeader>
      <DomainCardContent />
    </DomainCardRoot>
  )
}

export const SortableDomainCard = memo(SortableDomainCardComponent)
