import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Card } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { UNDO_TOAST_DURATION_MS } from '@/components/ui/undo-toast'
import type {
  AnalyticsChart,
  SavedTabsInsightRecord,
  AnalyticsQuery,
  AnalyticsHealth,
  SavedAnalyticsView,
} from '@/contexts/analytics/application/queries/analyticsPresentationQuery'
import { calculateAnalyticsHealth } from '@/contexts/analytics/application/queries/analyticsPresentationQuery'
import {
  filterAnalyticsRecords,
  generateAnalyticsResult,
  getDefaultAnalyticsQuery,
} from '@/contexts/analytics/presentation/lib/analytics'
import {
  createAnalyticsSampleRecords,
  shouldShowAnalyticsGhostPreview,
} from '@/contexts/analytics/presentation/lib/analyticsSampleData'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import type { TranslateFn } from '@/features/i18n/context/I18nProvider'
import { cn } from '@/lib/utils'

import { AnalyticsDialogs } from './AnalyticsDialogs'
import { AnalyticsDrilldownPanel } from './AnalyticsDrilldownPanel'
import { AnalyticsGhostPreview } from './AnalyticsGhostPreview'
import { AnalyticsHealthPanel } from './AnalyticsHealthPanel'
import type {
  AnalyticsChartMessages,
  AnalyticsDrilldownSelection,
  DeleteAllAction,
  DeleteClickAction,
  OpenAllAction,
  ViewNameValidationError,
} from './analyticsRoute.helpers'
import {
  FIT_SCROLL_CONTENT_CLASS,
  awaitableEmptyRecords,
  getDeleteAllAction,
  getDeleteClickAction,
  getDrilldownMatchingRecords,
  getLatestAssistantCharts,
  getNextBulkDeleteDialogOpen,
  getNextDeleteTargetAfterDialogOpenChange,
  getOpenAllAction,
  getViewNameValidationError,
  noop,
  normalizeAnalyticsRouteQuery,
  rebuildAnalyticsDrilldownSelection,
  runBulkDeleteWhenAllowed,
  runConfirmedDelete,
  runSingleDeleteWhenAllowed,
  selectDrilldownRecords,
  shouldConfirmBulkOpen,
} from './analyticsRoute.helpers'
import type {
  AnalyticsChartSelection,
  AnalyticsChatMessage,
  AnalyticsRouteProps,
} from './AnalyticsRouteProps'
import { AnalyticsSidebar } from './AnalyticsSidebar'
import { useAnalyticsHealth } from './useAnalyticsHealth'

const defaultAnalyticsQuery = getDefaultAnalyticsQuery()

type AnalyticsGhostPreviewData = {
  chartSpecs: AnalyticsChart[]
  health: AnalyticsHealth
}

