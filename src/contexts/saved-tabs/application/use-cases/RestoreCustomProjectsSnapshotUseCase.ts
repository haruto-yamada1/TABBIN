import type { OpenedUrlsRestoreSnapshot } from '@/contexts/saved-tabs/application/commands/RestoreOpenedUrlsSnapshotCommand'
import type { SavedTabsCustomProjectRawSnapshotDto } from '@/contexts/saved-tabs/application/dto/SavedTabsCustomProjectRawSnapshotDto'
import type { SavedTabsCustomProjectDto } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDto'
import type { SavedTabsUrlRecordRawSnapshotDto } from '@/contexts/saved-tabs/application/dto/SavedTabsUrlRecordRawSnapshotDto'

import type { RestoreOpenedUrlsSnapshotUseCaseDeps } from './RestoreOpenedUrlsSnapshotUseCase'
import { createRestoreOpenedUrlsSnapshotUseCase } from './RestoreOpenedUrlsSnapshotUseCase'

/**
 * undo 復元で `RestoreCustomProjectsSnapshotUseCase` に渡す payload。
 *
 * `getCustomProjectUndoSnapshotQuery` の戻り値 (`CustomProjectUndoSnapshot`)
 * は「該当データが無いときフィールドが省略される optional」だが、
 * 復元用 payload では `customProjects` を必須とする。
 *
 * `openedUrlsSnapshot` があれば、復元する内容はそれだけで決まる。
 * 無ければ、プロジェクトの snapshot だけを復元の対象にする。
 */
export type RestoreCustomProjectsSnapshotPayload = {
  readonly customProjectOrder?: readonly string[]
  readonly customProjects: readonly SavedTabsCustomProjectDto[]
  readonly customProjectsRaw?: readonly SavedTabsCustomProjectRawSnapshotDto[]
  readonly openedUrlsSnapshot?: OpenedUrlsRestoreSnapshot
  readonly urlRecordsRaw?: readonly SavedTabsUrlRecordRawSnapshotDto[]
}

/**
 * `RestoreCustomProjectsSnapshotUseCase` の入力。
 */
export type RestoreCustomProjectsSnapshotCommand = {
  readonly payload: RestoreCustomProjectsSnapshotPayload
}

/**
 * `RestoreCustomProjectsSnapshotUseCase` の戻り値。
 *
 * 副作用完了だけを表す `void`。
 */
export type RestoreCustomProjectsSnapshotUseCase = (
  command: RestoreCustomProjectsSnapshotCommand,
) => Promise<void>

/**
 * `RestoreCustomProjectsSnapshotUseCase` が依存する repository 群。
 */
export type RestoreCustomProjectsSnapshotUseCaseDeps =
  RestoreOpenedUrlsSnapshotUseCaseDeps

const toUndoSnapshot = ({
  customProjectOrder,
  customProjects,
  customProjectsRaw,
  openedUrlsSnapshot,
  urlRecordsRaw = [],
}: RestoreCustomProjectsSnapshotPayload): OpenedUrlsRestoreSnapshot => {
  if (!openedUrlsSnapshot) {
    return {
      customProjects: customProjectsRaw ?? customProjects,
      ...(customProjectOrder ? { customProjectOrder } : {}),
    }
  }
  const rawById = new Map(urlRecordsRaw.map((record) => [record.id, record]))
  return {
    ...openedUrlsSnapshot,
    // 取り込んだ記録は `url` と `normalizedUrl` が違うことがある。保存し直した
    // URL を別の URL とみなすと、同じ URL が2件になる (#1268)。
    urlRecords: (openedUrlsSnapshot.urlRecords ?? []).map((record) => {
      const raw = rawById.get(record.id)
      return raw ? { ...record, normalizedUrl: raw.normalizedUrl } : record
    }),
  }
}

/**
 * 今回の復元で足した URL に、`UrlRecord` が持たない保存日時などの記録を戻す。
 * いまある URL の記録は変えない。
 */
const restoreRawUrlRecords = async (
  repository: RestoreCustomProjectsSnapshotUseCaseDeps['urlRecordRepository'],
  snapshot: readonly SavedTabsUrlRecordRawSnapshotDto[],
  restoredIds: ReadonlySet<string>,
): Promise<void> => {
  const restored = new Map(
    snapshot
      .filter(({ id }) => restoredIds.has(id))
      .map((record) => [record.id, record]),
  )
  if (
    restored.size === 0 ||
    !repository.findAllRaw ||
    !repository.restoreAllRaw
  ) {
    return
  }
  const current = await repository.findAllRaw()
  await repository.restoreAllRaw(
    current.map((record) => restored.get(record.id) ?? record),
  )
}

/**
 * `RestoreCustomProjectsSnapshotUseCase` を生成する (issue #538)。
 *
 * ドメイン表示の Undo と同じ規則で復元する (issue #1359)。削除で失われた
 * 項目だけをいまの状態へ足し、削除後の変更は上書きせず、削除後に消した
 * ものは復活させない。規則は `DeletionUndoMerger` だけが持つため、ここでは
 * `RestoreOpenedUrlsSnapshotUseCase` へ委譲し、統合の判断を加えない。
 *
 * @example
 * ```ts
 * const restoreCustomProjectsSnapshot = createRestoreCustomProjectsSnapshotUseCase({
 *   customProjectRepository, tabGroupRepository,
 *   urlRecordRepository, parentCategoryRepository,
 * })
 * await restoreCustomProjectsSnapshot({ payload: snapshot })
 * ```
 */
export const createRestoreCustomProjectsSnapshotUseCase = (
  deps: RestoreCustomProjectsSnapshotUseCaseDeps,
): RestoreCustomProjectsSnapshotUseCase => {
  const restoreOpenedUrlsSnapshot = createRestoreOpenedUrlsSnapshotUseCase(deps)
  return async ({ payload }) => {
    const { restoredUrlRecords } = await restoreOpenedUrlsSnapshot({
      snapshot: toUndoSnapshot(payload),
    })
    await restoreRawUrlRecords(
      deps.urlRecordRepository,
      payload.urlRecordsRaw ?? [],
      new Set(restoredUrlRecords.map(({ id }) => id)),
    )
  }
}
