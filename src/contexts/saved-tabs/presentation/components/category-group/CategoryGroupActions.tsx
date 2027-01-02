import { useCallback } from 'react'

import { CardGroupActions } from '@/contexts/saved-tabs/presentation/components/shared/CardGroupActions'
import { getScopedNounActionLabel } from '@/contexts/saved-tabs/presentation/lib/accessibility'
import { useI18n } from '@/features/i18n/context/I18nProvider'

import { useCategoryGroup } from './CategoryGroupContext'

const BULK_OPEN_THRESHOLD = 10

/**
 * CategoryGroup の操作ボタン群
 * 親カテゴリ管理、すべて開く、すべて削除を含む
 */
export const CategoryGroupActions = () => {
  const { t } = useI18n()
  const { state, category, domains, settings, searchQuery, handlers } =
    useCategoryGroup()
  const { modal, reorder } = state

  const domainsToUse = reorder.isReorderMode ? reorder.tempDomainOrder : domains
  const urlsToOpen = domainsToUse.flatMap((group) => group.urls ?? [])
  const hasSearchQuery = searchQuery.trim().length > 0
  const targetName = category.name

  /** カテゴリ内の全ドメインを削除する処理（確認済みの場合） */
  const executeDeleteAll = async () => {
    if (hasSearchQuery) {
      if (urlsToOpen.length > 0) {
        await handlers.handleDeleteVisibleUrls(domainsToUse)
      }
      return
    }

    const domainsToDelete = reorder.isReorderMode
      ? reorder.tempDomainOrder
      : domains

    if (handlers.handleDeleteGroups) {
      handlers.handleDeleteGroups(domainsToDelete.map((d) => d.id))
    } else {
      // eslint-disable-next-line typescript/no-confusing-void-expression
      domainsToDelete.forEach(({ id }) => handlers.handleDeleteGroup(id))
    }
    if (reorder.isReorderMode) {
      console.log(
        `並び替えモード中にカテゴリ ${category.name} のすべてのドメインを削除しました`,
      )
    }
  }

  const handleOpenAll = () => {
    handlers.handleOpenAllTabs(urlsToOpen)
    if (reorder.isReorderMode) {
      console.log(
        `並び替えモード中にカテゴリ ${category.name} のタブをすべて開きました`,
      )
    }
  }

  const handleDeleteAll = () => {
    void executeDeleteAll()
  }

  const handleManage = useCallback(() => {
    modal.setIsModalOpen(true)
  }, [modal])

  return (
    <CardGroupActions
      onManage={handleManage}
      manageLabel={t('savedTabs.manageParentCategories')}
      manageAriaLabel={getScopedNounActionLabel(
        t,
        targetName,
        t('savedTabs.manageParentCategories'),
      )}
      manageTooltip={getScopedNounActionLabel(
        t,
        targetName,
        t('savedTabs.manageParentCategories'),
      )}
      {...(urlsToOpen.length > 0 ? { onOpenAll: handleOpenAll } : {})}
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
      {...(domainsToUse.length > 0 ? { onDeleteAll: handleDeleteAll } : {})}
      // 並び替え中の一覧は開始時点の写しなので、検索結果の削除には使わない。
      // 確定かキャンセルで並び替えが終われば、また押せる (#1277)。
      isDeleteAllDisabled={hasSearchQuery && reorder.isReorderMode}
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
      onConfirmOpenAll={urlsToOpen.length >= BULK_OPEN_THRESHOLD}
      // eslint-disable-next-line react/jsx-handler-names
      onConfirmDeleteAll={settings.confirmDeleteAll}
      openAllThreshold={10}
      openAllCount={urlsToOpen.length}
      openAllConfirmDescription={t(
        'savedTabs.openAllConfirmDescriptionWithName',
        undefined,
        {
          count: String(urlsToOpen.length),
          name: targetName,
        },
      )}
      itemName={t('savedTabs.category.deleteAllItemName')}
      warningMessage={t('savedTabs.category.deleteAllWarning')}
      deleteAllConfirmDescription={t(
        'savedTabs.deleteAllConfirmDescriptionWithCount',
        undefined,
        {
          categoryName: targetName,
          count: String(urlsToOpen.length),
        },
      )}
    />
  )
}
