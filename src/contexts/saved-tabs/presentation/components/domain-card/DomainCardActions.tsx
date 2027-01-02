import { useCallback, useMemo } from 'react'

import { CategoryKeywordModal } from '@/contexts/saved-tabs/presentation/components/CategoryKeywordModal'
import { CardActionBar } from '@/contexts/saved-tabs/presentation/components/shared/CardActionButton'
import {
  DeleteAllAction,
  ManageAction,
  OpenAllAction,
} from '@/contexts/saved-tabs/presentation/components/shared/CardGroupActions'
import { useSavedTabsUseCases } from '@/contexts/saved-tabs/presentation/controllers/SavedTabsUseCasesContext'
import { getScopedNounActionLabel } from '@/contexts/saved-tabs/presentation/lib/accessibility'
import { handleSaveKeyword } from '@/contexts/saved-tabs/presentation/lib/category-keywords'
import { resolveDomainDisplayName } from '@/contexts/saved-tabs/presentation/lib/domain-display-name'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { redactUrlForLog } from '@/lib/logging/redact-url'

import { useDomainCard } from './DomainCardContext'

const BULK_OPEN_THRESHOLD = 10

/**
 * DomainCard の操作ボタン群
 * 親カテゴリ・子カテゴリの見出しと同じ並びで、管理、すべて開く、
 * すべて削除を直接表示する。キーワードモーダルを含む
 */
export const DomainCardActions = () => {
  const { t } = useI18n()
  const {
    state,
    group,
    settings,
    isReorderMode,
    searchQuery,
    handlers,
    favoriteFilter,
  } = useDomainCard()
  const useCases = useSavedTabsUseCases()
  const { keywordModal, parentCategories, categoryActions } = state
  const domainName = resolveDomainDisplayName(group.domain, t)
  const urlCount = group.urls?.length ?? 0

  const hasSearchQuery = searchQuery.trim().length > 0
  const manageSubcategoriesLabel = getScopedNounActionLabel(
    t,
    domainName,
    t('savedTabs.manageSubcategories'),
  )
  const openAllTabsLabel = getScopedNounActionLabel(
    t,
    domainName,
    t('savedTabs.openAllTabs'),
  )
  const deleteAllTabsLabel = getScopedNounActionLabel(
    t,
    domainName,
    t('savedTabs.deleteAllTabs'),
  )

  const executeDeleteAll = useCallback(() => {
    const visibleUrls = (group.urls ?? []).map((item) => item.url)

    if (favoriteFilter?.only && visibleUrls.length === 0) {
      return
    }
    if (
      (hasSearchQuery || favoriteFilter?.only) &&
      handlers.handleDeleteUrls &&
      visibleUrls.length > 0
    ) {
      void handlers.handleDeleteUrls(group.id, visibleUrls)
      return
    }
    if (favoriteFilter?.only) {
      for (const url of visibleUrls) {
        handlers.handleDeleteUrl(group.id, url)
      }
      return
    }

    handlers.handleDeleteGroup(group.id)
  }, [group.id, group.urls, handlers, hasSearchQuery, favoriteFilter?.only])

  const categoryKeywordModalDeps = useMemo(
    () =>
      useCases
        ? {
            categoryAssignmentPort: useCases.deps.categoryAssignmentPort,
            getSavedTabsPageDataQuery: useCases.useCases.getSavedTabsPageData,
          }
        : null,
    [useCases],
  )

  const handleKeywordToggle = useCallback(() => {
    keywordModal.setShowKeywordModal(!keywordModal.showKeywordModal)
  }, [keywordModal])

  const handleOpenAll = useCallback(() => {
    handlers.handleOpenAllTabs(group.urls ?? [])
    if (isReorderMode) {
      console.log(
        `並び替えモード中にドメイン ${redactUrlForLog(group.domain)} のタブをすべて開きました`,
      )
    }
  }, [handlers, group.urls, group.domain, isReorderMode])

  const handleDeleteAll = useCallback(() => {
    executeDeleteAll()
    if (isReorderMode) {
      console.log(
        `並び替えモード中にドメイン ${redactUrlForLog(group.domain)} を削除しました`,
      )
    }
  }, [executeDeleteAll, isReorderMode, group.domain])

  const handleModalSave = useCallback(
    async (...args: [string, string, string]) => {
      if (!useCases) {
        return
      }
      await handleSaveKeyword(useCases.useCases, ...args)
    },
    [useCases],
  )

  return (
    <>
      <CardActionBar>
        <ManageAction
          dataTour='academy-child-categories'
          onManage={handleKeywordToggle}
          manageLabel={t('savedTabs.manageSubcategories')}
          manageAriaLabel={manageSubcategoriesLabel}
          manageTooltip={manageSubcategoriesLabel}
        />
        <OpenAllAction
          dataTour='academy-restore-tabs'
          onOpenAll={handleOpenAll}
          openAllAriaLabel={openAllTabsLabel}
          openAllTooltip={openAllTabsLabel}
          onConfirmOpenAll={urlCount >= BULK_OPEN_THRESHOLD}
          openAllConfirmDescription={t(
            'savedTabs.openAllConfirmDescriptionWithName',
            undefined,
            { count: String(urlCount), name: domainName },
          )}
        />
        <DeleteAllAction
          onDeleteAll={handleDeleteAll}
          // サイトの並び替えが確定するまで、検索結果の一括削除はできない (#1277)。
          isDeleteAllDisabled={hasSearchQuery && isReorderMode}
          deleteAllAriaLabel={deleteAllTabsLabel}
          deleteAllTooltip={deleteAllTabsLabel}
          // eslint-disable-next-line react/jsx-handler-names
          onConfirmDeleteAll={settings.confirmDeleteAll}
          itemName={t('savedTabs.domain.deleteAllItemName')}
          deleteAllConfirmDescription={t(
            'savedTabs.deleteAllConfirmDescriptionWithCount',
            undefined,
            { categoryName: domainName, count: String(urlCount) },
          )}
        />
      </CardActionBar>

      {/* キーワードモーダル */}
      {keywordModal.showKeywordModal &&
        useCases &&
        categoryKeywordModalDeps && (
          <CategoryKeywordModal
            group={group}
            isOpen={keywordModal.showKeywordModal}
            onClose={keywordModal.handleCloseKeywordModal}
            onSave={handleModalSave}
            onDeleteCategory={categoryActions.handleCategoryDelete}
            parentCategories={parentCategories.categories}
            onCreateParentCategory={parentCategories.handleCreateParentCategory}
            onAssignToParentCategory={
              parentCategories.handleAssignToParentCategory
            }
            onUpdateParentCategories={
              parentCategories.handleUpdateParentCategories
            }
            storageChangePort={useCases.deps.storageChangePort}
            deps={categoryKeywordModalDeps}
          />
        )}
    </>
  )
}
