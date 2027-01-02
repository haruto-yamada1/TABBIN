import type {
  AnalyticsChart,
  SavedTabsInsightRecord,
  AnalyticsQuery,
  SavedAnalyticsView,
} from '@/contexts/analytics/application/queries/analyticsPresentationQuery'
import { mergeRecordsByUrl } from '@/contexts/analytics/application/queries/analyticsPresentationQuery'
import {
  filterAnalyticsRecords,
  generateAnalyticsResult,
  getLabelsForGroup,
  normalizeAnalyticsQuery,
  parseAnalyticsQuery,
} from '@/contexts/analytics/presentation/lib/analytics'

import type { AnalyticsChatMessage } from './AnalyticsRouteProps'

/**
 * Radix の ScrollArea は中身を `display: table` の要素で包むため、折り返せない長い名前があると
 * ペインより広がり、右側が切れて横スクロールもできなくなる。中身の幅をペインに固定する。
 */
export const FIT_SCROLL_CONTENT_CLASS =
  '[&>[data-radix-scroll-area-viewport]>div]:!block'

const ANALYTICS_DRILLDOWN_HEADING_ID = 'analytics-drilldown-heading'

/** 詳細を描画したあとで画面内へ送り、見出しへフォーカスを移す。 */
const focusAnalyticsDrilldownHeading = (): void => {
  requestAnimationFrame(() => {
    const heading = document.querySelector<HTMLElement>(
      `#${ANALYTICS_DRILLDOWN_HEADING_ID}`,
    )
    heading?.focus({ preventScroll: true })
    const panel = heading?.closest('section')
    if (panel && typeof panel.scrollIntoView === 'function') {
      panel.scrollIntoView({ block: 'start' })
    }
  })
}

const parseGroupBy = (value: string): AnalyticsQuery['groupBy'] => {
  switch (value) {
    case 'collection':
    case 'collectionCategory':
    case 'collectionGroup':
    case 'domain':
    case 'parentCategory':
    case 'project':
    case 'projectCategory':
    case 'subCategory':
    case 'timeRecent':
    case 'timeTop': {
      return value
    }
    default: {
      return 'domain'
    }
  }
}

const parseChartType = (value: string): AnalyticsQuery['chartType'] => {
  switch (value) {
    case 'area':
    case 'bar':
    case 'line':
    case 'pie':
    case 'radar': {
      return value
    }
    default: {
      return 'bar'
    }
  }
}

const parseMetric = (value: string): NonNullable<AnalyticsQuery['metric']> => {
  switch (value) {
    case 'first-saved':
    case 'last-saved':
    case 'membership-added': {
      return value
    }
    default: {
      return 'first-saved'
    }
  }
}

const parseCollectionType = (
  value: string,
): NonNullable<AnalyticsQuery['collectionType']> => {
  switch (value) {
    case 'all':
    case 'custom':
    case 'domain': {
      return value
    }
    default: {
      return 'all'
    }
  }
}

const getLatestAnalyticsQuery = (
  toolTraces: AnalyticsChatMessage['toolTraces'],
): AnalyticsQuery | null => {
  if (!toolTraces) {
    return null
  }

  for (const toolTrace of [...toolTraces].toReversed()) {
    if (toolTrace.toolName !== 'generateSavedTabsAnalytics') {
      continue
    }

    const query: unknown =
      toolTrace.output && typeof toolTrace.output === 'object'
        ? Reflect.get(toolTrace.output, 'query')
        : undefined
    const parsedQuery = parseAnalyticsQuery(query)
    if (parsedQuery) {
      return parsedQuery
    }
  }

  return null
}

/**
 * 末尾の回答がグラフを含む場合だけ返す。会話は毎回全件が通知されるため、
 * 過去の回答までさかのぼると、手動で変えた条件を古い条件で上書きする。
 */
const getLatestAssistantCharts = (
  messages: AnalyticsChatMessage[],
): {
  charts: AnalyticsChart[]
  query: AnalyticsQuery | null
} | null => {
  const message = messages.at(-1)
  if (message?.role !== 'assistant' || !message.charts?.length) {
    return null
  }

  return {
    charts: message.charts,
    query: getLatestAnalyticsQuery(message.toolTraces),
  }
}