const CanvasPane = ({
  ChartRenderer,
  ghostPreview,
  health,
  isReviewingHealth,
  onReviewHealth,
  aiChartSpecs,
  deletingUrl,
  drilldownSelection,
  generatedChartSpecs,
  handleChartPointClick,
  handleDeleteAllClick,
  handleDeleteClick,
  handleOpenAllClick,
  isDeleteActionDisabled,
  isUsingAiCharts,
  language,
  summary,
  t,
}: {
  ChartRenderer: AnalyticsRouteProps['ChartRenderer']
  ghostPreview: AnalyticsGhostPreviewData | null
  health: AnalyticsHealth | null
  isReviewingHealth: boolean
  onReviewHealth: (records: SavedTabsInsightRecord[], label: string) => void
  aiChartSpecs: AnalyticsChart[]
  deletingUrl: string | null
  drilldownSelection: AnalyticsDrilldownSelection | null
  generatedChartSpecs: {
    charts: AnalyticsChart[]
    summary: string
  }
  handleChartPointClick: (selection: AnalyticsChartSelection) => void
  handleDeleteAllClick: () => void
  handleDeleteClick: (record: SavedTabsInsightRecord) => void
  handleOpenAllClick: () => void
  isDeleteActionDisabled: boolean
  isUsingAiCharts: boolean
  language: string
  summary: string
  t: (key: string) => string
}) => {
  const content = ghostPreview ? (
    <AnalyticsGhostPreview
      ChartRenderer={ChartRenderer}
      chartSpecs={ghostPreview.chartSpecs}
      health={ghostPreview.health}
    />
  ) : (
    <>
      {health ? (
        <AnalyticsHealthPanel health={health} onReview={onReviewHealth} />
      ) : null}
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-0'>
          <h2 className='text-lg font-semibold'>
            {t('analytics.canvasTitle')}
          </h2>
          <p className='mt-1 text-sm wrap-anywhere text-muted-foreground'>
            {summary}
          </p>
        </div>
      </div>
      <div
        className={cn(
          'min-w-0 py-3',
          !isReviewingHealth &&
            'sticky top-0 z-10 bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80',
        )}
        data-testid='analytics-sticky-chart-panel'
      >
        <Card className='min-w-0 rounded-xl border-border bg-background p-3 shadow-none sm:p-4'>
          <ChartRenderer
            charts={
              isUsingAiCharts && aiChartSpecs.length > 0
                ? aiChartSpecs
                : generatedChartSpecs.charts
            }
            isFramed={false}
            onChartPointClick={handleChartPointClick}
          />
        </Card>
      </div>
      <AnalyticsDrilldownPanel
        deletingUrl={deletingUrl}
        drilldownSelection={drilldownSelection}
        isDeleteActionDisabled={isDeleteActionDisabled}
        language={language}
        onDeleteAllClick={handleDeleteAllClick}
        onDeleteClick={handleDeleteClick}
        onOpenAllClick={handleOpenAllClick}
      />
    </>
  )
  return (
    <ScrollArea
      className={cn(
        'min-h-0 min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain',
        FIT_SCROLL_CONTENT_CLASS,
      )}
      data-testid='analytics-canvas-pane'
    >
      {/* 右下に固定した AI チャットのボタンが、最後の行の操作を覆わない余白。 */}
      <div className='min-w-0 pb-16'>{content}</div>
    </ScrollArea>
  )
}

const useAnalyticsRouteOptions = (t: (key: string) => string) => {
  const chartMessages = useMemo<AnalyticsChartMessages>(
    () => ({
      chartDailySavedTrend: t('analytics.chart.dailySavedTrend'),
      chartDescriptionAggregated: t('analytics.chart.descriptionAggregated'),
      chartDescriptionCompareCustomOnly: t(
        'analytics.chart.descriptionCompareCustomOnly',
      ),
      chartDescriptionCompareDomainOnly: t(
        'analytics.chart.descriptionCompareDomainOnly',
      ),
      chartDescriptionCompareMode: t('analytics.chart.descriptionCompareMode'),
      chartMonthlySavedTrend: t('analytics.chart.monthlySavedTrend'),
      chartSavedCountByCollection: t('analytics.chart.savedCountByCollection'),
      chartSavedCountByCollectionCategory: t(
        'analytics.chart.savedCountByCollectionCategory',
      ),
      chartSavedCountByDomain: t('analytics.chart.savedCountByDomain'),
      chartSavedCountByParentCategory: t(
        'analytics.chart.savedCountByParentCategory',
      ),
      chartSavedCountByProject: t('analytics.chart.savedCountByProject'),
      chartSavedCountByProjectCategory: t(
        'analytics.chart.savedCountByProjectCategory',
      ),
      chartSavedCountBySubCategory: t(
        'analytics.chart.savedCountBySubCategory',
      ),
      chartSeriesCustomMode: t('analytics.chart.seriesCustomMode'),
      chartSeriesDomainMode: t('analytics.chart.seriesDomainMode'),
      chartSeriesSavedCount: t('analytics.chart.seriesSavedCount'),
      chartSeriesShare: t('analytics.chart.seriesShare'),
      chartSummary: t('analytics.summary'),
      chartWeeklySavedTrend: t('analytics.chart.weeklySavedTrend'),
      uncategorizedLabel: t('analytics.uncategorized'),
    }),
    [t],
  )
  const analyticsGroupByOptions = [
    { label: t('analytics.groupBy.domain'), value: 'domain' },
    { label: t('analytics.groupBy.timeRecent'), value: 'timeRecent' },
    { label: t('analytics.groupBy.timeTop'), value: 'timeTop' },
    { label: t('analytics.groupBy.collectionGroup'), value: 'collectionGroup' },
    { label: t('analytics.groupBy.collection'), value: 'collection' },
    {
      label: t('analytics.groupBy.collectionCategory'),
      value: 'collectionCategory',
    },
  ] as const satisfies readonly {
    label: string
    value: AnalyticsQuery['groupBy']
  }[]
  const analyticsChartTypeOptions = [
    { label: t('analytics.chartType.bar'), value: 'bar' },
    { label: t('analytics.chartType.line'), value: 'line' },
    { label: t('analytics.chartType.area'), value: 'area' },
    { label: t('analytics.chartType.pie'), value: 'pie' },
    { label: t('analytics.chartType.radar'), value: 'radar' },
  ] as const satisfies readonly {
    label: string
    value: AnalyticsQuery['chartType']
  }[]
  return { analyticsChartTypeOptions, analyticsGroupByOptions, chartMessages }
}

