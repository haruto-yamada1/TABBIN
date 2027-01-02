import type {
  SavedTabsCustomProjectDto,
  SavedTabsParentCategoryDto,
  SavedTabsTabGroupDto,
  SavedTabsUrlRecordDto,
} from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDto'
import type { DeletionTarget } from '@/contexts/saved-tabs/domain/services/DeletionUndoMerger'

/**
 * `RestoreOpenedUrlsSnapshotUseCase` の入力。
 *
 * 「開いたあとに削除された URL を Undo で戻す」シナリオのため、
 * `DeleteTabGroupUseCase` / `OpenSavedUrlUseCase` の結果 DTO が
 * この形に変換されて渡される。
 *
 * 全フィールド optional とし、snapshot が部分的にしか残っていない
 * ケース（例: `customProjects` だけ未保存）でも安全に復元できるようにする。
 *
 * 保存一覧全体の snapshot を渡すときは `deleted` に削除の対象を入れる。
 * 省略すると snapshot の全件を失われたものとみなすため、削除後に別の操作で
 * 消した項目も復活する (issue #1273)。
 *
 * @example
 * ```ts
 * await restoreOpenedUrlsSnapshotUseCase({
 *   snapshot: {
 *     savedTabs: previousTabGroups,
 *     urlRecords: previousUrlRecords,
 *   },
 * })
 * ```
 */
export type OpenedUrlsRestoreSnapshot = {
  readonly deleted?: DeletionTarget
  readonly savedTabs?: readonly SavedTabsTabGroupDto[]
  /** `normalizedUrl` が分かっていれば、保存し直した URL の照合に使う。 */
  readonly urlRecords?: readonly (SavedTabsUrlRecordDto & {
    readonly normalizedUrl?: string
  })[]
  readonly customProjects?: readonly SavedTabsCustomProjectDto[]
  readonly customProjectOrder?: readonly string[]
  readonly parentCategories?: readonly SavedTabsParentCategoryDto[]
}

/**
 * `RestoreOpenedUrlsSnapshotUseCase` の入力。
 *
 * snapshot は use-case の DTO から渡されることを想定。UI 側で
 * 「Undo」ボタンを押す前に `useState` などで保持しておく。
 */
export type RestoreOpenedUrlsSnapshotCommand = {
  readonly snapshot: OpenedUrlsRestoreSnapshot
}