const awaitableEmptyRecords: SavedTabsInsightRecord[] = []

const BULK_OPEN_THRESHOLD = 10

const shouldConfirmBulkOpen = (recordCount: number): boolean =>
  recordCount >= BULK_OPEN_THRESHOLD
const noop = (): void => {}

const shouldSkipSingleDelete = ({
  deletingUrl,
  isBulkDeleting,
}: {
  deletingUrl: string | null
  isBulkDeleting: boolean
}): boolean => Boolean(deletingUrl || isBulkDeleting) // eslint-disable-line typescript/prefer-nullish-coalescing -- `||` needed: empty string URL should fall through

const shouldSkipOpenAll = (recordCount: number): boolean => recordCount === 0

const shouldSkipBulkDelete = ({
  deletingUrl,
  isBulkDeleting,
  matchingRecordCount,
}: {
  deletingUrl: string | null
  isBulkDeleting: boolean
  matchingRecordCount: number
}): boolean =>
  matchingRecordCount === 0 || Boolean(deletingUrl || isBulkDeleting) // eslint-disable-line typescript/prefer-nullish-coalescing -- `||` needed: empty string URL should fall through

const shouldIgnoreBulkDeleteDialogClose = ({
  isBulkDeleting,
  isOpen,
}: {
  isBulkDeleting: boolean
  isOpen: boolean
}): boolean => !isOpen && isBulkDeleting

const shouldIgnoreSingleDeleteDialogClose = ({
  deletingUrl,
  isOpen,
}: {
  deletingUrl: string | null
  isOpen: boolean
}): boolean => !isOpen && Boolean(deletingUrl)

const getDrilldownMatchingRecords = (
  selection: AnalyticsDrilldownSelection | null,
): SavedTabsInsightRecord[] => selection?.matchingRecords ?? []

const runSingleDeleteWhenAllowed = async ({
  deletingUrl,
  isBulkDeleting,
  onRun,
}: {
  deletingUrl: string | null
  isBulkDeleting: boolean
  onRun: () => Promise<void>
}): Promise<boolean> => {
  if (shouldSkipSingleDelete({ deletingUrl, isBulkDeleting })) {
    return false
  }

  await onRun()
  return true
}

const runBulkDeleteWhenAllowed = async ({
  deletingUrl,
  isBulkDeleting,
  matchingRecordCount,
  onRun,
}: {
  deletingUrl: string | null
  isBulkDeleting: boolean
  matchingRecordCount: number
  onRun: () => Promise<void>
}): Promise<boolean> => {
  if (
    shouldSkipBulkDelete({
      deletingUrl,
      isBulkDeleting,
      matchingRecordCount,
    })
  ) {
    return false
  }

  await onRun()
  return true
}

type DeleteClickAction = 'confirm' | 'delete' | 'skip'
const getDeleteClickAction = ({
  confirmDeleteEach,
  deletingUrl,
  isBulkDeleting,
}: {
  confirmDeleteEach: boolean
  deletingUrl: string | null
  isBulkDeleting: boolean
}): DeleteClickAction => {
  if (shouldSkipSingleDelete({ deletingUrl, isBulkDeleting })) {
    return 'skip'
  }

  return confirmDeleteEach ? 'confirm' : 'delete'
}

type OpenAllAction = 'confirm' | 'open' | 'skip'
const getOpenAllAction = (recordCount: number): OpenAllAction => {
  if (shouldSkipOpenAll(recordCount)) {
    return 'skip'
  }

  return shouldConfirmBulkOpen(recordCount) ? 'confirm' : 'open'
}

type DeleteAllAction = 'confirm' | 'delete' | 'skip'
const getDeleteAllAction = ({
  confirmDeleteAll,
  deletingUrl,
  isBulkDeleting,
  matchingRecordCount,
}: {
  confirmDeleteAll: boolean
  deletingUrl: string | null
  isBulkDeleting: boolean
  matchingRecordCount: number
}): DeleteAllAction => {
  if (
    shouldSkipBulkDelete({
      deletingUrl,
      isBulkDeleting,
      matchingRecordCount,
    })
  ) {
    return 'skip'
  }

  return confirmDeleteAll ? 'confirm' : 'delete'
}

