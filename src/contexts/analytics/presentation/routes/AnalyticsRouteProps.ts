import type { ComponentType } from 'react'

import type {
  AnalyticsChart,
  AnalyticsQuery,
  SavedAnalyticsView,
  SavedTabsInsightRecord,
} from '@/contexts/analytics/application/queries/analyticsPresentationQuery'

export type AnalyticsChartSelection = {
  label: string
  /** 項目の一覧から開いたときは true。開いた詳細へフォーカスを移す。 */
  shouldFocusDetail?: boolean
  seriesKey?: string
  spec: AnalyticsChart
}

export type AnalyticsChatMessage = {
  role: 'user' | 'assistant'
  charts?: AnalyticsChart[]
  toolTraces?: { toolName: string; output?: unknown }[]
}

export type AnalyticsRouteProps = {
  readonly ChartRenderer: ComponentType<{
    charts: AnalyticsChart[]
    /** 呼び出し側が枠を持つときは false にして、枠の二重表示を避ける。 */
    isFramed?: boolean
    onChartPointClick?: (selection: AnalyticsChartSelection) => void
  }>
  readonly ChatWidget: ComponentType<{
    historyVariant: 'dropdown'
    onMessagesChange: (messages: AnalyticsChatMessage[]) => void
  }>
  readonly loadAnalyticsRecords: () => Promise<SavedTabsInsightRecord[]>
  readonly loadSavedAnalyticsViews: () => Promise<SavedAnalyticsView[]>
  readonly createSavedAnalyticsView: (input: {
    name: string
    query: AnalyticsQuery
  }) => SavedAnalyticsView
  readonly saveView: (view: SavedAnalyticsView) => Promise<void>
  readonly deleteSavedAnalyticsView: (id: string) => Promise<void>
  readonly subscribeViews: (listener: () => void) => () => void
  readonly requireUserSettings: () => Promise<{
    confirmDeleteEach: boolean
    confirmDeleteAll: boolean
    openAllInNewWindow: boolean
    openUrlInBackground: boolean
  }>
  /** 段階的に開く。中止で開かなかった分を除き、全件開けたかを返す。 */
  readonly openUrls: (
    urls: readonly string[],
    options: {
      readonly openInBackground: boolean
      readonly openInNewWindow: boolean
      readonly signal: AbortSignal
    },
  ) => Promise<boolean>
  /** 削除する URL を渡し、その削除だけを取り消す操作を受け取る。 */
  readonly prepareDeleteUndo: (
    urls: readonly string[],
  ) => Promise<() => Promise<void>>
  readonly removeUrlFromStorage: (url: string) => Promise<void>
  readonly removeUrlRecordsFromStorage: (ids: string[]) => Promise<void>
}
