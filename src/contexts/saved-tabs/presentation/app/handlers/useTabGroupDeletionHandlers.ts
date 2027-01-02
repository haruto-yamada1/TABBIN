import type { Dispatch, SetStateAction } from 'react'
import { useCallback, useRef } from 'react'
import { toast } from 'sonner'

import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/createSavedTabsUseCases'
import {
  countTabGroupUrls,
  createFilterGroupsByExcludedIdsUpdater,
  getSnapshotSavedTabs,
  notifyDeleteFailure,
  showOpenedUrlsUndoToast,
  toDomainParentCategories,
} from '@/contexts/saved-tabs/presentation/app/savedTabsApp.helpers'
import type { OpenedUrlsStorageSnapshot } from '@/contexts/saved-tabs/presentation/app/savedTabsApp.helpers'
import type {
  SavedTabsCustomProjectDto as CustomProject,
  SavedTabsParentCategoryDto as ParentCategory,
  SavedTabsTabGroupDto as TabGroup,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import type { TranslateFn } from '@/features/i18n/context/I18nProvider'
import { redactUrlForLog } from '@/lib/logging/redact-url'

import { useSelectedSavedTabsDeletion } from './useSelectedSavedTabsDeletion'

type UseTabGroupDeletionHandlersDeps = {
  isUncategorizedReorderMode: boolean
  setTempUncategorizedOrder: Dispatch<SetStateAction<TabGroup[]>>
  categories: ParentCategory[]
  refreshTabGroupsWithUrls: (tabGroups?: TabGroup[]) => Promise<TabGroup[]>
  savedTabsUseCases: SavedTabsUseCases
  setCustomProjects: Dispatch<SetStateAction<CustomProject[]>>
  setCategories: Dispatch<SetStateAction<ParentCategory[]>>
  t: TranslateFn
}

export const useTabGroupDeletionHandlers = ({
  isUncategorizedReorderMode,
  setTempUncategorizedOrder,
  categories,
  refreshTabGroupsWithUrls,
  savedTabsUseCases,
  setCustomProjects,
  setCategories,
  t,
}: UseTabGroupDeletionHandlersDeps) => {
  const notifyFailure = useCallback(
    async () =>
      notifyDeleteFailure({
        refreshTabGroupsWithUrls,
        savedTabsUseCases,
        setCategories,
        setCustomProjects,
        t,
      }),
    [
      refreshTabGroupsWithUrls,
      savedTabsUseCases,
      setCategories,
      setCustomProjects,
      t,
    ],
  )

  /**
   * 確定したサイト削除を画面へ反映する。「元に戻す」を先に出し、読み直しだけが
   * 失敗しても、成功した削除を失敗として扱わない (issue #1274)。
   */
  const showDeletedSites = useCallback(
    async (snapshot: OpenedUrlsStorageSnapshot) => {
      const deletedIds = new Set(snapshot.deleted?.tabGroupIds)
      const deletedGroups = getSnapshotSavedTabs(snapshot).filter(({ id }) =>
        deletedIds.has(id),
      )
      // 並び替えモード中は、一時的な順序からも外す。
      if (isUncategorizedReorderMode) {
        setTempUncategorizedOrder(
          createFilterGroupsByExcludedIdsUpdater(deletedIds),
        )
      }
      showOpenedUrlsUndoToast({
        count: deletedGroups.reduce(
          (total, group) => total + countTabGroupUrls(group),
          0,
        ),
        messageKey: 'savedTabs.undo.deletedTabs',
        refreshTabGroupsWithUrls,
        savedTabsUseCases,
        setCategories,
        setCustomProjects,
        snapshot,
        t,
      })
      try {
        // 設定のあるサイトは記録が残るため、保存内容を読み直す (#1362)。
        await refreshTabGroupsWithUrls()
      } catch {
        toast.error(t('savedTabs.selection.refreshFailed'))
      }
    },
    [
      isUncategorizedReorderMode,
      refreshTabGroupsWithUrls,
      savedTabsUseCases,
      setCategories,
      setCustomProjects,
      setTempUncategorizedOrder,
      t,
    ],
  )

  const handleDeleteGroup = useCallback(
    async (id: string) => {
      try {
        const snapshot = await savedTabsUseCases.deleteSite({ tabGroupId: id })
        if (snapshot) {
          await showDeletedSites(snapshot)
        }
      } catch {
        await notifyFailure()
      }
    },
    [notifyFailure, savedTabsUseCases, showDeletedSites],
  )

  const handleDeleteGroups = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) {
        return
      }
      try {
        const snapshot = await savedTabsUseCases.deleteSites({
          tabGroupIds: ids,
        })
        if (snapshot) {
          await showDeletedSites(snapshot)
        }
      } catch {
        await notifyFailure()
      }
    },
    [notifyFailure, savedTabsUseCases, showDeletedSites],
  )
  const handleDeleteUrl = useCallback(
    async (groupId: string, url: string) => {
      try {
        // Undo 用 snapshot は `BuildSavedTabsSnapshotUseCase` 経由で
        // repository 群から組み立て、storage 直叩きは use-case 経由へ
        // 移行済み（issue #494）。
        const deleteSnapshot: OpenedUrlsStorageSnapshot = {
          ...(await savedTabsUseCases.buildSavedTabsSnapshot({
            parentCategories: toDomainParentCategories(categories),
          })),
          deleted: { urls: [url] },
        }
        // 単体 URL 削除は DeleteSavedUrlUseCase 経由に置き換える。
        // TabGroup と未参照 UrlRecord の削除は use-case に委譲し、
        // customProject 側の URL 同期削除は他 storage key を触るため
        // issue 範囲外として従来通り UI 側で実行する。
        await savedTabsUseCases.deleteSavedUrl({
          tabGroupId: groupId,
          url,
        })
        showOpenedUrlsUndoToast({
          count: 1,
          messageKey: 'savedTabs.undo.deletedTabs',
          refreshTabGroupsWithUrls,
          savedTabsUseCases,
          setCustomProjects,
          snapshot: deleteSnapshot,
          t,
        })
        console.log(
          `URL ${redactUrlForLog(url)} をグループ ${groupId} から削除しました`,
        )
      } catch {
        await notifyFailure()
      }
    },
    [
      categories,
      notifyFailure,
      refreshTabGroupsWithUrls,
      savedTabsUseCases,
      setCustomProjects,
      t,
    ],
  )
  const handleDeleteUrls = useCallback(
    async (groupId: string, urls: string[]) => {
      if (urls.length === 0) {
        return
      }
      try {
        // Undo 用 snapshot は `BuildSavedTabsSnapshotUseCase` 経由で取得
        // （issue #494）。
        const deleteSnapshot: OpenedUrlsStorageSnapshot = {
          ...(await savedTabsUseCases.buildSavedTabsSnapshot({
            parentCategories: toDomainParentCategories(categories),
          })),
          deleted: { urls },
        }
        // 複数 URL 削除は DeleteSavedUrlsUseCase 経由に置き換える。
        await savedTabsUseCases.deleteSavedUrls({
          tabGroupId: groupId,
          urls,
        })
        console.log(
          `${urls.length}件のURLをグループ ${groupId} から削除しました`,
        )
        showOpenedUrlsUndoToast({
          count: urls.length,
          messageKey: 'savedTabs.undo.deletedTabs',
          refreshTabGroupsWithUrls,
          savedTabsUseCases,
          setCustomProjects,
          snapshot: deleteSnapshot,
          t,
        })
      } catch {
        await notifyFailure()
      }
    },
    [
      categories,
      notifyFailure,
      refreshTabGroupsWithUrls,
      savedTabsUseCases,
      setCustomProjects,
      t,
    ],
  )
  const deleteSelectedUrls = useSelectedSavedTabsDeletion({
    refreshTabGroupsWithUrls,
    savedTabsUseCases,
    setCategories,
    setCustomProjects,
    t,
  })
  const isDeletingVisibleUrlsRef = useRef(false)
  /**
   * 検索中の「すべて削除」。サイトごとに分けて削除すると書き込みが競合するため、
   * 表示中の URL を 1 回の commit でまとめて消し、「元に戻す」も 1 件にする。
   * 処理中にもう一度押されても、2 回目の削除は始めない (issue #1277)。
   */
  const handleDeleteVisibleUrls = useCallback(
    async (groups: readonly TabGroup[]) => {
      if (isDeletingVisibleUrlsRef.current) {
        return
      }
      isDeletingVisibleUrlsRef.current = true
      try {
        await deleteSelectedUrls(
          groups.flatMap(({ id, urls = [] }) =>
            urls.map(({ title, url }) => ({ groupId: id, title, url })),
          ),
        )
      } catch {
        await notifyFailure()
      } finally {
        isDeletingVisibleUrlsRef.current = false
      }
    },
    [deleteSelectedUrls, notifyFailure],
  )
  const handleUpdateUrls = useCallback(
    async (groupId: string, _updatedUrls: TabGroup['urls']) => {
      await Promise.resolve()
      console.log(`グループ ${groupId} のURL更新はストレージ同期に委譲しました`)
    },
    [],
  )

  return {
    handleDeleteGroup,
    handleDeleteGroups,
    handleDeleteUrl,
    handleDeleteUrls,
    handleDeleteVisibleUrls,
    handleUpdateUrls,
  }
}
