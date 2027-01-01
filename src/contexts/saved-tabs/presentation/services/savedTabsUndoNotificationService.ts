import type { Dispatch, SetStateAction } from 'react'
import { toast } from 'sonner'

import { UNDO_TOAST_DURATION_MS } from '@/components/ui/undo-toast'
import type { OpenedUrlsRestoreSnapshot } from '@/contexts/saved-tabs/application/commands/RestoreOpenedUrlsSnapshotCommand'
import type { GetCustomProjectRawsQuery } from '@/contexts/saved-tabs/application/queries/GetCustomProjectRawsQuery'
import type { CustomProjectUndoSnapshot } from '@/contexts/saved-tabs/application/queries/GetCustomProjectUndoSnapshotQuery'
import type {
  SavedTabsOpeningCapability,
  SavedTabsQueryCapability,
} from '@/contexts/saved-tabs/application/SavedTabsUseCases'
import type {
  RestoreCustomProjectsSnapshotPayload,
  RestoreCustomProjectsSnapshotUseCase,
} from '@/contexts/saved-tabs/application/use-cases/RestoreCustomProjectsSnapshotUseCase'
import type {
  RestoredSnapshotViewDto,
  RestoreOpenedUrlsSnapshotViewUseCase,
} from '@/contexts/saved-tabs/application/use-cases/RestoreOpenedUrlsSnapshotViewUseCase'
import { resolveUndoMessageKey } from '@/contexts/saved-tabs/presentation/lib/undo-message'
import {
  toSavedTabsCustomProjectViewModel,
  toSavedTabsTabGroupViewModel,
} from '@/contexts/saved-tabs/presentation/mappers/SavedTabsCompatibilityViewModelMapper'
import { toStorageCustomProjectFromRaw } from '@/contexts/saved-tabs/presentation/mappers/SavedTabsSnapshotViewMapper'
import type {
  SavedTabsCustomProjectDto as CustomProject,
  SavedTabsParentCategoryDto as ParentCategory,
  SavedTabsTabGroupDto as TabGroup,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

/**
 * `SavedTabsUndoNotificationService` 群が共通で必要とする presenter 依存。
 *
 * presentation helper (`savedTabsApp.helpers.ts`) から undo 通知
 * ロジックを service へ切り出した (issue #512)。
 * UI state 反映 (`setCategories` / `setCustomProjects`) と
 * `refreshTabGroupsWithUrls` への委譲は呼び出し元から注入する。
 */
type UndoNotificationContext = {
  readonly refreshTabGroupsWithUrls: (
    nextGroups?: TabGroup[],
  ) => Promise<TabGroup[] | undefined> | TabGroup[] | undefined
  readonly savedTabsUseCases: Pick<
    SavedTabsOpeningCapability,
    'restoreOpenedUrlsSnapshotView'
  >
  readonly setCategories?: Dispatch<ParentCategory[]>
  readonly setCustomProjects: Dispatch<CustomProject[]>
}

/**
 * `showOpenedUrlsUndoToast` 用のオプション。
 *
 * Undo クリック時に復元する snapshot を受け取り、復元が成功したら
 * 復元後の payload (storage 形配列) を `setCustomProjects` /
 * `setCategories` / `refreshTabGroupsWithUrls` へ反映する。
 */
type ShowOpenedUrlsUndoToastParams = UndoNotificationContext & {
  readonly count: number
  readonly messageKey?: string
  readonly snapshot: OpenedUrlsRestoreSnapshot
  readonly t: (
    key: string,
    fallback?: string,
    values?: Record<string, string>,
  ) => string
}

/**
 * Undo トーストを表示する。
 *
 * 旧 `savedTabsApp.helpers.ts` の `showOpenedUrlsUndoToast` を
 * presentation service へ移設 (issue #512)。
 *
 * - 復元本体は `RestoreOpenedUrlsSnapshotViewUseCase` (mapper 経由 view use-case) に
 *   委譲し、presentation 層は `chrome.storage.local.set` を直接呼ばない。
 * - 復元後の storage 形 payload は view use-case の戻り値として受け取り、
 *   `setCustomProjects` / `setCategories` / `refreshTabGroupsWithUrls` へ
 *   そのまま反映する。
 */
const showOpenedUrlsUndoToast = ({
  count,
  messageKey = 'savedTabs.undo.removedAfterOpen',
  refreshTabGroupsWithUrls,
  savedTabsUseCases,
  setCategories,
  setCustomProjects,
  snapshot,
  t,
}: ShowOpenedUrlsUndoToastParams): void => {
  const restoreView: RestoreOpenedUrlsSnapshotViewUseCase =
    savedTabsUseCases.restoreOpenedUrlsSnapshotView
  let restoring = false
  let restored = false
  toast.info(
    t(resolveUndoMessageKey(messageKey, count), undefined, {
      count: String(count),
    }),
    {
      description: t('savedTabs.undo.availabilityNote'),
      duration: UNDO_TOAST_DURATION_MS,
      action: {
        label: t('common.undo'),
        // eslint-disable-next-line typescript/no-misused-promises
        onClick: async () => {
          if (restoring || restored) {
            return
          }
          restoring = true
          try {
            const view: RestoredSnapshotViewDto = await restoreView({
              snapshot,
            })
            restored = true
            if (view.customProjects) {
              setCustomProjects(
                view.customProjects.map(toSavedTabsCustomProjectViewModel),
              )
            }
            if (view.parentCategories && setCategories) {
              setCategories([...view.parentCategories])
            }
            await refreshTabGroupsWithUrls(
              view.savedTabs.map(toSavedTabsTabGroupViewModel),
            )
            toast.success(t('savedTabs.undo.restored'))
          } catch (error) {
            console.error('開いた後に削除したURLの復元に失敗しました:', error)
            toast.error(t('savedTabs.undo.restoreError'))
          } finally {
            restoring = false
          }
        },
      },
    },
  )
}

type NotifyDeleteFailureParams = Omit<
  UndoNotificationContext,
  'savedTabsUseCases'
> & {
  readonly savedTabsUseCases: Pick<
    SavedTabsQueryCapability,
    'getCustomProjectRaws' | 'getSavedTabsPageData'
  >
  readonly t: (key: string, fallback?: string) => string
}

/**
 * 削除の失敗を通知し、画面を現在の保存内容に合わせる。
 *
 * 削除は 1 回の commit で確定するため、失敗した削除は何も変更していない。
 * 削除前の控えを書き戻すと、その間に成功した別の削除まで取り消すので、
 * 保存内容は読み直すだけにする (issue #1274)。
 */
const notifyDeleteFailure = async ({
  refreshTabGroupsWithUrls,
  savedTabsUseCases,
  setCategories,
  setCustomProjects,
  t,
}: NotifyDeleteFailureParams): Promise<void> => {
  const reloadCategories = async () => {
    const { parentCategories } = await savedTabsUseCases.getSavedTabsPageData()
    setCategories?.([...parentCategories])
  }
  const reloadCustomProjects = async () => {
    const projects = await savedTabsUseCases.getCustomProjectRaws()
    setCustomProjects(projects.map(toRawStorageCustomProject))
  }
  // 1 つの読み直しに失敗しても、残りの表示は最新にする。
  const results = await Promise.allSettled([
    reloadCategories(),
    reloadCustomProjects(),
    refreshTabGroupsWithUrls(),
  ])
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error(
        '削除失敗後の保存データの読み直しに失敗しました:',
        result.reason,
      )
    }
  }

  toast.error(t('savedTabs.deleteError'))
}

