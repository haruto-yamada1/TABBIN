import type { DeleteTabGroupCommand } from '@/contexts/saved-tabs/application/commands/DeleteTabGroupCommand'
import type { DeleteTabGroupsCommand } from '@/contexts/saved-tabs/application/commands/DeleteTabGroupsCommand'
import type { OpenedUrlsRestoreSnapshot } from '@/contexts/saved-tabs/application/commands/RestoreOpenedUrlsSnapshotCommand'

import type { BuildSavedTabsSnapshotUseCase } from './BuildSavedTabsSnapshotUseCase'
import type { DeleteTabGroupsUseCase } from './DeleteTabGroupsUseCase'
import type { DeleteTabGroupUseCase } from './DeleteTabGroupUseCase'
import type { PrepareTabGroupDeletionUseCase } from './PrepareTabGroupDeletionUseCase'
import type { PrepareTabGroupsDeletionUseCase } from './PrepareTabGroupsDeletionUseCase'
import type { RemoveUrlsFromCustomProjectsUseCase } from './RemoveUrlsFromCustomProjectsUseCase'

type SharedDeps = {
  readonly buildSavedTabsSnapshot: BuildSavedTabsSnapshotUseCase
  readonly removeUrlsFromCustomProjects: RemoveUrlsFromCustomProjectsUseCase
}

export type DeleteSiteUseCaseDeps = SharedDeps & {
  readonly deleteTabGroup: DeleteTabGroupUseCase
  readonly prepareTabGroupDeletion: PrepareTabGroupDeletionUseCase
}

export type DeleteSitesUseCaseDeps = SharedDeps & {
  readonly deleteTabGroups: DeleteTabGroupsUseCase
  readonly prepareTabGroupsDeletion: PrepareTabGroupsDeletionUseCase
}

/** 削除前の保存内容。対象のサイトがなければ、何も変更せず `null` を返す。 */
type DeletedSitesSnapshot = OpenedUrlsRestoreSnapshot | null

export type DeleteSiteUseCase = (
  command: DeleteTabGroupCommand,
) => Promise<DeletedSitesSnapshot>

export type DeleteSitesUseCase = (
  command: DeleteTabGroupsCommand,
) => Promise<DeletedSitesSnapshot>

const deleteWithProjectUrls = async (
  { buildSavedTabsSnapshot, removeUrlsFromCustomProjects }: SharedDeps,
  tabGroupIds: readonly string[],
  deleteGroups: () => Promise<unknown>,
): Promise<DeletedSitesSnapshot> => {
  const snapshot = await buildSavedTabsSnapshot({})
  const targetIds = new Set(tabGroupIds)
  const tabGroups = (snapshot.savedTabs ?? []).filter(({ id }) =>
    targetIds.has(id),
  )
  if (tabGroups.length === 0) {
    return null
  }
  await deleteGroups()
  await removeUrlsFromCustomProjects({ tabGroups })
  return { ...snapshot, deleted: { tabGroupIds } }
}

/**
 * サイトの削除を、削除前の準備・サイト自体・プロジェクト側の URL までまとめて行う。
 *
 * 保存側はこの 1 操作を 1 回の commit にする。途中まで消えた状態が残らないため、
 * 失敗時に以前の保存内容を書き戻す必要がない (issue #1274)。
 */
export const createDeleteSiteUseCase =
  (deps: DeleteSiteUseCaseDeps): DeleteSiteUseCase =>
  async ({ tabGroupId }) =>
    deleteWithProjectUrls(deps, [tabGroupId], async () => {
      // 準備は削除前のサイトを読むため、必ず先に終える。
      await deps.prepareTabGroupDeletion({ tabGroupId })
      await deps.deleteTabGroup({ tabGroupId })
    })

/** 複数サイトを、{@link createDeleteSiteUseCase} と同じく 1 操作で削除する。 */
export const createDeleteSitesUseCase =
  (deps: DeleteSitesUseCaseDeps): DeleteSitesUseCase =>
  async ({ tabGroupIds }) =>
    deleteWithProjectUrls(deps, tabGroupIds, async () => {
      await deps.prepareTabGroupsDeletion({ tabGroupIds })
      await deps.deleteTabGroups({ tabGroupIds })
    })
