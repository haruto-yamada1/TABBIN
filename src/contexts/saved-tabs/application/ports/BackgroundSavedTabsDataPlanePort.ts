import type { ExpiredUrlRecoveryDto } from '@/contexts/saved-tabs/application/dto/ExpiredUrlRecoveryDto'
import type { PersistenceVersionedSavedTabsSnapshot } from '@/contexts/saved-tabs/application/ports/PersistenceV2SnapshotReaderPort'

export type SavedTabsInsightRecord = {
  readonly domain: string
  readonly id: string
  readonly parentCategories: string[]
  readonly projectCategories: string[]
  readonly savedAt: number
  readonly savedInProjects: string[]
  readonly savedInTabGroups: string[]
  readonly subCategories: string[]
  readonly title: string
  readonly url: string
}

export type SavedTabsAnalyticsMetric =
  | 'first-saved'
  | 'last-saved'
  | 'membership-added'

export type SavedTabsAnalyticsRecord = SavedTabsInsightRecord & {
  readonly collectionType?: 'custom' | 'domain'
  readonly eventId: string
  readonly metric: SavedTabsAnalyticsMetric
  readonly timestampAccuracy: 'exact' | 'legacy-fallback'
  /** URL の現在の所属。グラフの分類には使わず、絞り込みの判定にだけ使う。 */
  readonly urlClassification?: Pick<
    SavedTabsInsightRecord,
    | 'parentCategories'
    | 'projectCategories'
    | 'savedInProjects'
    | 'subCategories'
  >
}

export type BackgroundSavedTabInput = {
  readonly title?: string
  readonly url?: string
}

export type BackgroundSavedTabsRemoveExpiredUrlsOptions = {
  readonly protectFavoriteFromAutoRemoval: boolean
  /**
   * 保存一覧を読んだ後に呼ぶ。false なら何も削除しない。
   * 設定の確認後に取り込まれた URL を、古い設定で消さないために使う (#1311)。
   */
  readonly isPolicyCurrent?: () => Promise<boolean>
}

export type BackgroundSavedTabsRemoveUrlOptions = {
  readonly protectFavorite?: boolean
}

/** 保存されているのに、どの一覧にも表示されない URL (#1361)。 */
export type HiddenSavedUrl = {
  readonly id: string
  readonly title: string
  readonly url: string
}

export type BackgroundSavedTabsDataPlane = {
  readonly discardExpiredUrls: (ids: readonly string[]) => Promise<number>
  readonly listExpiredUrls: () => Promise<readonly ExpiredUrlRecoveryDto[]>
  /**
   * `waitForPageRead` を指定すると、新しく読み取らずに、画面が保存一覧を
   * 読んだときの検査結果を使う。保存一覧を必ず読む画面だけで指定する。
   */
  readonly listHiddenUrls: (options?: {
    readonly waitForPageRead?: boolean
  }) => Promise<readonly HiddenSavedUrl[]>
  readonly purgeExpiredUrls: () => Promise<void>
  /** 隠れた URL を一覧へ戻す。利用者が明示的に選んだときだけ呼ぶ。 */
  readonly relistHiddenUrls: (ids: readonly string[]) => Promise<number>
  readonly restoreExpiredUrls: (ids: readonly string[]) => Promise<number>
  readonly restoreExpiredUrlsWithUndo: (ids: readonly string[]) => Promise<{
    readonly result: number
    readonly undo?: () => Promise<void>
  }>
  readonly readAnalyticsRecords: () => Promise<
    readonly SavedTabsAnalyticsRecord[]
  >
  readonly readInsightRecords: () => Promise<readonly SavedTabsInsightRecord[]>
  readonly readUndoSnapshot: () => Promise<PersistenceVersionedSavedTabsSnapshot>
  readonly removeExpiredUrls: (
    cutoffTime: number,
    currentTime: number,
    options?: BackgroundSavedTabsRemoveExpiredUrlsOptions,
  ) => Promise<{ readonly removedCount: number; readonly sourceCount: number }>
  /** 開いている URL の削除。`getOpenUrls` が確定直前に空なら何も書き込まず 0 を返す。 */
  readonly removeOpenUrls: (
    getOpenUrls: () => ReadonlySet<string>,
    options: { readonly protectFavorite: boolean },
  ) => Promise<number>
  readonly removeUrl: (
    url: string,
    urlRecordId?: string,
    options?: BackgroundSavedTabsRemoveUrlOptions,
  ) => Promise<number>
  readonly removeUrlIds: (urlIds: readonly string[]) => Promise<number>
  /**
   * `urls` の削除を取り消す。`snapshot` は削除前の保存一覧。
   * 失われた項目だけを統合し、削除後の変更は残す (#1273)。
   */
  readonly restoreDeletedUrls: (
    snapshot: PersistenceVersionedSavedTabsSnapshot,
    urls: readonly string[],
  ) => Promise<void>
  /**
   * 保存一覧全体を `snapshot` へ置き換える。検証用データの準備と後始末に使う。
   * 後から加えた変更も消えるため、利用者の「元に戻す」には使わない。
   */
  readonly restoreUndoSnapshot: (
    snapshot: PersistenceVersionedSavedTabsSnapshot,
  ) => Promise<void>
  readonly saveTabs: (
    tabs: readonly BackgroundSavedTabInput[],
    options?: {
      readonly preserveExisting?: boolean
      readonly preserveExistingTitle?: boolean
    },
  ) => Promise<
    | undefined
    | {
        readonly savedUrls: readonly string[]
        /** 既存 URL の再保存で保存先が変わらなかった件数 (issue #923)。 */
        readonly resavedRefreshedCount: number
        /** 既存 URL の再保存で保存先プロジェクトが変わった件数 (issue #923)。 */
        readonly resavedMovedCount: number
      }
    | {
        readonly savedCount: number
        readonly existingCount: number
      }
  >
  readonly updateTabTimestamps: (
    timestamp: number,
  ) => Promise<{ readonly success: boolean }>
}