const getArraySnapshot = <T>(
  value: readonly T[] | undefined,
): readonly T[] | undefined => (Array.isArray(value) ? value : undefined)

/**
 * `getCustomProjectRawsQuery` 戻り値の要素 shape (issue #538)。
 *
 * `CustomProjectRepository.findAllRaw()` 由来の `CustomProjectRawSnapshot`
 * を domain repository モジュールから直接 import するのを避け、
 * `GetCustomProjectRawsQuery` 戻り値から派生させたローカル alias を
 * 使う。presentation 層が `CustomProjectRepository` 型を import しない
 * ことを保証する目的 (issue 受け入れ条件)。
 */
type RawCustomProjectEntry = Awaited<
  ReturnType<GetCustomProjectRawsQuery>
>[number]

/** rich フィールド込みの `CustomProject` へ raw snapshot を投影する */
const toRawStorageCustomProject = (raw: RawCustomProjectEntry): CustomProject =>
  toStorageCustomProjectFromRaw(raw)

const createCustomProjectUndoPayload = (
  snapshot: CustomProjectUndoSnapshot,
): RestoreCustomProjectsSnapshotPayload | null => {
  const customProjects = getArraySnapshot(snapshot.customProjects)
  if (!customProjects) {
    return null
  }

  const customProjectOrder = getArraySnapshot(snapshot.customProjectOrder)
  const customProjectsRaw = getArraySnapshot(snapshot.customProjectsRaw)
  return {
    ...(customProjectOrder ? { customProjectOrder } : {}),
    customProjects,
    ...(customProjectsRaw ? { customProjectsRaw } : {}),
    ...(snapshot.openedUrlsSnapshot
      ? { openedUrlsSnapshot: snapshot.openedUrlsSnapshot }
      : {}),
    ...(snapshot.urlRecordsRaw
      ? { urlRecordsRaw: snapshot.urlRecordsRaw }
      : {}),
  }
}

