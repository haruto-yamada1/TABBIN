import type { OpenedUrlsRestoreSnapshot } from '@/contexts/saved-tabs/application/commands/RestoreOpenedUrlsSnapshotCommand'

/**
 * `DeleteTabGroupUseCase` の結果 DTO。
 *
 * 削除成功時のみ返る。Undo に必要なデータを `snapshot` にまとめ、
 * presentation 層が `RestoreOpenedUrlsSnapshotUseCase` へそのまま渡せる
 * 形にしてある。
 *
 * `removedTabGroupId` は記録ごと削除した `TabGroup` の ID。子カテゴリなどの
 * 設定があり、URL 0件の記録を残した場合は `null` (#1362)。
 * `removedUrlRecordIds` は実際に削除された `UrlRecord` の ID 集合で、
 * UI で「他で参照されていなかった URL が N 件削除されました」を
 * 表示する用途を想定。
 */
export type DeletedTabGroupDto = {
  readonly removedTabGroupId: string | null
  /**
   * 削除対象 TabGroup 内に含まれていた URL のうち、削除後に
   * どの TabGroup / CustomProject からも参照されなくなった `UrlRecordId`。
   * 空集合なら「他で参照されていたため UrlRecord は保持された」ことを示す。
   */
  readonly removedUrlRecordIds: readonly string[]
  /**
   * 復元に必要なスナップショット。
   * presentation 層が Undo を発火する際に `RestoreOpenedUrlsSnapshotCommand`
   * へそのまま渡せる形。
   */
  readonly snapshot: OpenedUrlsRestoreSnapshot
}
