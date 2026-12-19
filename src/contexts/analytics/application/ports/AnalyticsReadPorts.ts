import type { SavedTabsAnalyticsRecord } from '@/contexts/analytics/domain/analyticsRecords'

/** 分析の読み取り権限。保存済みタブの変更APIは含まない。 */
export type AnalyticsReadPorts = {
  readonly readRecords: () => Promise<readonly SavedTabsAnalyticsRecord[]>
  readonly readSettings: () => Promise<{
    readonly excludePatterns?: readonly unknown[] | undefined
  }>
}

export type AnalyticsViewsDataPlane = {
  readonly readValues: () => Promise<readonly unknown[]>
  /** 欠落したIDを削除とみなさない。変更対象は明示したIDに限る。 */
  readonly changeValues: (changes: {
    readonly put?: readonly unknown[]
    readonly delete?: readonly string[]
  }) => Promise<void>
}