const showCustomProjectDeleteUndoToast = ({
  count,
  getCustomProjectRawsQuery,
  restoreCustomProjectsSnapshotUseCase,
  setCustomProjects,
  snapshot,
  t,
}: {
  count: number
  getCustomProjectRawsQuery: GetCustomProjectRawsQuery
  restoreCustomProjectsSnapshotUseCase: RestoreCustomProjectsSnapshotUseCase
  setCustomProjects: Dispatch<SetStateAction<CustomProject[]>>
  snapshot: CustomProjectUndoSnapshot
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
}) => {
  toast.info(
    t(resolveUndoMessageKey('savedTabs.undo.deletedTabs', count), undefined, {
      count: String(count),
    }),
    {
      description: t('savedTabs.undo.availabilityNote'),
      duration: UNDO_TOAST_DURATION_MS,
      action: {
        label: t('common.undo'),
        // eslint-disable-next-line typescript/no-misused-promises
        onClick: async () => {
          try {
            const payload = createCustomProjectUndoPayload(snapshot)
            if (!payload) {
              return
            }

            // 削除で失われた項目だけを、ドメイン表示の Undo と同じ規則で
            // いまの状態へ統合する (issue #1359)。
            await restoreCustomProjectsSnapshotUseCase({ payload })
            if (payload.openedUrlsSnapshot) {
              const currentProjects = await getCustomProjectRawsQuery()
              setCustomProjects(currentProjects.map(toRawStorageCustomProject))
            } else {
              setCustomProjects(
                payload.customProjectsRaw
                  ? payload.customProjectsRaw.map(toRawStorageCustomProject)
                  : payload.customProjects.map(
                      toSavedTabsCustomProjectViewModel,
                    ),
              )
            }
            toast.success(t('savedTabs.undo.restored'))
          } catch (error) {
            console.error(
              'カスタムプロジェクトURL削除の復元に失敗しました:',
              error,
            )
            toast.error(t('savedTabs.undo.restoreError'))
          }
        },
      },
    },
  )
}

export {
  notifyDeleteFailure,
  showOpenedUrlsUndoToast,
  showCustomProjectDeleteUndoToast,
  toRawStorageCustomProject,
  type NotifyDeleteFailureParams,
  type ShowOpenedUrlsUndoToastParams,
}