const getNextBulkDeleteDialogOpen = ({
  currentOpen,
  isBulkDeleting,
  isOpen,
}: {
  currentOpen: boolean
  isBulkDeleting: boolean
  isOpen: boolean
}): boolean =>
  shouldIgnoreBulkDeleteDialogClose({ isBulkDeleting, isOpen })
    ? currentOpen
    : isOpen

const getNextDeleteTargetAfterDialogOpenChange = ({
  currentTarget,
  deletingUrl,
  isOpen,
}: {
  currentTarget: SavedTabsInsightRecord | null
  deletingUrl: string | null
  isOpen: boolean
}): SavedTabsInsightRecord | null => {
  if (shouldIgnoreSingleDeleteDialogClose({ deletingUrl, isOpen })) {
    return currentTarget
  }

  if (isOpen) {
    return currentTarget
  }

  return null
}

const getAnalyticsDateLocale = (language: string): 'en-US' | 'ja-JP' =>
  language === 'ja' ? 'ja-JP' : 'en-US'

const normalizeAnalyticsRouteQuery = (
  analyticsQuery: AnalyticsQuery,
): AnalyticsQuery => ({
  ...normalizeAnalyticsQuery(analyticsQuery),
  mode: 'both',
})

type AnalyticsDrilldownSelection = {
  label: string
  matchingRecords: SavedTabsInsightRecord[]
  seriesKey?: string
  specTitle: string
  /** 項目の一覧から開いた詳細。グラフの固定を外し、見出しを隠さない。 */
  shouldFocusDetail?: boolean
}

type ViewNameValidationError = 'duplicate' | 'required'

type AnalyticsChartMessages = NonNullable<
  Parameters<typeof generateAnalyticsResult>[2]
>['messages']

const getAnalyticsChartDatumLabels = (
  data: { label?: unknown }[] | undefined,
): string[] =>
  data?.reduce<string[]>((items, datum) => {
    // eslint-disable-next-line typescript/no-base-to-string
    const label = String(datum.label ?? '')
    if (label) {
      items.push(label)
    }
    return items
  }, []) ?? []

const getDrilldownLabelsForRecord = (
  record: SavedTabsInsightRecord,
  query: AnalyticsQuery,
  uncategorizedLabel: string,
  chartMessages: AnalyticsChartMessages,
): string[] => {
  if (query.groupBy === 'timeRecent' || query.groupBy === 'timeTop') {
    return getAnalyticsChartDatumLabels(
      generateAnalyticsResult(
        [record],
        {
          ...query,
          compareBy: 'none',
        },
        chartMessages !== undefined ? { messages: chartMessages } : {},
      ).chartSpecs[0]?.data,
    )
  }
  return getLabelsForGroup(
    record,
    query.groupBy,
    uncategorizedLabel,
    query.collectionType,
  )
}

const matchesDrilldownMode = ({
  record,
  query,
  seriesKey,
}: {
  record: SavedTabsInsightRecord
  query: AnalyticsQuery
  seriesKey?: string
}): boolean => {
  if (query.compareBy !== 'mode' || !seriesKey) {
    return true
  }

  if (seriesKey === 'domain') {
    return record.savedInTabGroups.length > 0
  }

  if (seriesKey === 'custom') {
    return record.savedInProjects.length > 0
  }

  return true
}

const matchesDrilldownLabel = ({
  label,
  query,
  record,
  seriesKey,
  uncategorizedLabel,
  chartMessages,
}: {
  label: string
  query: AnalyticsQuery
  record: SavedTabsInsightRecord
  seriesKey?: string
  uncategorizedLabel: string
  chartMessages: AnalyticsChartMessages
}): boolean => {
  const normalizedLabel = label.trim().toLowerCase()
  if (!normalizedLabel) {
    return false
  }

  if (
    !matchesDrilldownMode({
      query,
      record,
      ...(seriesKey !== undefined ? { seriesKey } : {}),
    })
  ) {
    return false
  }

  return getDrilldownLabelsForRecord(
    record,
    query,
    uncategorizedLabel,
    chartMessages,
  ).some((value) => value.toLowerCase() === normalizedLabel)
}