const useAnalyticsGhostPreview = ({
  chartMessages,
  isUsingAiCharts,
  loadedAt,
  query,
  recordCount,
}: {
  chartMessages: AnalyticsChartMessages
  isUsingAiCharts: boolean
  loadedAt: number | null
  query: AnalyticsQuery
  recordCount: number
}): AnalyticsGhostPreviewData | null =>
  useMemo<AnalyticsGhostPreviewData | null>(() => {
    if (
      isUsingAiCharts ||
      loadedAt === null ||
      !shouldShowAnalyticsGhostPreview(recordCount, true)
    ) {
      return null
    }
    const sampleRecords = createAnalyticsSampleRecords(loadedAt)
    return {
      chartSpecs: generateAnalyticsResult(sampleRecords, query, {
        ...(chartMessages !== undefined ? { messages: chartMessages } : {}),
        now: loadedAt,
      }).chartSpecs,
      health: calculateAnalyticsHealth(sampleRecords, loadedAt),
    }
  }, [chartMessages, isUsingAiCharts, loadedAt, query, recordCount])

const useAnalyticsRouteData = ({
  loadAnalyticsRecords,
  loadSavedAnalyticsViews,
  subscribeViews,
}: AnalyticsRouteProps) => {
  const { t } = useI18n()
  const loadError = t('analytics.loadError')
  const generation = useRef(0)
  const [analyticsData, setAnalyticsData] = useState<{
    loadedAt: number | null
    records: typeof awaitableEmptyRecords
    savedViews: SavedAnalyticsView[]
  }>(() => ({
    loadedAt: null,
    records: awaitableEmptyRecords,
    savedViews: [],
  }))
  const setRecords = useCallback((records: typeof awaitableEmptyRecords) => {
    setAnalyticsData((current) => ({
      ...current,
      records,
      loadedAt: Date.now(),
    }))
  }, [])
  const refreshViews = useCallback(async () => {
    const request = ++generation.current
    try {
      const savedViews = await loadSavedAnalyticsViews()
      if (request === generation.current) {
        setAnalyticsData((current) => ({ ...current, savedViews }))
      }
    } catch {
      if (request === generation.current) {
        toast.error(loadError)
      }
    }
  }, [loadError, loadSavedAnalyticsViews])
  useEffect(() => {
    let cancelled = false
    void loadAnalyticsRecords()
      .then((records) => {
        if (!cancelled) {
          setRecords(records)
        }
      })
      .catch(() => {
        if (!cancelled) {
          toast.error(loadError)
        }
      })
    return () => {
      cancelled = true
    }
  }, [loadAnalyticsRecords, loadError, setRecords])
  useEffect(() => {
    const reload = () => {
      void refreshViews()
    }
    const unsubscribe = subscribeViews(reload)
    reload()
    return () => {
      generation.current += 1
      unsubscribe()
    }
  }, [refreshViews, subscribeViews])
  return { ...analyticsData, setRecords, refreshViews }
}

