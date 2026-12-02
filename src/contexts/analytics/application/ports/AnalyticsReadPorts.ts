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
  readonly replaceValues: (values: readonly unknown[]) => Promise<void>
}