/** 内訳に出す保存タブ。URL ごとに1件なので、件数と一括操作の対象が一致する。 */
const selectDrilldownRecords = ({
  records,
  ...match
}: Omit<Parameters<typeof matchesDrilldownLabel>[0], 'record'> & {
  records: readonly SavedTabsInsightRecord[]
}): SavedTabsInsightRecord[] =>
  mergeRecordsByUrl(
    records.filter((record) => matchesDrilldownLabel({ ...match, record })),
  )

const rebuildAnalyticsDrilldownSelection = ({
  chartMessages,
  currentSelection,
  nextRecords,
  query,
  uncategorizedLabel,
}: {
  chartMessages: AnalyticsChartMessages
  currentSelection: AnalyticsDrilldownSelection | null
  nextRecords: SavedTabsInsightRecord[]
  query: AnalyticsQuery
  uncategorizedLabel: string
}): AnalyticsDrilldownSelection | null => {
  if (!currentSelection) {
    return null
  }

  return {
    ...currentSelection,
    matchingRecords: selectDrilldownRecords({
      chartMessages,
      label: currentSelection.label,
      query,
      records: filterAnalyticsRecords(
        nextRecords,
        query,
        chartMessages !== undefined ? { messages: chartMessages } : {},
      ),
      ...(currentSelection.seriesKey !== undefined
        ? { seriesKey: currentSelection.seriesKey }
        : {}),
      uncategorizedLabel,
    }),
  }
}

const runConfirmedDelete = (
  deleteTarget: SavedTabsInsightRecord | null,
  performDelete: (record: SavedTabsInsightRecord) => Promise<void>,
): boolean => {
  if (!deleteTarget) {
    return false
  }

  void performDelete(deleteTarget)
  return true
}

const getViewNameValidationError = ({
  savedViews,
  viewName,
}: {
  savedViews: SavedAnalyticsView[]
  viewName: string
}): ViewNameValidationError | null => {
  const trimmedViewName = viewName.trim()

  if (!trimmedViewName) {
    return 'required'
  }

  return savedViews.some((view) => view.name.trim() === trimmedViewName)
    ? 'duplicate'
    : null
}

export type {
  AnalyticsChartMessages,
  AnalyticsDrilldownSelection,
  DeleteAllAction,
  DeleteClickAction,
  OpenAllAction,
  ViewNameValidationError,
}
export {
  ANALYTICS_DRILLDOWN_HEADING_ID,
  awaitableEmptyRecords,
  focusAnalyticsDrilldownHeading,
  getAnalyticsChartDatumLabels,
  getAnalyticsDateLocale,
  getDeleteAllAction,
  getDeleteClickAction,
  getDrilldownLabelsForRecord,
  getDrilldownMatchingRecords,
  getLatestAnalyticsQuery,
  getLatestAssistantCharts,
  getNextBulkDeleteDialogOpen,
  getNextDeleteTargetAfterDialogOpenChange,
  getOpenAllAction,
  getViewNameValidationError,
  matchesDrilldownLabel,
  noop,
  normalizeAnalyticsRouteQuery,
  parseChartType,
  parseCollectionType,
  parseGroupBy,
  parseMetric,
  rebuildAnalyticsDrilldownSelection,
  runBulkDeleteWhenAllowed,
  runConfirmedDelete,
  runSingleDeleteWhenAllowed,
  selectDrilldownRecords,
  shouldConfirmBulkOpen,
  shouldIgnoreBulkDeleteDialogClose,
  shouldIgnoreSingleDeleteDialogClose,
  shouldSkipBulkDelete,
  shouldSkipOpenAll,
  shouldSkipSingleDelete,
}
