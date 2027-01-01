import type {
  SavedTabsCustomProjectDto,
  SavedTabsParentCategoryDto,
  SavedTabsTabGroupDto,
  SavedTabsUrlRecordDto,
} from './SavedTabsPresentationDto'

/**
 * `RestoreOpenedUrlsSnapshotUseCase` の結果 DTO。
 *
 * `restoredTabGroups` / `restoredCustomProjects` / `restoredParentCategories` は、
 * 削除後の変更も含む復元後の全件。画面はこれで表示を置き換える (issue #1273)。
 * `restoredTabGroupCount` は、そのうち今回の復元の対象にしたサイトの件数。
 * `restoredUrlRecords` は、今回の復元で足した URL だけを含む。
 *
 * `restoredCustomProjectOrder` は snapshot に `customProjectOrder` が
 * 含まれていたときだけ値を返し、未指定なら `undefined` のまま。
 * 既存データ（`order` 未保存の snapshot）と後方互換を保つため、
 * 必須フィールドにはしない。
 */
export type RestoredSnapshotDto = {
  readonly restoredTabGroupCount: number
  readonly restoredTabGroups: readonly SavedTabsTabGroupDto[]
  readonly restoredUrlRecords: readonly SavedTabsUrlRecordDto[]
  readonly restoredCustomProjects: readonly SavedTabsCustomProjectDto[]
  readonly restoredParentCategories: readonly SavedTabsParentCategoryDto[]
  readonly restoredCustomProjectOrder?: readonly string[]
}