const useViewChanges = (
  {
    createSavedAnalyticsView,
    saveView,
    deleteSavedAnalyticsView,
  }: AnalyticsRouteProps,
  savedViews: SavedAnalyticsView[],
  query: AnalyticsQuery,
  refreshViews: () => Promise<void>,
) => {
  const { t } = useI18n()
  const changingView = useRef(false)
  const [viewName, setViewName] = useState('')
  const [viewNameError, setViewNameError] =
    useState<ViewNameValidationError | null>(null)
  const commit = useCallback(
    async (change: () => Promise<void>) => {
      if (changingView.current) {
        return
      }
      changingView.current = true
      try {
        await change()
      } catch {
        toast.error(t('analytics.updateViewsError'))
      } finally {
        await refreshViews()
        changingView.current = false
      }
    },
    [refreshViews, t],
  )

  const handleSaveView = useCallback(() => {
    const error = getViewNameValidationError({ savedViews, viewName })
    setViewNameError(error)
    if (error) {
      return
    }
    void commit(async () => {
      await saveView(createSavedAnalyticsView({ name: viewName.trim(), query }))
      setViewName((current) => (current === viewName ? '' : current))
    })
  }, [commit, createSavedAnalyticsView, query, savedViews, saveView, viewName])

  const handleDeleteView = useCallback(
    (id: string) => {
      void commit(async () => deleteSavedAnalyticsView(id))
    },
    [commit, deleteSavedAnalyticsView],
  )

  const handleViewNameChange = useCallback(
    (value: string) => {
      setViewName(value)
      setViewNameError((currentError) =>
        currentError
          ? getViewNameValidationError({ savedViews, viewName: value })
          : currentError,
      )
    },
    [savedViews],
  )
  return {
    viewName,
    viewNameError,
    setViewName,
    handleSaveView,
    handleDeleteView,
    handleViewNameChange,
  }
}

type RemovedOpenedRecords = NonNullable<
  Awaited<ReturnType<AnalyticsRouteProps['removeOpenedRecords']>>
>

/**
 * ドリルダウンの「すべて開く」。開き方 (#1342) と、開いた後に保存一覧から
 * 削除するか (#1279) は、保存タブと同じ設定に従う。
 */
const useOpenAllDrilldown = (
  {
    openUrls,
    removeOpenedRecords,
    requireUserSettings,
  }: Pick<
    AnalyticsRouteProps,
    'openUrls' | 'removeOpenedRecords' | 'requireUserSettings'
  >,
  drilldownSelection: AnalyticsDrilldownSelection | null,
  onRemoved: (removed: RemovedOpenedRecords) => Promise<void>,
  t: TranslateFn,
) => {
  const [isOpenAllConfirmOpen, setIsOpenAllConfirmOpen] = useState(false)
  const queueRef = useRef<Promise<void> | null>(null)
  const pendingRef = useRef<Set<string> | null>(null)

  const openAll = useCallback(
    async (targets: readonly SavedTabsInsightRecord[]) => {
      const urls = targets.map(({ url }) => url)
      // 設定を読めないときも、既定の開き方で開けるようにする。
      // 削除してよいかは確かめられないので、保存一覧には残す。
      const {
        openAllInNewWindow,
        openUrlInBackground,
        protectFavoriteFromAutoRemoval,
        removeTabAfterOpen,
      } = await requireUserSettings().catch(() => ({
        openAllInNewWindow: false,
        openUrlInBackground: true,
        protectFavoriteFromAutoRemoval: true,
        removeTabAfterOpen: false,
      }))
      const controller = new AbortController()
      // 確認が要る件数では、開き終わるまで途中で止める操作を出す。
      const runningToastId = shouldConfirmBulkOpen(urls.length)
        ? toast.loading(
            t('analytics.openingAll', undefined, {
              count: String(urls.length),
            }),
            {
              cancel: {
                label: t('common.cancel'),
                onClick: () => {
                  controller.abort()
                },
              },
            },
          )
        : undefined
      const { hasFailure, openedUrls } = await openUrls(urls, {
        openInBackground: openUrlInBackground,
        openInNewWindow: openAllInNewWindow,
        signal: controller.signal,
      }).finally(() => {
        if (runningToastId !== undefined) {
          toast.dismiss(runningToastId)
        }
      })
      if (removeTabAfterOpen && openedUrls.length > 0) {
        const opened = new Set(openedUrls)
        try {
          const removed = await removeOpenedRecords(
            targets.filter(({ url }) => opened.has(url)).map(({ id }) => id),
            { protectFavorite: protectFavoriteFromAutoRemoval },
          )
          if (removed) {
            await onRemoved(removed)
          }
        } catch {
          // URL は開けているので、開けなかった場合とは区別して伝える。
          toast.error(t('savedTabs.tab.openUpdateError'))
          return
        }
      }
      if (hasFailure) {
        toast.error(t('savedTabs.tab.openAllError'))
      }
    },
    [onRemoved, openUrls, removeOpenedRecords, requireUserSettings, t],
  )

  const handleOpenAllDrilldownRecords = useCallback(() => {
    const targets = getDrilldownMatchingRecords(drilldownSelection)
    // 保存タブと同じく、同じ操作の連打は重ねず、別の操作は順番に開く。
    const key = JSON.stringify(targets.map(({ url }) => url))
    pendingRef.current ??= new Set<string>()
    const pending = pendingRef.current
    if (pending.has(key)) {
      return
    }
    pending.add(key)
    queueRef.current = (queueRef.current ?? Promise.resolve())
      .then(async () => openAll(targets))
      .catch(() => {
        toast.error(t('savedTabs.tab.openAllError'))
      })
      .finally(() => {
        pending.delete(key)
      })
  }, [drilldownSelection, openAll, t])

  const handleOpenAllClick = useCallback(() => {
    const action = getOpenAllAction(
      getDrilldownMatchingRecords(drilldownSelection).length,
    )
    const actions: Record<OpenAllAction, () => void> = {
      confirm: () => {
        setIsOpenAllConfirmOpen(true)
      },
      open: handleOpenAllDrilldownRecords,
      skip: noop,
    }
    actions[action]()
  }, [drilldownSelection, handleOpenAllDrilldownRecords])

  return {
    isOpenAllConfirmOpen,
    setIsOpenAllConfirmOpen,
    handleOpenAllDrilldownRecords,
    handleOpenAllClick,
  }
}

