import type { DragEndEvent } from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import type { Dispatch, SetStateAction } from 'react'
import { useCallback } from 'react'
import { toast } from 'sonner'

import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/createSavedTabsUseCases'
import type { SavedTabsTabGroupDto as TabGroup } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import type { TranslateFn } from '@/features/i18n/context/I18nProvider'

type UseUncategorizedReorderHandlersDeps = {
  isUncategorizedReorderMode: boolean
  setIsUncategorizedReorderMode: Dispatch<SetStateAction<boolean>>
  tempUncategorizedOrder: TabGroup[]
  setTempUncategorizedOrder: Dispatch<SetStateAction<TabGroup[]>>
  uncategorized: TabGroup[]
  refreshTabGroupsWithUrls: (tabGroups?: TabGroup[]) => Promise<TabGroup[]>
  savedTabsUseCases: SavedTabsUseCases
  t: TranslateFn
}

export const useUncategorizedReorderHandlers = ({
  isUncategorizedReorderMode,
  setIsUncategorizedReorderMode,
  tempUncategorizedOrder,
  setTempUncategorizedOrder,
  uncategorized,
  refreshTabGroupsWithUrls,
  savedTabsUseCases,
  t,
}: UseUncategorizedReorderHandlersDeps) => {
  // 未分類ドメインの並び替えをキャンセルする
  const handleCancelUncategorizedReorder = useCallback(() => {
    if (!isUncategorizedReorderMode) {
      return
    }

    // 元の順序に戻す
    setTempUncategorizedOrder([])

    // 並び替えモードを終了
    setIsUncategorizedReorderMode(false)
    toast.info(t('savedTabs.domainOrder.canceled'))
  }, [
    isUncategorizedReorderMode,
    setIsUncategorizedReorderMode,
    setTempUncategorizedOrder,
    t,
  ])

  // 未分類ドメインのドラッグエンド処理（並び替えモード対応）
  const handleUncategorizedDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event
      if (over && active.id !== over.id) {
        const currentOrder = isUncategorizedReorderMode
          ? tempUncategorizedOrder
          : uncategorized
        const oldIndex = currentOrder.findIndex(
          (group) => group.id === active.id,
        )
        const newIndex = currentOrder.findIndex((group) => group.id === over.id)
        if (oldIndex !== -1 && newIndex !== -1) {
          const updatedOrder = arrayMove(currentOrder, oldIndex, newIndex)
          if (isUncategorizedReorderMode) {
            // 既に並び替えモード中：一時的な順序を更新
            setTempUncategorizedOrder(updatedOrder)
          } else {
            // 初回の並び替え時：並び替えモードを開始
            setIsUncategorizedReorderMode(true)
            setTempUncategorizedOrder(updatedOrder)
          }
        }
      }
    },
    [
      isUncategorizedReorderMode,
      setIsUncategorizedReorderMode,
      setTempUncategorizedOrder,
      tempUncategorizedOrder,
      uncategorized,
    ],
  )

  // 未分類ドメインの並び替えを確定する
  const handleConfirmUncategorizedReorder = useCallback(async () => {
    if (!isUncategorizedReorderMode) {
      return
    }
    try {
      // 画面の一覧は検索で絞り込まれていることがあるため、並び替えた項目の
      // ID だけを渡し、画面側も保存済みの全ドメインを読み直す (#1267)。
      await savedTabsUseCases.reorderTabGroups({
        tabGroupIds: tempUncategorizedOrder.map(({ id }) => id),
      })
      await refreshTabGroupsWithUrls()

      // 並び替えモードを終了
      setIsUncategorizedReorderMode(false)
      setTempUncategorizedOrder([])
      toast.success(t('savedTabs.domainOrder.updated'))
    } catch (error) {
      console.error('未分類ドメイン順序の更新に失敗しました:', error)
      toast.error(t('savedTabs.domainOrder.updateError'))
    }
  }, [
    isUncategorizedReorderMode,
    setIsUncategorizedReorderMode,
    setTempUncategorizedOrder,
    tempUncategorizedOrder,
    refreshTabGroupsWithUrls,
    savedTabsUseCases,
    t,
  ])

  return {
    handleCancelUncategorizedReorder,
    handleUncategorizedDragEnd,
    handleConfirmUncategorizedReorder,
  }
}
