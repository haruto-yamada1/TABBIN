import type { ComponentType } from 'react'

import type {
  AnalyticsChart,
  AnalyticsQuery,
  SavedAnalyticsView,
  SavedTabsInsightRecord,
} from '@/contexts/analytics/application/queries/analyticsPresentationQuery'

export type AnalyticsChartSelection = {
  label: string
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
    protectFavoriteFromAutoRemoval: boolean
    removeTabAfterOpen: boolean
  }>
  /** 段階的に開く。中止で開かなかった分は、開けた URL にも失敗にも含めない。 */
  readonly openUrls: (
    urls: readonly string[],
    options: {
      readonly openInBackground: boolean
      readonly openInNewWindow: boolean
      readonly signal: AbortSignal
    },
  ) => Promise<{
    readonly hasFailure: boolean
    readonly openedUrls: readonly string[]
  }>
  /** 開けた URL を保存一覧から削除する。削除するものがなければ null を返す。 */
  readonly removeOpenedRecords: (
    ids: readonly string[],
    options: { readonly protectFavorite: boolean },
  ) => Promise<{
    readonly count: number
    readonly undo: () => Promise<void>
  } | null>
  /** 削除する URL を渡し、その削除だけを取り消す操作を受け取る。 */
  readonly prepareDeleteUndo: (
    urls: readonly string[],
  ) => Promise<() => Promise<void>>
  readonly removeUrlFromStorage: (url: string) => Promise<void>
  readonly removeUrlRecordsFromStorage: (ids: string[]) => Promise<void>
}