const useAnalyticsRouteView = (props: AnalyticsRouteProps) => {
  const {
    ChartRenderer,
    ChatWidget,
    loadAnalyticsRecords,
    requireUserSettings,
    prepareDeleteUndo,
    removeUrlFromStorage,
    removeUrlRecordsFromStorage,
  } = props
  const { language, t } = useI18n()
  const { records, savedViews, loadedAt, setRecords, refreshViews } =
    useAnalyticsRouteData(props)
  const [query, setQuery] = useState<AnalyticsQuery>(() =>
    normalizeAnalyticsRouteQuery(defaultAnalyticsQuery),
  )
  const {
    viewName,
    viewNameError,
    setViewName,
    handleSaveView,
    handleDeleteView,
    handleViewNameChange,
  } = useViewChanges(props, savedViews, query, refreshViews)
  const [aiChartSpecs, setAiChartSpecs] = useState<AnalyticsChart[]>([])
  const [chartDrilldownSelection, setChartDrilldownSelection] =
    useState<AnalyticsDrilldownSelection | null>(null)
  const {
    health,
    drilldownSelection,
    handleReviewHealth,
    clearHealthReview,
    isReviewingHealth,
  } = useAnalyticsHealth(records, loadedAt, chartDrilldownSelection)
  const [deleteTarget, setDeleteTarget] =
    useState<SavedTabsInsightRecord | null>(null)
  const [deletingUrl, setDeletingUrl] = useState<string | null>(null)
  const [isBulkDeleteConfirmOpen, setIsBulkDeleteConfirmOpen] = useState(false)
  const [isBulkDeleting, setIsBulkDeleting] = useState(false)
  const deleteActionPendingRef = useRef(false)
  const [isUsingAiCharts, setIsUsingAiCharts] = useState(false)
  const { analyticsChartTypeOptions, analyticsGroupByOptions, chartMessages } =
    useAnalyticsRouteOptions(t)

  const generatedAnalyticsResult = useMemo(
    () =>
      generateAnalyticsResult(
        records,
        query,
        chartMessages !== undefined ? { messages: chartMessages } : {},
      ),
    [chartMessages, query, records],
  )
  const generatedChartSpecs = generatedAnalyticsResult.chartSpecs
  const canvasChartSpecs = useMemo(
    () => ({
      charts: generatedChartSpecs,
      summary: generatedAnalyticsResult.summary,
    }),
    [generatedChartSpecs, generatedAnalyticsResult.summary],
  )
  const summary = isUsingAiCharts
    ? t('analytics.aiSummary')
    : generatedAnalyticsResult.summary

  const ghostPreview = useAnalyticsGhostPreview({
    chartMessages,
    isUsingAiCharts,
    loadedAt,
    query,
    recordCount: records.length,
  })

  const filteredRecords = useMemo(
    () =>
      filterAnalyticsRecords(
        records,
        query,
        chartMessages !== undefined ? { messages: chartMessages } : {},
      ),
    [chartMessages, query, records],
  )

  const applyQuery = useCallback(
    (nextQuery: AnalyticsQuery, nextViewName?: string) => {
      setIsUsingAiCharts(false)
      setAiChartSpecs([])
      setChartDrilldownSelection(null)
      clearHealthReview()
      setQuery(normalizeAnalyticsRouteQuery(nextQuery))
      if (nextViewName) {
        setViewName(nextViewName)
      }
    },
    [clearHealthReview, setViewName],
  )

  const handleMessagesChange = useCallback(
    (messages: AnalyticsChatMessage[]) => {
      const latestAssistantCharts = getLatestAssistantCharts(messages)
      if (!latestAssistantCharts) {
        return
      }

      if (latestAssistantCharts.query) {
        setQuery(normalizeAnalyticsRouteQuery(latestAssistantCharts.query))
      }
      setIsUsingAiCharts(true)
      setAiChartSpecs(latestAssistantCharts.charts)
      setChartDrilldownSelection(null)
      clearHealthReview()
    },
    [clearHealthReview],
  )

  const handleChartPointClick = useCallback(
    ({ label, seriesKey, spec }: AnalyticsChartSelection) => {
      clearHealthReview()
      const matchingRecords = selectDrilldownRecords({
        chartMessages,
        label,
        query,
        records: filteredRecords,
        ...(seriesKey !== undefined ? { seriesKey } : {}),
        uncategorizedLabel: t('analytics.uncategorized'),
      })

      setChartDrilldownSelection({
        label,
        matchingRecords,
        ...(seriesKey !== undefined ? { seriesKey } : {}),
        specTitle: spec.title,
      })
    },
    [filteredRecords, chartMessages, query, t, clearHealthReview],
  )

  const refreshRecords = useCallback(async () => {
    const nextRecords = await loadAnalyticsRecords()
    setRecords(nextRecords)
    return nextRecords
  }, [setRecords, loadAnalyticsRecords])

  const rebuildDrilldownSelection = useCallback(
    (nextRecords: SavedTabsInsightRecord[]) => {
      setChartDrilldownSelection((currentSelection) =>
        rebuildAnalyticsDrilldownSelection({
          chartMessages,
          currentSelection,
          nextRecords,
          query,
          uncategorizedLabel: t('analytics.uncategorized'),
        }),
      )
    },
    [chartMessages, query, t],
  )
  // 開き終わるまでや元に戻すまでに、分析条件や選んだ項目が変わることがある。
  // 一覧は、その時点の条件で作り直す。
  const rebuildDrilldownSelectionRef = useRef(rebuildDrilldownSelection)
  useEffect(() => {
    rebuildDrilldownSelectionRef.current = rebuildDrilldownSelection
  }, [rebuildDrilldownSelection])

  const showDeleteUndoToast = useCallback(
    ({
      count,
      messageKey = 'savedTabs.undo.deletedTabs',
      undo,
    }: {
      count: number
      messageKey?: string
      undo: () => Promise<void>
    }) => {
      toast.info(
        t(messageKey, undefined, {
          count: String(count),
        }),
        {
          description: t('savedTabs.undo.availabilityNote'),
          duration: UNDO_TOAST_DURATION_MS,
          action: {
            label: t('common.undo'),
            // eslint-disable-next-line typescript/no-misused-promises
            onClick: async () => {
              try {
                await undo()
                rebuildDrilldownSelectionRef.current(await refreshRecords())
                toast.success(t('savedTabs.undo.restored'))
              } catch (error) {
                console.error(
                  'Failed to restore analytics drilldown urls:',
                  error,
                )
                toast.error(t('savedTabs.undo.restoreError'))
              }
            },
          },
        },
      )
    },
    [t, refreshRecords],
  )

  const handleOpenedRecordsRemoved = useCallback(
    async ({ count, undo }: RemovedOpenedRecords) => {
      rebuildDrilldownSelectionRef.current(await refreshRecords())
      showDeleteUndoToast({
        count,
        messageKey:
          count === 1
            ? 'savedTabs.undo.removedAfterOpenTab'
            : 'savedTabs.undo.removedAfterOpen',
        undo,
      })
    },
    [refreshRecords, showDeleteUndoToast],
  )
  const {
    isOpenAllConfirmOpen,
    setIsOpenAllConfirmOpen,
    handleOpenAllDrilldownRecords,
    handleOpenAllClick,
  } = useOpenAllDrilldown(
    props,
    drilldownSelection,
    handleOpenedRecordsRemoved,
    t,
  )

  const performDelete = useCallback(
    async (record: SavedTabsInsightRecord) => {
      await runSingleDeleteWhenAllowed({
        deletingUrl,
        isBulkDeleting,
        onRun: async () => {
          try {
            setDeletingUrl(record.url)
            await requireUserSettings()
            const undo = await prepareDeleteUndo([record.url])
            const nextRecords = await removeUrlFromStorage(record.url).then(
              async () => refreshRecords(),
            )
            rebuildDrilldownSelection(nextRecords)
            showDeleteUndoToast({
              count: 1,
              undo,
            })
          } catch (error) {
            console.error('Failed to delete analytics drilldown url:', error)
            toast.error(t('savedTabs.tab.deleteError'))
          } finally {
            setDeletingUrl(null)
            setDeleteTarget(null)
          }
        },
      })
    },
    [
      deletingUrl,
      isBulkDeleting,
      refreshRecords,
      rebuildDrilldownSelection,
      showDeleteUndoToast,
      requireUserSettings,
      prepareDeleteUndo,
      removeUrlFromStorage,
      t,
    ],
  )

  const handleDeleteClick = useCallback(
    (record: SavedTabsInsightRecord) => {
      if (deleteActionPendingRef.current) {
        return
      }
      deleteActionPendingRef.current = true
      void requireUserSettings()
        .then(async (verifiedSettings) => {
          const action = getDeleteClickAction({
            confirmDeleteEach: verifiedSettings.confirmDeleteEach,
            deletingUrl,
            isBulkDeleting,
          })
          const actions: Record<DeleteClickAction, () => void | Promise<void>> =
            {
              confirm: () => {
                setDeleteTarget(record)
              },
              delete: async () => performDelete(record),
              skip: noop,
            }
          await actions[action]()
        })
        .catch(() => {
          toast.error(t('savedTabs.tab.deleteError'))
        })
        .finally(() => {
          deleteActionPendingRef.current = false
        })
    },
    [deletingUrl, isBulkDeleting, performDelete, requireUserSettings, t],
  )

  const performBulkDelete = useCallback(async () => {
    const matchingRecords = getDrilldownMatchingRecords(drilldownSelection)
    await runBulkDeleteWhenAllowed({
      deletingUrl,
      isBulkDeleting,
      matchingRecordCount: matchingRecords.length,
      onRun: async () => {
        try {
          setIsBulkDeleting(true)
          await requireUserSettings()
          const undo = await prepareDeleteUndo(
            matchingRecords.map((record) => record.url),
          )
          const nextRecords = await removeUrlRecordsFromStorage(
            matchingRecords.map((record) => record.id),
          ).then(async () => refreshRecords())
          rebuildDrilldownSelection(nextRecords)
          showDeleteUndoToast({
            count: matchingRecords.length,
            undo,
          })
        } catch (error) {
          console.error(
            'Failed to bulk delete analytics drilldown urls:',
            error,
          )
          toast.error(t('analytics.deleteTabsError'))
        } finally {
          setIsBulkDeleting(false)
          setIsBulkDeleteConfirmOpen(false)
        }
      },
    })
  }, [
    drilldownSelection,
    deletingUrl,
    isBulkDeleting,
    refreshRecords,
    rebuildDrilldownSelection,
    showDeleteUndoToast,
    requireUserSettings,
    prepareDeleteUndo,
    removeUrlRecordsFromStorage,
    t,
  ])

  const handleDeleteAllClick = useCallback(() => {
    if (deleteActionPendingRef.current) {
      return
    }
    deleteActionPendingRef.current = true
    void requireUserSettings()
      .then(async (verifiedSettings) => {
        const action = getDeleteAllAction({
          confirmDeleteAll: verifiedSettings.confirmDeleteAll,
          deletingUrl,
          isBulkDeleting,
          matchingRecordCount:
            getDrilldownMatchingRecords(drilldownSelection).length,
        })
        const actions: Record<DeleteAllAction, () => void | Promise<void>> = {
          confirm: () => {
            setIsBulkDeleteConfirmOpen(true)
          },
          delete: async () => performBulkDelete(),
          skip: noop,
        }
        await actions[action]()
      })
      .catch(() => {
        toast.error(t('analytics.deleteTabsError'))
      })
      .finally(() => {
        deleteActionPendingRef.current = false
      })
  }, [
    deletingUrl,
    isBulkDeleting,
    drilldownSelection,
    performBulkDelete,
    requireUserSettings,
    t,
  ])

  const isDeleteActionDisabled = deletingUrl !== null || isBulkDeleting

  const handleResetQuery = useCallback(() => {
    applyQuery(defaultAnalyticsQuery)
  }, [applyQuery])

  const handleBulkDeleteConfirmOpenChange = useCallback(
    (isOpen: boolean) => {
      setIsBulkDeleteConfirmOpen((currentOpen) =>
        getNextBulkDeleteDialogOpen({
          currentOpen,
          isBulkDeleting,
          isOpen,
        }),
      )
    },
    [isBulkDeleting],
  )

  const handleDeleteTargetChange = useCallback(
    (isOpen: boolean) => {
      setDeleteTarget((currentTarget) =>
        getNextDeleteTargetAfterDialogOpenChange({
          currentTarget,
          deletingUrl,
          isOpen,
        }),
      )
    },
    [deletingUrl],
  )

  const handleRunConfirmedDelete = useCallback(() => {
    runConfirmedDelete(deleteTarget, performDelete)
  }, [deleteTarget, performDelete])

  return (
    <div
      className='flex h-screen min-h-0 min-w-0 items-stretch overflow-hidden bg-background'
      data-testid='analytics-page-layout'
    >
      <main className='min-h-0 min-w-0 flex-1 overflow-y-auto bg-muted/10 lg:overflow-hidden'>
        <div className='mx-auto flex min-h-0 max-w-7xl min-w-0 flex-col gap-4 p-3 sm:p-4 lg:h-full'>
          <section
            className='grid min-w-0 flex-1 gap-4 lg:min-h-0 lg:grid-cols-[240px_minmax(0,1fr)]'
            data-testid='analytics-layout-grid'
          >
            <AnalyticsSidebar
              analyticsChartTypeOptions={analyticsChartTypeOptions}
              analyticsGroupByOptions={analyticsGroupByOptions}
              onApplyQuery={applyQuery}
              onDeleteView={handleDeleteView}
              onResetQuery={handleResetQuery}
              onSaveView={handleSaveView}
              onViewNameChange={handleViewNameChange}
              query={query}
              savedViews={savedViews}
              viewName={viewName}
              viewNameError={viewNameError}
            />

            <CanvasPane
              ChartRenderer={ChartRenderer}
              ghostPreview={ghostPreview}
              health={health}
              isReviewingHealth={isReviewingHealth}
              onReviewHealth={handleReviewHealth}
              aiChartSpecs={aiChartSpecs}
              deletingUrl={deletingUrl}
              drilldownSelection={drilldownSelection}
              generatedChartSpecs={canvasChartSpecs}
              handleChartPointClick={handleChartPointClick}
              handleDeleteAllClick={handleDeleteAllClick}
              handleDeleteClick={handleDeleteClick}
              handleOpenAllClick={handleOpenAllClick}
              isDeleteActionDisabled={isDeleteActionDisabled}
              isUsingAiCharts={isUsingAiCharts}
              language={language}
              summary={summary}
              t={t}
            />
          </section>
        </div>
      </main>

      <ChatWidget
        historyVariant='dropdown'
        onMessagesChange={handleMessagesChange}
      />

      <AnalyticsDialogs
        deleteTarget={deleteTarget}
        drilldownSelection={drilldownSelection}
        isBulkDeleteConfirmOpen={isBulkDeleteConfirmOpen}
        isOpenAllConfirmOpen={isOpenAllConfirmOpen}
        onBulkDeleteConfirmOpenChange={handleBulkDeleteConfirmOpenChange}
        onDeleteTargetChange={handleDeleteTargetChange}
        onOpenAllConfirmOpenChange={setIsOpenAllConfirmOpen}
        onOpenAllDrilldownRecords={handleOpenAllDrilldownRecords}
        // eslint-disable-next-line typescript/no-misused-promises
        onPerformBulkDelete={performBulkDelete}
        onRunConfirmedDelete={handleRunConfirmedDelete}
      />
    </div>
  )
}

const AnalyticsRoute = (props: AnalyticsRouteProps) =>
  useAnalyticsRouteView(props)

export { AnalyticsRoute }
