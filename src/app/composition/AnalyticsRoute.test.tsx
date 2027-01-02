// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
// eslint-disable-next-line eslint/no-unused-vars
import { dirname, resolve } from 'node:path'
// eslint-disable-next-line eslint/no-unused-vars
import { fileURLToPath } from 'node:url'

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Children, isValidElement } from 'react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest'

import { UNDO_TOAST_DURATION_MS } from '@/components/ui/undo-toast'
import {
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
  rebuildAnalyticsDrilldownSelection,
  runBulkDeleteWhenAllowed,
  runConfirmedDelete,
  runSingleDeleteWhenAllowed,
  shouldConfirmBulkOpen,
  shouldIgnoreBulkDeleteDialogClose,
  shouldIgnoreSingleDeleteDialogClose,
  shouldSkipBulkDelete,
  shouldSkipOpenAll,
  shouldSkipSingleDelete,
} from '@/contexts/analytics/presentation/routes/analyticsRoute.helpers'
import type { AnalyticsQuery } from '@/contexts/analytics/public-api'
import { getDefaultAnalyticsQuery } from '@/contexts/analytics/public-api'
import type { SavedTabsAnalyticsRecord } from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsDataPlanePort'
import type { AiChartSpec, AiSavedUrlRecord } from '@/features/ai-chat/types'
import type { SavedAnalyticsView } from '@/lib/storage/analytics'
import { defaultSettings } from '@/lib/storage/settings'

import {
  prepareDeleteUndo,
  removeUrlFromStorage,
  removeUrlRecordsFromStorage,
} from './analyticsDrilldown'
import { AnalyticsRoute } from './AnalyticsRoute'

type OpeningResult = { hasFailure: boolean; openedUrls: readonly string[] }

const analyticsRouteMocks = vi.hoisted(() => ({
  deleteViewMock: vi.fn(),
  language: 'en' as 'en' | 'ja',
  loadRecordsMock: vi.fn<() => Promise<AiSavedUrlRecord[]>>(),
  loadSettingsMock: vi.fn(),
  requireSettingsMock: vi.fn(),
  openUrlsMock: vi.fn<
    (
      urls: readonly string[],
      options: {
        openInBackground: boolean
        openInNewWindow: boolean
        signal: AbortSignal
      },
    ) => Promise<OpeningResult>
  >(),
  loadViewsMock: vi.fn<() => Promise<SavedAnalyticsView[]>>(),
  readUndoSnapshotMock: vi.fn(),
  restoreDeletedUrlsMock: vi.fn(),
  saveViewsMock: vi.fn(),
  sendMessageMock: vi.fn(),
  storageGetMock: vi.fn(),
  storageSetMock: vi.fn(),
  updateMessagesMock: vi.fn(),
}))

vi.mock('@/app/composition/backgroundSavedTabsDataPlane', () => ({
  getBackgroundSavedTabsDataPlane: () => ({
    readUndoSnapshot: analyticsRouteMocks.readUndoSnapshotMock,
    restoreDeletedUrls: analyticsRouteMocks.restoreDeletedUrlsMock,
  }),
}))

vi.mock('sonner', () => ({
  toast: {
    dismiss: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(() => 'running-toast'),
    success: vi.fn(),
  },
}))

vi.mock('@/features/i18n/context/I18nProvider', async () => {
  const { getMessage } = await vi.importActual<
    // eslint-disable-next-line typescript/consistent-type-imports
    typeof import('@/features/i18n/lib/language')
  >('@/features/i18n/lib/language')

  return {
    useI18n: () => ({
      language: analyticsRouteMocks.language,
      t: (key: string, fallback?: string, values?: Record<string, string>) =>
        getMessage(analyticsRouteMocks.language, key, fallback, values),
    }),
  }
})

vi.mock('@/app/composition/openAnalyticsUrls', () => ({
  openAnalyticsUrls: analyticsRouteMocks.openUrlsMock,
}))

vi.mock('@/app/composition/loadAnalyticsRecords', () => ({
  loadAnalyticsRecords: analyticsRouteMocks.loadRecordsMock,
}))

vi.mock('@/lib/storage/settings', async () => {
  // eslint-disable-next-line typescript/consistent-type-imports
  const actual = await vi.importActual<typeof import('@/lib/storage/settings')>(
    '@/lib/storage/settings',
  )

  return {
    ...actual,
    getUserSettings: analyticsRouteMocks.loadSettingsMock,
    requireUserSettings: analyticsRouteMocks.requireSettingsMock,
  }
})

vi.mock('@/components/ui/select', () => {
  const SelectTrigger = ({ children }: { children?: ReactNode }) => (
    <>{children}</>
  )
  const SelectValue = ({
    children,
    placeholder,
  }: {
    children?: ReactNode
    placeholder?: string
  }) => <>{children ?? placeholder}</>
  const SelectContent = ({ children }: { children?: ReactNode }) => (
    <>{children}</>
  )

  const SelectItem = ({ children }: { children?: ReactNode }) => <>{children}</>

  const Select = ({
    children,
    onValueChange,
    value,
  }: {
    children?: ReactNode
    onValueChange?: (value: string) => void
    value?: string
  }) => {
    const [triggerNode, contentNode] =
      Children.toArray(children).filter(isValidElement)
    const triggerProps = isValidElement(triggerNode)
      ? (triggerNode.props as Record<string, unknown>)
      : {}
    const extractChildren = (
      props: { children?: ReactNode } | undefined,
    ): ReactNode | undefined => {
      if (!props) {
        return undefined
      }
      const { children } = props
      return children
    }
    const contentChildren = isValidElement<{ children?: ReactNode }>(
      contentNode,
    )
      ? extractChildren(contentNode.props as { children?: ReactNode })
      : undefined
    const items = contentChildren
      ? Children.toArray(contentChildren).reduce<
          // eslint-disable-next-line typescript/array-type
          Array<{ children?: ReactNode; value: string }>
        >((values, item) => {
          if (!isValidElement(item)) {
            return values
          }
          const { children, value } = item.props as {
            children?: ReactNode
            value: string
          }

          values.push({ children, value })
          return values
        }, [])
      : []

    return (
      <select
        aria-label={triggerProps['aria-label'] as string | undefined}
        className={triggerProps.className as string | undefined}
        id={triggerProps.id as string | undefined}
        onChange={(event) => onValueChange?.(event.target.value)}
        value={value}
      >
        {items.map(({ children, value }) => (
          <option key={value} value={value}>
            {children}
          </option>
        ))}
      </select>
    )
  }

  return {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
  }
})

vi.mock('@/features/ai-chat/components/AiChartRenderer', () => ({
  AiChartRenderer: ({
    charts,
    onChartPointClick,
  }: {
    // eslint-disable-next-line typescript/array-type
    charts: Array<{ data?: Record<string, unknown>[]; title: string }>
    onChartPointClick?: (point: {
      label: string
      seriesKey?: string
      spec: { title: string }
      value?: number
    }) => void
  }) => (
    <div>
      {charts.map((chart) => (
        <div key={chart.title}>
          <div>{chart.title}</div>
          <div>{JSON.stringify(chart.data ?? [])}</div>
        </div>
      ))}
      <button
        onClick={() => {
          onChartPointClick?.({
            label: 'docs.example.com',
            seriesKey: 'count',
            spec: charts[0] ?? { title: '' },
            value: 1,
          })
        }}
        type='button'
      >
        emit-chart-click
      </button>
      <button
        onClick={() => {
          onChartPointClick?.({
            label: 'other.example.com',
            seriesKey: 'count',
            spec: charts[0] ?? { title: '' },
            value: 1,
          })
        }}
        type='button'
      >
        emit-other-click
      </button>
      <button
        onClick={() => {
          onChartPointClick?.({
            label: '',
            seriesKey: 'count',
            spec: charts[0] ?? { title: '' },
            value: 0,
          })
        }}
        type='button'
      >
        emit-empty-chart-click
      </button>
      <button
        onClick={() => {
          onChartPointClick?.({
            label: 'Uncategorized',
            seriesKey: 'count',
            spec: charts[0] ?? { title: '' },
            value: 1,
          })
        }}
        type='button'
      >
        emit-uncategorized-click
      </button>
      <button
        onClick={() => {
          onChartPointClick?.({
            label: 'Inbox',
            seriesKey: 'count',
            spec: charts[0] ?? { title: '' },
            value: 1,
          })
        }}
        type='button'
      >
        emit-inbox-click
      </button>
      <button
        onClick={() => {
          onChartPointClick?.({
            label: 'Catchup',
            seriesKey: 'count',
            spec: charts[0] ?? { title: '' },
            value: 1,
          })
        }}
        type='button'
      >
        emit-catchup-click
      </button>
      <button
        onClick={() => {
          onChartPointClick?.({
            label: '2026-03-13',
            seriesKey: 'count',
            spec: charts[0] ?? { title: '' },
            value: 1,
          })
        }}
        type='button'
      >
        emit-time-click
      </button>
      <button
        onClick={() => {
          onChartPointClick?.({
            label: 'news.example.net',
            seriesKey: 'domain',
            spec: charts[0] ?? { title: '' },
            value: 1,
          })
        }}
        type='button'
      >
        emit-domain-series-news-click
      </button>
      <button
        onClick={() => {
          onChartPointClick?.({
            label: 'news.example.net',
            seriesKey: 'custom',
            spec: charts[0] ?? { title: '' },
            value: 1,
          })
        }}
        type='button'
      >
        emit-custom-series-news-click
      </button>
      <button
        onClick={() => {
          onChartPointClick?.({
            label: 'news.example.net',
            seriesKey: 'other',
            spec: charts[0] ?? { title: '' },
            value: 1,
          })
        }}
        type='button'
      >
        emit-other-series-news-click
      </button>
    </div>
  ),
}))

function emitAnalyticsMessages(
  onMessagesChange: ((messages: unknown[]) => void) | undefined,
  messages: unknown[],
) {
  analyticsRouteMocks.updateMessagesMock(messages)
  onMessagesChange?.(messages)
}

function createChartReply(id: string, title: string, chartType: string) {
  return {
    charts: [
      {
        data: [{ count: 1, label: title }],
        series: [
          { colorToken: 'chart-1', dataKey: 'count', label: 'Saved count' },
        ],
        title,
        type: chartType,
        xKey: 'label',
      },
    ],
    content: title,
    id,
    role: 'assistant',
    toolTraces: [
      {
        input: {},
        output: {
          query: { ...getDefaultAnalyticsQuery(), chartType },
        },
        state: 'output-available',
        title: 'Saved analytics',
        toolCallId: `${id}-tool`,
        toolName: 'generateSavedTabsAnalytics',
        type: 'dynamic-tool',
      },
    ],
  }
}

/** 会話は毎回全件が通知される。先頭は、グラフを含む過去の回答。 */
function createFollowUpMessages(reply: Record<string, unknown>) {
  return [
    createChartReply('assistant-earlier', 'Earlier AI chart', 'bar'),
    { content: 'follow-up question', id: 'user-follow-up', role: 'user' },
    reply,
  ]
}

const streamingReply = {
  charts: [],
  content: '',
  id: 'assistant-follow-up',
  isStreaming: true,
  role: 'assistant',
}

const textReply = {
  charts: [],
  content: 'answer without a chart',
  id: 'assistant-follow-up',
  isStreaming: false,
  role: 'assistant',
}

vi.mock('@/features/ai-chat/components/LazySavedTabsChatWidget', () => ({
  LazySavedTabsChatWidget: ({
    historyVariant,
    onMessagesChange,
    onOpenChange,
  }: {
    historyVariant?: string
    onMessagesChange?: (messages: unknown[]) => void
    onOpenChange?: (isOpen: boolean) => void
  }) => (
    <div>
      <div>{`history-variant:${historyVariant ?? 'none'}`}</div>
      <div>active-title:Analytics Chat</div>

      <button onClick={() => onOpenChange?.(true)} type='button'>
        open-sidebar
      </button>

      <button onClick={() => onOpenChange?.(false)} type='button'>
        close-sidebar
      </button>
      <button
        onClick={() =>
          emitAnalyticsMessages(onMessagesChange, [
            {
              charts: [
                {
                  data: [{ count: 2, label: 'AI Domain' }],
                  series: [
                    {
                      colorToken: 'chart-1',
                      dataKey: 'count',
                      label: 'Saved count',
                    },
                  ],
                  title: 'AI-generated chart',
                  type: 'bar',
                  xKey: 'label',
                },
              ],
              content: 'AI result',
              id: 'assistant-1',
              role: 'assistant',
              toolTraces: [
                {
                  input: {},
                  output: {
                    query: {
                      chartType: 'bar',
                      compareBy: 'none',
                      filters: {
                        excludedDomains: [],
                        excludedParentCategories: [],
                        excludedProjectCategories: [],
                        excludedProjects: [],
                        excludedSubCategories: [],
                        includedDomains: [],
                        includedParentCategories: [],
                        includedProjectCategories: [],
                        includedProjects: [],
                        includedSubCategories: [],
                      },
                      groupBy: 'domain',
                      limit: 8,
                      mode: 'both',
                      normalize: false,
                      sort: 'value-desc',
                      stacked: false,
                      timeBucket: 'day',
                      timeRange: '30d',
                    },
                  },
                  state: 'output-available',
                  title: 'Saved analytics',
                  toolCallId: 'tool-1',
                  toolName: 'generateSavedTabsAnalytics',
                  type: 'dynamic-tool',
                },
              ],
            },
          ])
        }
        type='button'
      >
        emit-ai-chart
      </button>
      <button
        onClick={() =>
          emitAnalyticsMessages(onMessagesChange, [
            {
              charts: [
                {
                  data: [{ count: 1, label: 'AI Only' }],
                  series: [
                    {
                      colorToken: 'chart-1',
                      dataKey: 'count',
                      label: 'Saved count',
                    },
                  ],
                  title: 'AI chart without query',
                  type: 'bar',
                  xKey: 'label',
                },
              ],
              content: 'AI result without query',
              id: 'assistant-2',
              role: 'assistant',
            },
          ])
        }
        type='button'
      >
        emit-chart-only
      </button>
      <button
        onClick={() => emitAnalyticsMessages(onMessagesChange, [])}
        type='button'
      >
        emit-empty-messages
      </button>
      <button
        onClick={() =>
          emitAnalyticsMessages(onMessagesChange, [
            {
              charts: [],
              content: 'user message',
              id: 'user-1',
              role: 'user',
            },
          ])
        }
        type='button'
      >
        emit-user-only
      </button>
      <button
        onClick={() =>
          emitAnalyticsMessages(onMessagesChange, [
            {
              charts: [
                {
                  data: [{ count: 1, label: 'Invalid query' }],
                  series: [
                    {
                      colorToken: 'chart-1',
                      dataKey: 'count',
                      label: 'Saved count',
                    },
                  ],
                  title: 'Invalid query chart',
                  type: 'bar',
                  xKey: 'label',
                },
              ],
              content: 'AI result with invalid query',
              id: 'assistant-invalid',
              role: 'assistant',
              toolTraces: [
                {
                  input: {},
                  output: {
                    query: {
                      groupBy: 'domain',
                    },
                  },
                  state: 'output-available',
                  title: 'Saved analytics',
                  toolCallId: 'tool-invalid',
                  toolName: 'generateSavedTabsAnalytics',
                  type: 'dynamic-tool',
                },
                {
                  input: {},
                  output: null,
                  state: 'output-available',
                  title: 'Other tool',
                  toolCallId: 'tool-other',
                  toolName: 'otherTool',
                  type: 'dynamic-tool',
                },
                {
                  input: {},
                  output: {
                    query: null,
                  },
                  state: 'output-available',
                  title: 'Saved analytics with null query',
                  toolCallId: 'tool-null-query',
                  toolName: 'generateSavedTabsAnalytics',
                  type: 'dynamic-tool',
                },
                {
                  input: {},
                  output: null,
                  state: 'output-available',
                  title: 'Saved analytics without output',
                  toolCallId: 'tool-null-output',
                  toolName: 'generateSavedTabsAnalytics',
                  type: 'dynamic-tool',
                },
              ],
            },
          ])
        }
        type='button'
      >
        emit-invalid-query-chart
      </button>
      <button
        onClick={() =>
          emitAnalyticsMessages(
            onMessagesChange,
            createFollowUpMessages(streamingReply),
          )
        }
        type='button'
      >
        emit-follow-up-sent
      </button>
      <button
        onClick={() =>
          emitAnalyticsMessages(
            onMessagesChange,
            createFollowUpMessages(textReply),
          )
        }
        type='button'
      >
        emit-follow-up-text-answer
      </button>
      <button
        onClick={() =>
          emitAnalyticsMessages(
            onMessagesChange,
            createFollowUpMessages(
              createChartReply('assistant-follow-up', 'Newer AI chart', 'line'),
            ),
          )
        }
        type='button'
      >
        emit-follow-up-chart-answer
      </button>
    </div>
  ),
}))

vi.mock('@/features/ai-chat/hooks/useSharedAiChatHistory', () => ({
  useSharedAiChatHistory: () => ({
    activeConversation: {
      id: 'conversation-1',
      messages: [],
      title: 'Analytics Chat',
    },
    createConversation: vi.fn(),
    deleteConversation: vi.fn(),
    historyItems: [],
    isLoading: false,
    selectConversation: vi.fn(),
    updateMessages: analyticsRouteMocks.updateMessagesMock,
  }),
}))

vi.mock('@/lib/storage/analytics', () => ({
  createSavedAnalyticsView: ({
    name,
    now = 100,
    query,
  }: {
    name: string
    now?: number
    query: unknown
  }) => ({
    createdAt: now,
    id: `view-${name}`,
    name,
    query,
    updatedAt: now,
  }),
  deleteSavedAnalyticsView: analyticsRouteMocks.deleteViewMock,
  loadSavedAnalyticsViews: analyticsRouteMocks.loadViewsMock,
  saveSavedAnalyticsViews: analyticsRouteMocks.saveViewsMock,
}))

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,

  TooltipContent: ({ children }: { children: ReactNode }) => <>{children}</>,

  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,

  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const records: [AiSavedUrlRecord, AiSavedUrlRecord] = [
  {
    id: '1',
    url: 'https://docs.example.com/a',
    title: 'Example Docs',
    domain: 'docs.example.com',
    savedAt: Date.UTC(2026, 2, 13),
    savedInTabGroups: ['docs.example.com'],
    savedInProjects: ['Research'],
    subCategories: ['Docs'],
    projectCategories: ['Reading'],
    parentCategories: ['Work'],
  },
  {
    id: '2',
    url: 'https://news.example.net/a',
    title: 'News Entry',
    domain: 'news.example.net',
    savedAt: Date.UTC(2026, 2, 12),
    savedInTabGroups: [],
    savedInProjects: ['Inbox'],
    subCategories: [],
    projectCategories: ['Catchup'],
    parentCategories: [],
  },
]

const bulkDeleteRecords: AiSavedUrlRecord[] = [
  records[0],
  {
    id: '3',
    url: 'https://docs.example.com/b',
    title: 'Example Docs B',
    domain: 'docs.example.com',
    savedAt: Date.UTC(2026, 2, 11),
    savedInTabGroups: ['docs.example.com'],
    savedInProjects: ['Research'],
    subCategories: ['Docs'],
    projectCategories: ['Reading'],
    parentCategories: ['Work'],
  },
  records[1],
]

/** 実際の集計の行と同じく、URL がコレクションへ追加された回数だけ並ぶ。 */
const membershipRecords: SavedTabsAnalyticsRecord[] = [
  {
    ...records[0],
    collectionType: 'domain',
    eventId: 'domain-docs:1',
    metric: 'membership-added',
    parentCategories: ['Work'],
    projectCategories: [],
    savedAt: Date.UTC(2026, 2, 12),
    savedInProjects: [],
    savedInTabGroups: ['docs.example.com'],
    subCategories: ['Docs'],
    timestampAccuracy: 'exact',
  },
  {
    ...records[0],
    collectionType: 'custom',
    eventId: 'custom-reading:1',
    metric: 'membership-added',
    parentCategories: [],
    projectCategories: ['Reading'],
    savedAt: Date.UTC(2026, 2, 13),
    savedInProjects: ['Research'],
    savedInTabGroups: [],
    subCategories: [],
    timestampAccuracy: 'exact',
  },
]

const membershipView: SavedAnalyticsView = {
  createdAt: 1,
  id: 'view-membership-added',
  name: 'Membership View',
  query: { ...getDefaultAnalyticsQuery(), metric: 'membership-added' },
  updatedAt: 1,
}

const openedAll = (urls: readonly string[] = []): OpeningResult => ({
  hasFailure: false,
  openedUrls: urls,
})

const openMembershipDrilldown = async (
  user: ReturnType<typeof userEvent.setup>,
) => {
  analyticsRouteMocks.loadViewsMock.mockResolvedValue([membershipView])
  render(<AnalyticsRoute />)
  await user.click(
    await screen.findByRole('button', { name: membershipView.name }),
  )
  await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
  return screen.findByTestId('analytics-drilldown-panel')
}

const analyticsChartMessages: Parameters<
  typeof getDrilldownLabelsForRecord
>[3] = {
  chartDailySavedTrend: 'Daily saved trend',
  chartDescriptionAggregated: '{{count}} saved records aggregated',
  chartDescriptionCompareMode: '{{count}} saved records compared by mode',
  chartMonthlySavedTrend: 'Monthly saved trend',
  chartSavedCountByCollection: 'Saved count by collection',
  chartSavedCountByCollectionCategory: 'Saved count by collection category',
  chartSavedCountByDomain: 'Saved count by domain',
  chartSavedCountByParentCategory: 'Saved count by parent category',
  chartSavedCountByProject: 'Saved count by project',
  chartSavedCountByProjectCategory: 'Saved count by project category',
  chartSavedCountBySubCategory: 'Saved count by sub category',
  chartSeriesCustomMode: 'Custom mode',
  chartSeriesDomainMode: 'Domain mode',
  chartSeriesSavedCount: 'Saved count',
  chartSeriesShare: 'Share',
  chartSummary: 'Created {{title}} from {{count}} saved records.',
  chartWeeklySavedTrend: 'Weekly saved trend',
  uncategorizedLabel: 'Uncategorized',
}

const createAnalyticsQuery = (
  overrides: Partial<AnalyticsQuery> = {},
): AnalyticsQuery => ({
  ...getDefaultAnalyticsQuery(),
  ...overrides,
  filters: {
    ...getDefaultAnalyticsQuery().filters,
    ...overrides.filters,
  },
})

const deleteTabName = 'Delete tab: Example Docs'
const deleteAllTabsName = 'Delete all tabs in this item'
const longDrilldownTitle =
  'Extremely long analytics drilldown title that should never push the action area out of view even when the canvas is narrow'
const deleteLongTabName = `Delete tab: ${longDrilldownTitle}`

const deleteButtonName = (mode: 'single' | 'bulk') =>
  mode === 'single' ? deleteTabName : deleteAllTabsName

const deleteTabUrlName = 'Delete tab: https://docs.example.com/a'

const deleteConfirmText = (mode: 'single' | 'bulk') =>
  mode === 'single' ? 'Delete this tab?' : 'Delete all tabs?'

beforeEach(() => {
  vi.useFakeTimers({
    shouldAdvanceTime: true,
  })
  vi.setSystemTime(new Date(Date.UTC(2026, 2, 14, 0, 0, 0)))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )

  analyticsRouteMocks.language = 'en'
  analyticsRouteMocks.deleteViewMock.mockReset()
  analyticsRouteMocks.loadRecordsMock.mockReset()
  analyticsRouteMocks.loadSettingsMock.mockReset()
  analyticsRouteMocks.requireSettingsMock.mockReset()
  analyticsRouteMocks.openUrlsMock.mockReset()
  analyticsRouteMocks.openUrlsMock.mockImplementation(async (urls) =>
    openedAll(urls),
  )
  analyticsRouteMocks.loadViewsMock.mockReset()
  analyticsRouteMocks.readUndoSnapshotMock.mockReset()
  analyticsRouteMocks.restoreDeletedUrlsMock.mockReset()
  analyticsRouteMocks.saveViewsMock.mockReset()
  analyticsRouteMocks.sendMessageMock.mockReset()
  analyticsRouteMocks.storageGetMock.mockReset()
  analyticsRouteMocks.storageSetMock.mockReset()
  analyticsRouteMocks.updateMessagesMock.mockReset()
  analyticsRouteMocks.loadRecordsMock.mockResolvedValue(records)
  analyticsRouteMocks.loadSettingsMock.mockResolvedValue(defaultSettings)
  analyticsRouteMocks.requireSettingsMock.mockImplementation(() =>
    analyticsRouteMocks.loadSettingsMock(),
  )
  analyticsRouteMocks.loadViewsMock.mockResolvedValue([])
  analyticsRouteMocks.readUndoSnapshotMock.mockResolvedValue({
    revision: 1,
    savedTabs: {
      categories: [],
      collections: [],
      groups: [],
      memberships: [],
      urls: [],
    },
  })
  analyticsRouteMocks.restoreDeletedUrlsMock.mockResolvedValue(undefined)
  analyticsRouteMocks.storageGetMock.mockResolvedValue({
    customProjectOrder: ['project-1'],
    customProjects: [
      {
        id: 'project-1',
        name: 'Project A',
        urlIds: ['url-1'],
        categories: [],
        createdAt: 1,
        updatedAt: 2,
      },
    ],
    parentCategories: [],
    savedTabs: [
      {
        id: 'group-1',
        domain: 'docs.example.com',
        urlIds: ['url-1'],
      },
    ],
    urls: [
      {
        id: 'url-1',
        savedAt: 1,
        title: 'Example Docs',
        url: 'https://docs.example.com/a',
      },
    ],
  })
  analyticsRouteMocks.sendMessageMock.mockImplementation(
    (_message: unknown, callback?: (response: { status: string }) => void) => {
      callback?.({ status: 'removed' })
    },
  )
  vi.mocked(toast.error).mockClear()
  vi.mocked(toast.info).mockClear()
  vi.mocked(toast.success).mockClear()
  vi.mocked(toast.loading).mockClear()
  vi.mocked(toast.dismiss).mockClear()

  const chromeGlobal = globalThis as unknown as { chrome: typeof chrome }
  chromeGlobal.chrome = {
    runtime: {
      sendMessage: analyticsRouteMocks.sendMessageMock,
    },
    storage: {
      local: {
        get: analyticsRouteMocks.storageGetMock,
        set: analyticsRouteMocks.storageSetMock,
      },
    },
  } as unknown as typeof chrome
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('AnalyticsRoute', () => {
  it('shows an explained health overview independent of chart filters', async () => {
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue([
      {
        ...records[0],
        subCategories: [],
        projectCategories: [],
        parentCategories: [],
      },
      records[1],
    ])
    render(<AnalyticsRoute />)
    const overview = await screen.findByRole('region', {
      name: 'Saved-tab health',
    })
    expect(within(overview).getByText('50%')).toBeInTheDocument()
    expect(
      within(overview).queryByText('Duplicate rate'),
    ).not.toBeInTheDocument()
    expect(
      within(overview).queryByRole('button', {
        name: 'Review duplicate candidates',
      }),
    ).not.toBeInTheDocument()
    expect(
      within(overview).getByText(/Organizing guide:/),
    ).not.toHaveTextContent('duplicate')
    expect(within(overview).getAllByRole('term')).toHaveLength(2)
    expect(
      within(overview).getByText(/Viewing history is not tracked/),
    ).toBeInTheDocument()
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Metric'), 'last-saved')
    expect(within(overview).getByText('50%')).toBeInTheDocument()
    await user.click(
      within(overview).getByRole('button', {
        name: 'Review uncategorized tabs',
      }),
    )
    const drilldown = screen.getByTestId('analytics-drilldown-panel')
    expect(screen.getByTestId('analytics-sticky-chart-panel')).not.toHaveClass(
      'sticky',
    )
    expect(within(drilldown).getByText('Example Docs')).toBeInTheDocument()
    expect(within(drilldown).queryByText('News Entry')).not.toBeInTheDocument()
    expect(analyticsRouteMocks.loadRecordsMock).toHaveBeenCalledTimes(1)
    expect(
      within(overview).getByRole('link', { name: 'Organize in Saved Tabs' }),
    ).toHaveAttribute('href', 'app.html#/saved-tabs?mode=domain')
    await user.selectOptions(screen.getByLabelText('Metric'), 'first-saved')
    expect(screen.getByTestId('analytics-sticky-chart-panel')).toHaveClass(
      'sticky',
    )
  })

  it('shows a labelled ghost preview with sample charts for an empty library', async () => {
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue([])
    render(<AnalyticsRoute />)
    const ghost = await screen.findByRole('region', {
      name: 'Preview: how Analytics will look',
    })
    expect(within(ghost).getByText('Sample')).toBeInTheDocument()
    expect(
      within(ghost).getByText(/sample preview, not your data/),
    ).toBeTruthy()
    const cta = within(ghost).getByRole('link', {
      name: 'Save tabs in Saved Tabs',
    })
    expect(cta).toHaveAttribute('href', 'app.html#/saved-tabs?mode=domain')
    const sample = within(ghost).getByTestId('analytics-ghost-sample')
    expect(sample).toHaveAttribute('aria-hidden', 'true')
    expect(sample.className).toContain('opacity-40')
    expect(sample.className).toContain('pointer-events-none')
    expect(within(ghost).getByText('Saved count by domain')).toBeTruthy()
    expect(within(ghost).getByText(/docs\.example\.com/)).toBeTruthy()
    expect(screen.queryByText(/from 0 saved records\./)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('region', { name: 'Saved-tab health' }),
    ).toBeNull()
  })

  it('shows the ghost preview guidance in Japanese', async () => {
    analyticsRouteMocks.language = 'ja'
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue([])
    render(<AnalyticsRoute />)
    const ghost = await screen.findByRole('region', {
      name: 'プレビュー：タブを保存するとこう見えます',
    })
    expect(within(ghost).getByText('サンプル')).toBeInTheDocument()
    expect(within(ghost).getByText(/これはサンプル表示で/)).toBeTruthy()
    const cta = within(ghost).getByRole('link', {
      name: '保存タブ画面でタブを保存する',
    })
    expect(cta).toHaveAttribute('href', 'app.html#/saved-tabs?mode=domain')
  })

  it('switches from the ghost preview to real data once records exist', async () => {
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(records)
    render(<AnalyticsRoute />)
    const summary = 'Created Saved count by domain from 2 saved records.'
    expect(await screen.findByText(summary)).toBeTruthy()
    expect(screen.queryByTestId('analytics-ghost-preview')).toBeNull()
    const overview = screen.getByRole('region', { name: 'Saved-tab health' })
    expect(within(overview).getByLabelText('Health score')).toBeTruthy()
  })

  it('makes a concentration penalty actionable even with no recent or uncategorized URLs', async () => {
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue([
      { ...records[0], subCategories: ['Work'], projectCategories: [] },
    ])
    render(<AnalyticsRoute />)
    const overview = await screen.findByRole('region', {
      name: 'Saved-tab health',
    })
    expect(within(overview).getByLabelText('Health score')).toHaveTextContent(
      '80 / 100',
    )
    await userEvent.setup().click(
      within(overview).getByRole('button', {
        name: 'Review largest category: Domain / Work',
      }),
    )
    expect(
      within(screen.getByTestId('analytics-drilldown-panel')).getByText(
        'Example Docs',
      ),
    ).toBeInTheDocument()
  })

  it('explains the calculation and offers domain candidates in Japanese', async () => {
    analyticsRouteMocks.language = 'ja'
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue([
      { ...records[0], subCategories: [], projectCategories: [] },
    ])
    render(<AnalyticsRoute />)
    const overview = await screen.findByRole('region', {
      name: '保存タブの健康状態',
    })
    expect(within(overview).getByLabelText('健康スコア')).toHaveTextContent(
      '60 / 100',
    )
    expect(within(overview).getByText('スコアの計算方法')).toBeInTheDocument()
    expect(within(overview).queryByText('重複率')).not.toBeInTheDocument()
    expect(within(overview).getByText(/整理の目安：/)).not.toHaveTextContent(
      '重複',
    )
    await userEvent.setup().click(
      within(overview).getByRole('button', {
        name: 'docs.example.com を確認',
      }),
    )
    expect(
      within(screen.getByTestId('analytics-drilldown-panel')).getByText(
        'Example Docs',
      ),
    ).toBeInTheDocument()
  })

  it('legacy fallbackの履歴でも日時の注意を表示しない', async () => {
    render(<AnalyticsRoute />)
    expect(await screen.findByText(/from 2 saved records\./)).toBeTruthy()
    expect(
      screen.queryByText(
        /Some historical dates come from legacy fallback data\./,
      ),
    ).toBeNull()
  })

  it('analytics helper が trace と fallback label を正規化する', () => {
    const projectQuery = createAnalyticsQuery({ groupBy: 'project' })
    const projectCategoryQuery = createAnalyticsQuery({
      groupBy: 'projectCategory',
    })
    const timeQuery = createAnalyticsQuery({ groupBy: 'timeRecent' })
    const invalidTraceQuery = { groupBy: 'domain' }
    const latestQuery = createAnalyticsQuery({
      groupBy: 'subCategory',
      metric: 'membership-added',
      mode: 'custom',
    })
    const chart = {
      data: [{ count: 1, label: 'AI chart' }],
      series: [],
      title: 'AI chart',
      type: 'bar',
      xKey: 'label',
    } as AiChartSpec
    const uncategorizedRecord: AiSavedUrlRecord = {
      ...records[0],
      parentCategories: [],
      projectCategories: [],
      savedInProjects: [],
      subCategories: [],
    }

    expect(getAnalyticsChartDatumLabels(undefined)).toEqual([])
    expect(
      getAnalyticsChartDatumLabels([
        { label: 'Docs' },
        { label: '' },
        {},
        { label: 12 },
      ]),
    ).toEqual(['Docs', '12'])
    expect(
      getDrilldownLabelsForRecord(
        uncategorizedRecord,
        projectQuery,
        'Uncategorized',
        analyticsChartMessages,
      ),
    ).toEqual(['Uncategorized'])
    expect(
      getDrilldownLabelsForRecord(
        uncategorizedRecord,
        projectCategoryQuery,
        'Uncategorized',
        analyticsChartMessages,
      ),
    ).toEqual(['Uncategorized'])
    expect(
      getDrilldownLabelsForRecord(
        records[0],
        timeQuery,
        'Uncategorized',
        analyticsChartMessages,
      ).length,
    ).toBeGreaterThan(0)
    const traces = [
      {
        input: {},
        output: null,
        state: 'output-available',
        title: 'empty',
        toolCallId: 'empty',
        toolName: 'generateSavedTabsAnalytics',
        type: 'dynamic-tool',
      },
      {
        input: {},
        output: { query: invalidTraceQuery },
        state: 'output-available',
        title: 'invalid',
        toolCallId: 'invalid',
        toolName: 'generateSavedTabsAnalytics',
        type: 'dynamic-tool',
      },
      {
        input: {},
        output: { query: latestQuery },
        state: 'output-available',
        title: 'valid',
        toolCallId: 'valid',
        toolName: 'generateSavedTabsAnalytics',
        type: 'dynamic-tool',
      },
    ]
    expect(getLatestAnalyticsQuery(traces)).toEqual(
      expect.objectContaining({
        collectionType: 'domain',
        groupBy: 'collectionCategory',
        schemaVersion: 2,
      }),
    )
    expect(getLatestAnalyticsQuery(undefined)).toBeNull()
    const messages = [
      {
        charts: [],
        content: 'user',
        id: 'user',
        role: 'user' as const,
      },
      {
        charts: [chart],
        content: 'assistant',
        id: 'assistant',
        role: 'assistant' as const,
      },
    ]
    expect(getLatestAssistantCharts(messages)).toEqual({
      charts: [chart],
      query: null,
    })
    expect(getLatestAssistantCharts([])).toBeNull()
    // 後に続く発話やグラフのない回答があれば、過去のグラフは新着ではない。
    for (const followUp of [
      { role: 'user' as const },
      { charts: [], role: 'assistant' as const },
      { role: 'assistant' as const },
    ]) {
      expect(getLatestAssistantCharts([...messages, followUp])).toBeNull()
    }
  })

  it('analytics helper がドリルダウン判定と削除 guard を処理する', async () => {
    const modeQuery = createAnalyticsQuery({
      compareBy: 'mode',
      groupBy: 'domain',
    })
    const domainQuery = createAnalyticsQuery({ groupBy: 'domain' })
    const deleteRecord = vi.fn<() => Promise<void>>().mockResolvedValue()

    expect(
      matchesDrilldownLabel({
        chartMessages: analyticsChartMessages,
        label: '',
        query: domainQuery,
        record: records[0],
        uncategorizedLabel: 'Uncategorized',
      }),
    ).toBe(false)
    expect(
      matchesDrilldownLabel({
        chartMessages: analyticsChartMessages,
        label: 'news.example.net',
        query: modeQuery,
        record: records[1],
        seriesKey: 'domain',
        uncategorizedLabel: 'Uncategorized',
      }),
    ).toBe(false)
    expect(
      matchesDrilldownLabel({
        chartMessages: analyticsChartMessages,
        label: 'news.example.net',
        query: modeQuery,
        record: records[1],
        seriesKey: 'custom',
        uncategorizedLabel: 'Uncategorized',
      }),
    ).toBe(true)
    expect(
      rebuildAnalyticsDrilldownSelection({
        chartMessages: analyticsChartMessages,
        currentSelection: null,
        nextRecords: records,
        query: domainQuery,
        uncategorizedLabel: 'Uncategorized',
      }),
    ).toBeNull()
    expect(
      rebuildAnalyticsDrilldownSelection({
        chartMessages: analyticsChartMessages,
        currentSelection: {
          label: 'docs.example.com',
          matchingRecords: [],
          specTitle: 'Saved count by domain',
        },
        nextRecords: records,
        query: domainQuery,
        uncategorizedLabel: 'Uncategorized',
      })?.matchingRecords,
    ).toEqual([records[0]])

    expect(getDrilldownMatchingRecords(null)).toEqual([])
    expect(
      getDrilldownMatchingRecords({
        label: 'docs.example.com',
        matchingRecords: [records[0]],
        specTitle: 'Saved count by domain',
      }),
    ).toEqual([records[0]])
    expect(shouldConfirmBulkOpen(9)).toBe(false)
    expect(shouldConfirmBulkOpen(10)).toBe(true)
    expect(shouldSkipOpenAll(0)).toBe(true)
    expect(shouldSkipOpenAll(1)).toBe(false)
    expect(getOpenAllAction(0)).toBe('skip')
    expect(getOpenAllAction(9)).toBe('open')
    expect(getOpenAllAction(10)).toBe('confirm')
    expect(
      shouldSkipSingleDelete({
        deletingUrl: 'https://docs.example.com/a',
        isBulkDeleting: false,
      }),
    ).toBe(true)
    expect(
      shouldSkipSingleDelete({ deletingUrl: null, isBulkDeleting: false }),
    ).toBe(false)
    expect(
      getDeleteClickAction({
        confirmDeleteEach: true,
        deletingUrl: null,
        isBulkDeleting: false,
      }),
    ).toBe('confirm')
    expect(
      getDeleteClickAction({
        confirmDeleteEach: false,
        deletingUrl: null,
        isBulkDeleting: false,
      }),
    ).toBe('delete')
    expect(
      getDeleteClickAction({
        confirmDeleteEach: false,
        deletingUrl: 'https://docs.example.com/a',
        isBulkDeleting: false,
      }),
    ).toBe('skip')
    expect(
      shouldSkipBulkDelete({
        deletingUrl: null,
        isBulkDeleting: false,
        matchingRecordCount: 0,
      }),
    ).toBe(true)
    expect(
      shouldSkipBulkDelete({
        deletingUrl: null,
        isBulkDeleting: false,
        matchingRecordCount: 1,
      }),
    ).toBe(false)
    expect(
      getDeleteAllAction({
        confirmDeleteAll: true,
        deletingUrl: null,
        isBulkDeleting: false,
        matchingRecordCount: 1,
      }),
    ).toBe('confirm')
    expect(
      getDeleteAllAction({
        confirmDeleteAll: false,
        deletingUrl: null,
        isBulkDeleting: false,
        matchingRecordCount: 1,
      }),
    ).toBe('delete')
    expect(
      getDeleteAllAction({
        confirmDeleteAll: false,
        deletingUrl: null,
        isBulkDeleting: false,
        matchingRecordCount: 0,
      }),
    ).toBe('skip')
    expect(
      shouldIgnoreBulkDeleteDialogClose({
        isBulkDeleting: true,
        isOpen: false,
      }),
    ).toBe(true)
    expect(
      shouldIgnoreBulkDeleteDialogClose({
        isBulkDeleting: false,
        isOpen: false,
      }),
    ).toBe(false)
    expect(
      getNextBulkDeleteDialogOpen({
        currentOpen: true,
        isBulkDeleting: true,
        isOpen: false,
      }),
    ).toBe(true)
    expect(
      getNextBulkDeleteDialogOpen({
        currentOpen: true,
        isBulkDeleting: false,
        isOpen: false,
      }),
    ).toBe(false)
    expect(
      shouldIgnoreSingleDeleteDialogClose({
        deletingUrl: 'https://docs.example.com/a',
        isOpen: false,
      }),
    ).toBe(true)
    expect(
      shouldIgnoreSingleDeleteDialogClose({
        deletingUrl: null,
        isOpen: false,
      }),
    ).toBe(false)
    expect(
      getNextDeleteTargetAfterDialogOpenChange({
        currentTarget: records[0],
        deletingUrl: 'https://docs.example.com/a',
        isOpen: false,
      }),
    ).toBe(records[0])
    expect(
      getNextDeleteTargetAfterDialogOpenChange({
        currentTarget: records[0],
        deletingUrl: null,
        isOpen: true,
      }),
    ).toBe(records[0])
    expect(
      getNextDeleteTargetAfterDialogOpenChange({
        currentTarget: records[0],
        deletingUrl: null,
        isOpen: false,
      }),
    ).toBeNull()
    expect(getAnalyticsDateLocale('ja')).toBe('ja-JP')
    expect(getAnalyticsDateLocale('en')).toBe('en-US')
    expect(noop()).toBeUndefined()
    expect(runConfirmedDelete(null, deleteRecord)).toBe(false)
    expect(runConfirmedDelete(records[0], deleteRecord)).toBe(true)
    await waitFor(() => {
      expect(deleteRecord).toHaveBeenCalledWith(records[0])
    })
    await expect(
      runSingleDeleteWhenAllowed({
        deletingUrl: 'https://docs.example.com/a',
        isBulkDeleting: false,
        onRun: deleteRecord,
      }),
    ).resolves.toBe(false)
    await expect(
      runSingleDeleteWhenAllowed({
        deletingUrl: null,
        isBulkDeleting: false,
        onRun: deleteRecord,
      }),
    ).resolves.toBe(true)
    await expect(
      runBulkDeleteWhenAllowed({
        deletingUrl: null,
        isBulkDeleting: false,
        matchingRecordCount: 0,
        onRun: deleteRecord,
      }),
    ).resolves.toBe(false)
    await expect(
      runBulkDeleteWhenAllowed({
        deletingUrl: null,
        isBulkDeleting: false,
        matchingRecordCount: 1,
        onRun: deleteRecord,
      }),
    ).resolves.toBe(true)
  })

  it('analytics helper が view name と削除メッセージ fallback を扱う', async () => {
    expect(
      getViewNameValidationError({
        savedViews: [],
        viewName: '   ',
      }),
    ).toBe('required')
    expect(
      getViewNameValidationError({
        savedViews: [
          {
            createdAt: 1,
            id: 'view-1',
            name: 'Saved View',
            query: createAnalyticsQuery(),
            updatedAt: 1,
          },
        ],
        viewName: 'Saved View',
      }),
    ).toBe('duplicate')
    expect(
      getViewNameValidationError({
        savedViews: [],
        viewName: 'New View',
      }),
    ).toBeNull()
    expect(
      normalizeAnalyticsRouteQuery(createAnalyticsQuery({ mode: 'custom' })),
    ).toEqual(expect.objectContaining({ mode: 'both' }))

    const undoSnapshot = {
      revision: 4,
      savedTabs: {
        categories: [],
        collections: [],
        groups: [],
        memberships: [],
        urls: [],
      },
    }
    analyticsRouteMocks.readUndoSnapshotMock.mockResolvedValueOnce(undoSnapshot)
    const undo = await prepareDeleteUndo(['https://docs.example.com/a'])
    await undo()
    expect(analyticsRouteMocks.restoreDeletedUrlsMock).toHaveBeenCalledWith(
      undoSnapshot,
      ['https://docs.example.com/a'],
    )

    analyticsRouteMocks.sendMessageMock.mockImplementationOnce(
      (
        _message: unknown,
        callback?: (response: { status: string }) => void,
      ) => {
        callback?.({ status: 'error' })
      },
    )
    await expect(
      removeUrlFromStorage('https://docs.example.com/a'),
    ).rejects.toThrow('removeUrlFromStorage failed')

    analyticsRouteMocks.sendMessageMock.mockImplementationOnce(
      (
        _message: unknown,
        callback?: (response: { status: string }) => void,
      ) => {
        callback?.({ status: 'error' })
      },
    )
    await expect(removeUrlRecordsFromStorage(['1'])).rejects.toThrow(
      'removeUrlRecordsFromStorage failed',
    )
  })

  it('shared ui コンポーネントを利用する実装になっている', () => {
    const source = readFileSync(
      resolve(
        import.meta.dirname,
        '../../contexts/analytics/presentation/routes/AnalyticsRoute.tsx',
      ),
      {
        encoding: 'utf8',
      },
    )
    const sidebarSource = readFileSync(
      resolve(
        import.meta.dirname,
        '../../contexts/analytics/presentation/routes/AnalyticsSidebar.tsx',
      ),
      {
        encoding: 'utf8',
      },
    )
    const drilldownSource = readFileSync(
      resolve(
        import.meta.dirname,
        '../../contexts/analytics/presentation/routes/AnalyticsDrilldownPanel.tsx',
      ),
      {
        encoding: 'utf8',
      },
    )

    expect(source).toContain("from '@/components/ui/card'")
    expect(source).toContain("from '@/components/ui/scroll-area'")
    expect(sidebarSource).toContain("from '@/components/ui/button'")
    expect(sidebarSource).toContain("from '@/components/ui/input'")
    expect(sidebarSource).toContain("from '@/components/ui/label'")
    expect(sidebarSource).toContain("from '@/components/ui/select'")
    expect(drilldownSource).toContain("from '@/components/ui/badge'")
    expect(drilldownSource).toContain("contentVisibility: 'auto'")
    expect(drilldownSource).toContain("containIntrinsicSize: '96px'")
  })

  it('初期ロード中に unmount されても state 更新しない', async () => {
    let resolveRecords: ((value: AiSavedUrlRecord[]) => void) | undefined
    analyticsRouteMocks.loadRecordsMock.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveRecords = resolve
      }),
    )

    const { unmount } = render(<AnalyticsRoute />)

    unmount()
    resolveRecords?.(records)
    await Promise.resolve()

    expect(screen.queryByText('Analysis conditions')).toBeNull()
  })

  it('初期条件でチャートを表示する', async () => {
    render(<AnalyticsRoute />)

    expect(await screen.findByText('Analysis conditions')).toBeTruthy()

    expect(await screen.findByText('Saved count by domain')).toBeTruthy()
    expect(
      screen.getByText('Created Saved count by domain from 2 saved records.'),
    ).toBeTruthy()
    expect(screen.queryByText('Date range')).toBeNull()
    expect(screen.queryByText('Current range: All time')).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Select range on calendar' }),
    ).toBeNull()
    expect(screen.queryByLabelText('Included domains')).toBeNull()
    expect(screen.queryByLabelText('Excluded domains')).toBeNull()
    expect(screen.queryByLabelText('Mode')).toBeNull()
    expect(screen.queryByText('Mode')).toBeNull()
    expect(screen.queryByLabelText('Comparison series')).toBeNull()
    expect(screen.queryByText('Comparison series')).toBeNull()
    expect(
      screen.queryByRole('option', { name: 'Project category' }),
    ).toBeNull()
    expect(screen.queryByText('Analytics presets')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Top domains' })).toBeNull()
    expect(screen.getByText('history-variant:dropdown')).toBeTruthy()
    expect(screen.getByText('active-title:Analytics Chat')).toBeTruthy()
  })

  it('日本語表示では分析 UI を日本語で描画する', async () => {
    analyticsRouteMocks.language = 'ja'

    render(<AnalyticsRoute />)

    expect(await screen.findByText('分析条件')).toBeTruthy()
    expect(screen.getByText('分析キャンバス')).toBeTruthy()
    expect(
      screen.getByText(
        '2 件の保存データから「ドメインごとの保存数」を作成しました。',
      ),
    ).toBeTruthy()
    expect(screen.getByLabelText('ビュー名')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'リセット' })).toBeTruthy()
  })

  it('分析条件と分析キャンバスを個別スクロールする固定レイアウトで描画する', async () => {
    render(<AnalyticsRoute />)

    await screen.findByText('Analysis conditions')

    const layout = screen.getByTestId('analytics-page-layout')
    const layoutGrid = screen.getByTestId('analytics-layout-grid')
    const sidebarPane = screen.getByTestId('analytics-sidebar-pane')
    const canvasPane = screen.getByTestId('analytics-canvas-pane')
    const stickyChartPanel = screen.getByTestId('analytics-sticky-chart-panel')

    expect(layout.className.includes('h-screen')).toBe(true)
    expect(layout.className.includes('overflow-hidden')).toBe(true)
    expect(
      layoutGrid.className.includes('lg:grid-cols-[240px_minmax(0,1fr)]'),
    ).toBe(true)
    expect(sidebarPane.className.includes('overflow-y-auto')).toBe(true)
    expect(sidebarPane.className.includes('overscroll-contain')).toBe(true)
    expect(canvasPane.className.includes('overflow-x-hidden')).toBe(true)
    expect(canvasPane.className.includes('overflow-y-auto')).toBe(true)
    expect(canvasPane.className.includes('overscroll-contain')).toBe(true)
    expect(stickyChartPanel.className.includes('sticky')).toBe(true)
    expect(stickyChartPanel.className.includes('top-0')).toBe(true)
  })

  it('長い名前でペインを広げず、健康欄のボタンは折り返して全文を表示する', async () => {
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue([
      {
        ...records[0],
        subCategories: [],
        projectCategories: [],
        parentCategories: [],
      },
      records[1],
    ])
    render(<AnalyticsRoute />)

    await screen.findByText('Analysis conditions')

    // jsdom はレイアウトしないため、実寸は e2e/analytics-health で確認する。
    for (const testId of ['analytics-sidebar-pane', 'analytics-canvas-pane']) {
      expect(screen.getByTestId(testId).className).toContain(
        '[&>[data-radix-scroll-area-viewport]>div]:!block',
      )
    }
    const reviewButton = await screen.findByRole('button', {
      name: 'Review uncategorized tabs',
    })
    expect(reviewButton.className).toContain('whitespace-normal')
    expect(reviewButton.className).toContain('wrap-anywhere')
    expect(reviewButton.className).not.toContain('whitespace-nowrap')
  })

  it('分析条件の操作ボタンを1:1幅の2カラムで表示する', async () => {
    render(<AnalyticsRoute />)

    await screen.findByText('Analysis conditions')

    const saveButton = screen.getByRole('button', { name: 'Save' })
    const resetButton = screen.getByRole('button', { name: 'Reset' })
    const buttonRow = screen.getByTestId('analytics-action-button-row')

    expect(buttonRow.className.includes('grid')).toBe(true)
    expect(buttonRow.className.includes('grid-cols-2')).toBe(true)
    expect(saveButton.className.includes('w-full')).toBe(true)
    expect(resetButton.className.includes('w-full')).toBe(true)
  })

  it('左側の手動フィルタ変更でチャートを更新する', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    expect(screen.queryByLabelText('Collection type')).toBeNull()

    await user.selectOptions(screen.getByLabelText('Group by'), 'collection')

    expect(await screen.findByText('Saved count by collection')).toBeTruthy()
    expect(screen.getByLabelText('Collection type')).toBeTruthy()

    await user.selectOptions(screen.getByLabelText('Metric'), 'last-saved')

    await waitFor(() => {
      expect(screen.queryByLabelText('Collection type')).toBeNull()
    })
    expect(await screen.findByText('Saved count by domain')).toBeTruthy()
  })

  it('チャート種別・表示件数・リセット操作で分析条件を更新する', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)

    await user.selectOptions(screen.getByLabelText('Chart type'), 'pie')
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(screen.getByLabelText('Top count'), {
      target: { value: '0' },
    })

    const limitInput = screen.getByLabelText('Top count') as HTMLInputElement
    expect(limitInput.value).toBe('1')

    await user.click(screen.getByRole('button', { name: 'Reset' }))

    expect(limitInput.value).toBe('8')
  })

  it('shows both time-series group-by options', async () => {
    render(<AnalyticsRoute />)

    await screen.findByText('Analysis conditions')

    expect(
      screen.getByRole('option', { name: 'Time series (recent)' }),
    ).toBeTruthy()
    expect(
      screen.getByRole('option', { name: 'Time series (top counts)' }),
    ).toBeTruthy()
  })

  it('保存済みビューの旧 time は時系列（直近）として読み込む', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadViewsMock.mockResolvedValue([
      {
        createdAt: 1,
        id: 'view-legacy-time',
        name: 'Legacy Time View',
        query: {
          chartType: 'line',
          compareBy: 'none',
          filters: {
            excludedDomains: [],
            excludedParentCategories: [],
            excludedProjectCategories: [],
            excludedProjects: [],
            excludedSubCategories: [],
            includedDomains: [],
            includedParentCategories: [],
            includedProjectCategories: [],
            includedProjects: [],
            includedSubCategories: [],
          },
          groupBy: 'time',
          limit: 1,
          mode: 'both',
          normalize: false,
          sort: 'value-desc',
          stacked: false,
          timeBucket: 'day',
          timeRange: '30d',
        } as never,
        updatedAt: 1,
      },
    ])

    render(<AnalyticsRoute />)

    expect(
      await screen.findByRole('button', { name: 'Legacy Time View' }),
    ).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Legacy Time View' }))

    await waitFor(() => {
      expect(
        screen.getByText('[{"count":1,"label":"2026-03-13"}]'),
      ).toBeTruthy()
    })

    const groupBySelect = screen.getByLabelText('Group by') as HTMLSelectElement
    expect(groupBySelect.value).toBe('timeRecent')
  })

  it('現在の条件を保存できる', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(screen.getByLabelText('View name'), {
      target: { value: 'My Analytics' },
    })
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(analyticsRouteMocks.saveViewsMock).toHaveBeenCalledTimes(1)
    })
  })

  it('保存成功後にビュー名をクリアする', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    await screen.findByText('Analysis conditions')

    const viewNameInput = screen.getByLabelText('View name') as HTMLInputElement

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(viewNameInput, { target: { value: 'My Analytics' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(analyticsRouteMocks.saveViewsMock).toHaveBeenCalledTimes(1)
    })

    expect(viewNameInput.value).toBe('')
  })

  it('ビュー名が空のまま保存するとエラーを表示する', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    await screen.findByText('Analysis conditions')

    const viewNameInput = screen.getByLabelText('View name')

    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(analyticsRouteMocks.saveViewsMock).not.toHaveBeenCalled()
    expect(viewNameInput.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('Enter a view name')).toBeTruthy()

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(viewNameInput, { target: { value: 'My Analytics' } })

    expect(viewNameInput.getAttribute('aria-invalid')).toBe('false')
    expect(screen.queryByText('Enter a view name')).toBeNull()
  })

  it('既存ビューと同名では保存できず重複エラーを表示する', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadViewsMock.mockResolvedValue([
      {
        createdAt: 1,
        id: 'view-existing',
        name: 'My Analytics',
        query: {
          chartType: 'bar',
          compareBy: 'none',
          filters: {
            excludedDomains: [],
            excludedParentCategories: [],
            excludedProjectCategories: [],
            excludedProjects: [],
            excludedSubCategories: [],
            includedDomains: [],
            includedParentCategories: [],
            includedProjectCategories: [],
            includedProjects: [],
            includedSubCategories: [],
          },
          groupBy: 'domain',
          limit: 8,
          mode: 'both',
          normalize: false,
          sort: 'value-desc',
          stacked: false,
          timeBucket: 'day',
          timeRange: '30d',
        },
        updatedAt: 1,
      },
    ])

    render(<AnalyticsRoute />)

    await screen.findByRole('button', { name: 'My Analytics' })

    const viewNameInput = screen.getByLabelText('View name')

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(viewNameInput, { target: { value: '  My Analytics  ' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(analyticsRouteMocks.saveViewsMock).not.toHaveBeenCalled()
    expect(viewNameInput.getAttribute('aria-invalid')).toBe('true')
    expect(
      screen.getByText('A view with this name already exists'),
    ).toBeTruthy()

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(viewNameInput, { target: { value: 'My Analytics 2' } })

    expect(viewNameInput.getAttribute('aria-invalid')).toBe('false')
    expect(
      screen.queryByText('A view with this name already exists'),
    ).toBeNull()
  })

  it('大文字小文字だけが異なるビュー名は別名として保存できる', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadViewsMock.mockResolvedValue([
      {
        createdAt: 1,
        id: 'view-existing',
        name: 'My Analytics',
        query: {
          chartType: 'bar',
          compareBy: 'none',
          filters: {
            excludedDomains: [],
            excludedParentCategories: [],
            excludedProjectCategories: [],
            excludedProjects: [],
            excludedSubCategories: [],
            includedDomains: [],
            includedParentCategories: [],
            includedProjectCategories: [],
            includedProjects: [],
            includedSubCategories: [],
          },
          groupBy: 'domain',
          limit: 8,
          mode: 'both',
          normalize: false,
          sort: 'value-desc',
          stacked: false,
          timeBucket: 'day',
          timeRange: '30d',
        },
        updatedAt: 1,
      },
    ])

    render(<AnalyticsRoute />)

    await screen.findByRole('button', { name: 'My Analytics' })

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(screen.getByLabelText('View name'), {
      target: { value: 'my analytics' },
    })
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(analyticsRouteMocks.saveViewsMock).toHaveBeenCalledTimes(1)
    })
    expect(
      screen.queryByText('A view with this name already exists'),
    ).toBeNull()
  })

  it('保存済みビューを読み込み、削除できる', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadViewsMock.mockResolvedValue([
      {
        createdAt: 1,
        id: 'view-1',
        name: 'Saved View',
        query: {
          chartType: 'bar',
          compareBy: 'none',
          filters: {
            excludedDomains: [],
            excludedParentCategories: [],
            excludedProjectCategories: [],
            excludedProjects: [],
            excludedSubCategories: [],
            includedDomains: [],
            includedParentCategories: [],
            includedProjectCategories: [],
            includedProjects: [],
            includedSubCategories: [],
          },
          groupBy: 'domain',
          limit: 8,
          mode: 'both',
          normalize: false,
          sort: 'value-desc',
          stacked: false,
          timeBucket: 'day',
          timeRange: '30d',
        },
        updatedAt: 1,
      },
    ])

    render(<AnalyticsRoute />)

    expect(
      await screen.findByRole('button', { name: 'Delete Saved View' }),
    ).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Delete Saved View' }))

    await waitFor(() => {
      expect(analyticsRouteMocks.deleteViewMock).toHaveBeenCalledWith('view-1')
    })
  })

  it('保存済みビューを読み込んでもモードは両方固定になる', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadViewsMock.mockResolvedValue([
      {
        createdAt: 1,
        id: 'view-1',
        name: 'Domain Only View',
        query: {
          chartType: 'bar',
          compareBy: 'none',
          filters: {
            excludedDomains: [],
            excludedParentCategories: [],
            excludedProjectCategories: [],
            excludedProjects: [],
            excludedSubCategories: [],
            includedDomains: [],
            includedParentCategories: [],
            includedProjectCategories: [],
            includedProjects: [],
            includedSubCategories: [],
          },
          groupBy: 'domain',
          limit: 8,
          mode: 'domain',
          normalize: false,
          sort: 'value-desc',
          stacked: false,
          timeBucket: 'day',
          timeRange: '30d',
        },
        updatedAt: 1,
      },
    ])

    render(<AnalyticsRoute />)

    expect(
      await screen.findByRole('button', { name: 'Delete Domain Only View' }),
    ).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Domain Only View' }))

    await waitFor(() => {
      expect(
        screen.getByText(
          '[{"count":1,"label":"docs.example.com"},{"count":1,"label":"news.example.net"}]',
        ),
      ).toBeTruthy()
    })
  })

  it('AIチャットから渡されたチャートを左側に反映する', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-ai-chart' }))

    expect(await screen.findByText('AI-generated chart')).toBeTruthy()
    expect(analyticsRouteMocks.updateMessagesMock).toHaveBeenCalledTimes(1)
  })

  it('分析クエリが無い AI チャートでも左側に反映する', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-only' }))

    expect(await screen.findByText('AI chart without query')).toBeTruthy()
  })

  it('AI メッセージに有効なチャートがない場合は現在のチャートを維持する', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)

    await user.click(
      screen.getByRole('button', { name: 'emit-empty-messages' }),
    )
    await user.click(screen.getByRole('button', { name: 'emit-user-only' }))

    expect(screen.getByText('Saved count by domain')).toBeTruthy()
    expect(analyticsRouteMocks.updateMessagesMock).toHaveBeenCalledTimes(2)
  })

  it('AI ツール出力の query が不正でもチャートだけを反映する', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(
      screen.getByRole('button', { name: 'emit-invalid-query-chart' }),
    )

    expect(await screen.findByText('Invalid query chart')).toBeTruthy()
  })

  it('手動で条件を変えた後の、グラフのない回答では条件もグラフも戻さない (#1318)', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-ai-chart' }))
    expect(await screen.findByText('AI-generated chart')).toBeTruthy()
    await user.selectOptions(screen.getByLabelText('Chart type'), 'pie')

    const expectManualConditions = () => {
      expect(screen.getByLabelText('Chart type')).toHaveValue('pie')
      expect(screen.getByText('Saved count by domain')).toBeTruthy()
      expect(screen.queryByText('Earlier AI chart')).toBeNull()
    }

    // 送信直後の通知と、回答が終わった時の通知の両方で保つ。
    await user.click(
      screen.getByRole('button', { name: 'emit-follow-up-sent' }),
    )
    expectManualConditions()
    await user.click(
      screen.getByRole('button', { name: 'emit-follow-up-text-answer' }),
    )
    expectManualConditions()
  })

  it('画面を開き直して復元された会話でも、過去のグラフの条件を適用しない (#1318)', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.selectOptions(screen.getByLabelText('Chart type'), 'pie')
    await user.click(
      screen.getByRole('button', { name: 'emit-follow-up-sent' }),
    )
    await user.click(
      screen.getByRole('button', { name: 'emit-follow-up-text-answer' }),
    )

    expect(screen.getByLabelText('Chart type')).toHaveValue('pie')
    expect(screen.queryByText('Earlier AI chart')).toBeNull()
  })

  it('手動で条件を変えた後でも、新しいグラフが届けば適用する (#1318)', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.selectOptions(screen.getByLabelText('Chart type'), 'pie')
    await user.click(
      screen.getByRole('button', { name: 'emit-follow-up-sent' }),
    )
    await user.click(
      screen.getByRole('button', { name: 'emit-follow-up-chart-answer' }),
    )

    expect(await screen.findByText('Newer AI chart')).toBeTruthy()
    expect(screen.getByLabelText('Chart type')).toHaveValue('line')
  })

  it('チャートクリックで項目に含まれる保存タブを表示する', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))

    expect(await screen.findByText('Saved tabs in this item')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
    expect(screen.getByText('Example Docs')).toBeTruthy()
    expect(screen.queryByText('https://docs.example.com/a')).toBeNull()
    const savedAtText = new Date(records[0].savedAt).toLocaleString('en-US')
    expect(screen.getByText(savedAtText)).toBeTruthy()
    const openLink = screen.getByRole('link', { name: 'Open Example Docs' })
    const deleteButton = screen.getByRole('button', { name: deleteTabName })
    const actionButtonsSource = readFileSync(
      resolve(
        import.meta.dirname,
        '../../contexts/analytics/presentation/routes/AnalyticsRecordActionButtons.tsx',
      ),
      {
        encoding: 'utf8',
      },
    )
    expect(openLink).toBeTruthy()
    expect(openLink.className.includes('size-8')).toBe(true)
    expect(deleteButton.className.includes('size-8')).toBe(true)
    const drilldownSource = readFileSync(
      resolve(
        import.meta.dirname,
        '../../contexts/analytics/presentation/routes/AnalyticsDrilldownPanel.tsx',
      ),
      {
        encoding: 'utf8',
      },
    )
    expect(actionButtonsSource).toContain("from '@/components/ui/tooltip'")
    expect(actionButtonsSource).toContain("t('analytics.open')")
    expect(actionButtonsSource).toContain("t('common.delete')")
    expect(drilldownSource).toContain('<AnalyticsRecordActionButtons')
    expect(screen.getByTestId('analytics-action-column-1')).toHaveClass(
      'shrink-0',
    )
  })

  it('ドリルダウンは現在の分析条件で絞り込まれた保存タブだけを表示する', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue([
      ...records,
      {
        id: '3',
        url: 'https://docs.example.com/old',
        title: 'Old Docs',
        domain: 'docs.example.com',
        savedAt: Date.UTC(2025, 0, 1),
        savedInTabGroups: ['docs.example.com'],
        savedInProjects: [],
        subCategories: ['Docs'],
        projectCategories: [],
        parentCategories: ['Work'],
      },
    ])

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-ai-chart' }))
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))

    expect(await screen.findByText('Saved tabs in this item')).toBeTruthy()
    expect(screen.getByText('Example Docs')).toBeTruthy()
    expect(screen.queryByText('Old Docs')).toBeNull()
  })

  it('空ラベルのドリルダウンは一致なし表示にする', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(
      screen.getByRole('button', { name: 'emit-empty-chart-click' }),
    )

    expect(
      await screen.findByText('No matching saved tabs were found.'),
    ).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Open all tabs in this item' }),
    ).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Delete all tabs in this item' }),
    ).toBeNull()
  })

  it('親カテゴリ・子カテゴリ・プロジェクト条件で未分類ドリルダウンを表示する', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)

    await user.selectOptions(
      screen.getByLabelText('Group by'),
      'collectionGroup',
    )
    await user.click(
      screen.getByRole('button', { name: 'emit-uncategorized-click' }),
    )

    expect(await screen.findByText('News Entry')).toBeTruthy()

    await user.selectOptions(
      screen.getByLabelText('Group by'),
      'collectionCategory',
    )
    await user.selectOptions(screen.getByLabelText('Collection type'), 'domain')
    await user.click(
      screen.getByRole('button', { name: 'emit-uncategorized-click' }),
    )

    expect(await screen.findByText('News Entry')).toBeTruthy()

    await user.selectOptions(screen.getByLabelText('Group by'), 'collection')
    await user.selectOptions(screen.getByLabelText('Collection type'), 'custom')
    await user.click(screen.getByRole('button', { name: 'emit-inbox-click' }))

    expect(await screen.findByText('News Entry')).toBeTruthy()
  })

  it('時系列とプロジェクトカテゴリ条件でドリルダウンラベルを解決する', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadViewsMock.mockResolvedValue([
      {
        createdAt: 1,
        id: 'view-project-category',
        name: 'Project Category View',
        query: {
          chartType: 'bar',
          compareBy: 'none',
          filters: {
            excludedDomains: [],
            excludedParentCategories: [],
            excludedProjectCategories: [],
            excludedProjects: [],
            excludedSubCategories: [],
            includedDomains: [],
            includedParentCategories: [],
            includedProjectCategories: [],
            includedProjects: [],
            includedSubCategories: [],
          },
          groupBy: 'projectCategory',
          limit: 8,
          mode: 'both',
          normalize: false,
          sort: 'value-desc',
          stacked: false,
          timeBucket: 'day',
          timeRange: '30d',
        },
        updatedAt: 1,
      },
    ])

    render(<AnalyticsRoute />)

    expect(
      await screen.findByRole('button', { name: 'Project Category View' }),
    ).toBeTruthy()

    await user.selectOptions(screen.getByLabelText('Group by'), 'timeRecent')
    await user.click(screen.getByRole('button', { name: 'emit-time-click' }))

    expect(await screen.findByText('Example Docs')).toBeTruthy()

    await user.click(
      screen.getByRole('button', { name: 'Project Category View' }),
    )
    await user.click(screen.getByRole('button', { name: 'emit-catchup-click' }))

    expect(await screen.findByText('News Entry')).toBeTruthy()
  })

  it('モード比較ドリルダウンは seriesKey に合う保存元だけを残す', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadViewsMock.mockResolvedValue([
      {
        createdAt: 1,
        id: 'view-compare-mode',
        name: 'Compare Mode View',
        query: {
          chartType: 'bar',
          compareBy: 'mode',
          filters: {
            excludedDomains: [],
            excludedParentCategories: [],
            excludedProjectCategories: [],
            excludedProjects: [],
            excludedSubCategories: [],
            includedDomains: [],
            includedParentCategories: [],
            includedProjectCategories: [],
            includedProjects: [],
            includedSubCategories: [],
          },
          groupBy: 'domain',
          limit: 8,
          mode: 'both',
          normalize: false,
          sort: 'value-desc',
          stacked: false,
          timeBucket: 'day',
          timeRange: '30d',
        },
        updatedAt: 1,
      },
    ])

    render(<AnalyticsRoute />)

    await user.click(
      await screen.findByRole('button', { name: 'Compare Mode View' }),
    )
    await user.click(
      screen.getByRole('button', { name: 'emit-domain-series-news-click' }),
    )

    expect(
      await screen.findByText('No matching saved tabs were found.'),
    ).toBeTruthy()

    await user.click(
      screen.getByRole('button', { name: 'emit-custom-series-news-click' }),
    )

    expect(await screen.findByText('News Entry')).toBeTruthy()

    await user.click(
      screen.getByRole('button', { name: 'emit-other-series-news-click' }),
    )

    expect(await screen.findByText('News Entry')).toBeTruthy()
  })

  it('長いタイトルでもドリルダウンの操作列が見切れないレイアウトを使う', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue([
      {
        ...records[0],
        title: longDrilldownTitle,
      },
      records[1],
    ])

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))

    await screen.findByRole('link', { name: `Open ${longDrilldownTitle}` })
    const deleteButton = screen.getByRole('button', { name: deleteLongTabName })

    const buttonRow = screen.getByTestId('analytics-action-row-1')
    const actionColumn = screen.getByTestId('analytics-action-column-1')
    const cardLayout = screen.getByTestId('analytics-card-layout-1')

    expect(cardLayout).toHaveClass('grid')
    expect(cardLayout).toHaveClass('sm:grid-cols-[minmax(0,1fr)_auto]')
    expect(buttonRow).toHaveClass('items-center')
    expect(buttonRow).toHaveClass('justify-end')
    expect(
      within(buttonRow).getByRole('button', { name: deleteLongTabName }),
    ).toBe(deleteButton)
    expect(actionColumn).toHaveClass('sm:items-end')
  })

  it('ドリルダウン各行に削除ボタンを表示する', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))

    expect(
      await screen.findByRole('button', { name: 'Delete tab: Example Docs' }),
    ).toBeTruthy()
  })

  it('ドリルダウン見出しにすべて開く・すべて削除ボタンを表示する', async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))

    expect(
      await screen.findByRole('button', { name: 'Open all tabs in this item' }),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Delete all tabs in this item' }),
    ).toBeTruthy()
  })

  it('ドリルダウンのすべて開くで対象URLを一括で開く', async () => {
    const user = userEvent.setup()

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: 'Open all tabs in this item' }),
    )

    expect(analyticsRouteMocks.openUrlsMock).toHaveBeenCalledExactlyOnceWith(
      ['https://docs.example.com/a'],
      expect.objectContaining({
        openInBackground: true,
        openInNewWindow: false,
      }),
    )
  })

  it('ドリルダウンのすべて開くは10件以上で確認ダイアログを経由する', async () => {
    const user = userEvent.setup()
    const manyRecords = Array.from({ length: 10 }, (_, index) => ({
      ...records[0],
      id: `docs-${index}`,
      title: `Docs ${index}`,
      url: `https://docs.example.com/${index}`,
    }))
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(manyRecords)

    render(<AnalyticsRoute />)

    expect(
      await screen.findByText(
        'Created Saved count by domain from 10 saved records.',
      ),
    ).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: 'Open all tabs in this item' }),
    )

    expect(await screen.findByText('Open all tabs?')).toBeTruthy()
    expect(analyticsRouteMocks.openUrlsMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Open' }))

    expect(
      analyticsRouteMocks.openUrlsMock.mock.calls.map(([urls]) => urls.length),
    ).toEqual([10])
  })

  it.each(['single', 'bulk'] as const)(
    '表示用 fallback 後に復旧した %s 削除では検証済みの確認設定を使う',
    async (mode) => {
      const user = userEvent.setup()
      render(<AnalyticsRoute />)
      await screen.findAllByText('Saved count by domain')
      await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
      analyticsRouteMocks.requireSettingsMock.mockResolvedValue({
        ...defaultSettings,
        confirmDeleteAll: true,
        confirmDeleteEach: true,
      })
      await user.click(
        await screen.findByRole('button', { name: deleteButtonName(mode) }),
      )
      await screen.findByText(deleteConfirmText(mode))
      expect(analyticsRouteMocks.sendMessageMock).not.toHaveBeenCalled()
    },
  )

  it.each(['single', 'bulk'] as const)(
    '設定の再読込に失敗したとき %s 削除は開始しない',
    async (mode) => {
      const user = userEvent.setup()
      render(<AnalyticsRoute />)
      await screen.findAllByText('Saved count by domain')
      await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
      analyticsRouteMocks.requireSettingsMock.mockRejectedValue(
        new Error('User settings unavailable'),
      )
      await user.click(
        await screen.findByRole('button', { name: deleteButtonName(mode) }),
      )
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalled()
      })
      expect(analyticsRouteMocks.sendMessageMock).not.toHaveBeenCalled()
      expect(analyticsRouteMocks.readUndoSnapshotMock).not.toHaveBeenCalled()
      expect(screen.getByText('Example Docs')).toBeInTheDocument()
    },
  )

  it.each(['single', 'bulk'] as const)(
    '確認ダイアログの待機中に設定が読めなくなった %s 削除を中断する',
    async (mode) => {
      const user = userEvent.setup()
      render(<AnalyticsRoute />)
      await screen.findAllByText('Saved count by domain')
      await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
      analyticsRouteMocks.requireSettingsMock
        .mockResolvedValueOnce({
          ...defaultSettings,
          confirmDeleteAll: true,
          confirmDeleteEach: true,
        })
        .mockRejectedValue(new Error('User settings invalid'))
      await user.click(
        await screen.findByRole('button', { name: deleteButtonName(mode) }),
      )
      await screen.findByText(deleteConfirmText(mode))
      await user.click(screen.getByRole('button', { name: 'Delete' }))

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalled()
      })
      expect(analyticsRouteMocks.sendMessageMock).not.toHaveBeenCalled()
      expect(analyticsRouteMocks.readUndoSnapshotMock).not.toHaveBeenCalled()
      expect(screen.getByText('Example Docs')).toBeInTheDocument()
    },
  )

  it.each(['single', 'bulk'] as const)(
    '設定読込待ちの %s 削除は連打しても削除とUndoを一度だけ実行する',
    async (mode) => {
      const user = userEvent.setup()
      render(<AnalyticsRoute />)
      await screen.findAllByText('Saved count by domain')
      await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
      let resolveSettings:
        | ((settings: typeof defaultSettings) => void)
        | undefined
      const settingsRead = new Promise<typeof defaultSettings>((resolve) => {
        resolveSettings = resolve
      })
      analyticsRouteMocks.requireSettingsMock
        .mockReturnValueOnce(settingsRead)
        .mockReturnValueOnce(settingsRead)
        .mockResolvedValue(defaultSettings)
      const deleteButton = screen.getByRole('button', {
        name: deleteButtonName(mode),
      })
      await user.click(deleteButton)
      await user.click(deleteButton)
      expect(analyticsRouteMocks.sendMessageMock).not.toHaveBeenCalled()
      await act(async () => {
        resolveSettings?.(defaultSettings)
      })
      await waitFor(() => {
        expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledOnce()
      })
      expect(toast.info).toHaveBeenCalledExactlyOnceWith(
        expect.any(String),
        expect.objectContaining({ duration: UNDO_TOAST_DURATION_MS }),
      )
    },
  )

  it.each(['single', 'bulk'] as const)(
    '設定読込待ちの %s 削除と別種の削除を同時実行しない',
    async (mode) => {
      const user = userEvent.setup()
      render(<AnalyticsRoute />)
      await screen.findAllByText('Saved count by domain')
      await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
      let resolveSettings:
        | ((settings: typeof defaultSettings) => void)
        | undefined
      const settingsRead = new Promise<typeof defaultSettings>((resolve) => {
        resolveSettings = resolve
      })
      analyticsRouteMocks.requireSettingsMock
        .mockReturnValueOnce(settingsRead)
        .mockReturnValueOnce(settingsRead)
        .mockResolvedValue(defaultSettings)
      const singleDelete = screen.getByRole('button', { name: deleteTabName })
      const bulkDelete = screen.getByRole('button', { name: deleteAllTabsName })
      await user.click(mode === 'single' ? singleDelete : bulkDelete)
      await user.click(mode === 'single' ? bulkDelete : singleDelete)
      await act(async () => {
        resolveSettings?.(defaultSettings)
      })
      await waitFor(() => {
        expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledOnce()
      })
      expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action:
            mode === 'single'
              ? 'removeUrlFromStorage'
              : 'removeUrlRecordsFromStorage',
        }),
        expect.any(Function),
      )
      expect(toast.info).toHaveBeenCalledOnce()
    },
  )

  it.each(['single', 'bulk'] as const)(
    '設定読込が失敗した %s 削除はガードを解除して再試行できる',
    async (mode) => {
      const user = userEvent.setup()
      render(<AnalyticsRoute />)
      await screen.findAllByText('Saved count by domain')
      await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
      let rejectSettings: ((error: Error) => void) | undefined
      const settingsRead = new Promise<typeof defaultSettings>(
        (_resolve, reject) => {
          rejectSettings = reject
        },
      )
      analyticsRouteMocks.requireSettingsMock
        .mockReturnValueOnce(settingsRead)
        .mockResolvedValue(defaultSettings)
      const deleteButton = screen.getByRole('button', {
        name: deleteButtonName(mode),
      })
      await user.click(deleteButton)
      await act(async () => {
        rejectSettings?.(new Error('settings unavailable'))
      })
      await waitFor(() => expect(toast.error).toHaveBeenCalledOnce())
      expect(analyticsRouteMocks.sendMessageMock).not.toHaveBeenCalled()
      await user.click(deleteButton)
      await waitFor(() => {
        expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledOnce()
      })
      expect(toast.info).toHaveBeenCalledOnce()
    },
  )

  it('confirmDeleteAll=false のときドリルダウンのすべて削除で対象URL IDを一括削除する', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadRecordsMock
      .mockResolvedValueOnce(bulkDeleteRecords)
      .mockResolvedValueOnce([records[1]])

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: deleteAllTabsName }),
    )

    await waitFor(() => {
      expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledWith(
        {
          action: 'removeUrlRecordsFromStorage',
          urlIds: ['1', '3'],
        },
        expect.any(Function),
      )
    })
    expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledTimes(1)
    expect(toast.info).toHaveBeenCalledWith(
      'You can restore 2 deleted tabs to saved data',
      expect.objectContaining({
        action: expect.objectContaining({
          label: 'Undo',
        }),
      }),
    )
    const undoOptions = vi.mocked(toast.info).mock.calls.at(-1)?.[1] as
      | { action?: { onClick?: () => Promise<void> } }
      | undefined
    await undoOptions?.action?.onClick?.()
    expect(analyticsRouteMocks.restoreDeletedUrlsMock).toHaveBeenCalledWith(
      expect.anything(),
      ['https://docs.example.com/a', 'https://docs.example.com/b'],
    )
  })

  it('confirmDeleteAll=true のときドリルダウンのすべて削除は確認ダイアログを経由する', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadSettingsMock.mockResolvedValue({
      ...defaultSettings,
      confirmDeleteAll: true,
    })
    analyticsRouteMocks.loadRecordsMock
      .mockResolvedValueOnce(bulkDeleteRecords)
      .mockResolvedValueOnce([records[1]])

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: deleteAllTabsName }),
    )

    expect(await screen.findByText('Delete all tabs?')).toBeTruthy()
    expect(analyticsRouteMocks.sendMessageMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => {
      expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledWith(
        {
          action: 'removeUrlRecordsFromStorage',
          urlIds: ['1', '3'],
        },
        expect.any(Function),
      )
    })
    expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledTimes(1)
  })

  it('一括削除確認はキャンセルできる', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadSettingsMock.mockResolvedValue({
      ...defaultSettings,
      confirmDeleteAll: true,
    })
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(bulkDeleteRecords)

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: deleteAllTabsName }),
    )

    expect(await screen.findByText('Delete all tabs?')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.queryByText('Delete all tabs?')).toBeNull()
    })
    expect(analyticsRouteMocks.sendMessageMock).not.toHaveBeenCalled()
  })

  it('confirmDeleteEach=false のとき即時削除して一覧を再読込する', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadRecordsMock
      .mockResolvedValueOnce(records)
      .mockResolvedValueOnce([records[1]])

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: 'Delete tab: Example Docs' }),
    )

    await waitFor(() => {
      expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledWith(
        {
          action: 'removeUrlFromStorage',
          url: 'https://docs.example.com/a',
        },
        expect.any(Function),
      )
    })

    await waitFor(() => {
      expect(screen.queryByText('Example Docs')).toBeNull()
    })
    expect(screen.queryByRole('link', { name: 'Open Example Docs' })).toBeNull()
    expect(
      screen.getByText('Created Saved count by domain from 1 saved records.'),
    ).toBeTruthy()
    expect(toast.info).toHaveBeenCalledWith(
      'You can restore 1 deleted tabs to saved data',
      expect.objectContaining({
        action: expect.objectContaining({
          label: 'Undo',
        }),
      }),
    )

    const undoOptions = vi.mocked(toast.info).mock.calls.at(-1)?.[1] as
      | {
          action?: {
            onClick?: () => Promise<void>
          }
        }
      | undefined
    await undoOptions?.action?.onClick?.()

    expect(analyticsRouteMocks.restoreDeletedUrlsMock).toHaveBeenCalledWith(
      await analyticsRouteMocks.readUndoSnapshotMock.mock.results[0]?.value,
      ['https://docs.example.com/a'],
    )
  })

  it('空白のみのタイトルでは削除ボタンの名前がURLへフォールバックする', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadRecordsMock.mockResolvedValueOnce([
      { ...records[0], title: '   ' },
      records[1],
    ])

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    expect(
      await screen.findByRole('button', { name: deleteTabUrlName }),
    ).toBeTruthy()
  })

  it('削除 Undo の復元失敗はトーストで通知する', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadRecordsMock
      .mockResolvedValueOnce(records)
      .mockResolvedValueOnce([records[1]])
    analyticsRouteMocks.restoreDeletedUrlsMock.mockRejectedValueOnce(
      new Error('restore failed'),
    )

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: 'Delete tab: Example Docs' }),
    )

    await waitFor(() => {
      expect(toast.info).toHaveBeenCalled()
    })

    const undoOptions = vi.mocked(toast.info).mock.calls.at(-1)?.[1] as
      | {
          action?: {
            onClick?: () => Promise<void>
          }
        }
      | undefined
    await undoOptions?.action?.onClick?.()

    expect(toast.error).toHaveBeenCalledWith('Could not restore saved data')
  })

  it('単体削除失敗時はエラートーストを表示してドリルダウンを維持する', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.sendMessageMock.mockImplementation(
      (
        message: unknown,
        callback?: (response: { error?: string; status: string }) => void,
      ) => {
        const action = (message as { action?: string })?.action
        if (action === 'removeUrlFromStorage') {
          callback?.({ error: 'background failed', status: 'error' })
          return
        }

        callback?.({ status: 'removed' })
      },
    )

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: 'Delete tab: Example Docs' }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to delete the tab')
    })

    expect(toast.info).not.toHaveBeenCalled()
    expect(screen.getByText('Example Docs')).toBeTruthy()
    expect(
      screen.getByText('Created Saved count by domain from 2 saved records.'),
    ).toBeTruthy()
  })

  it('単体削除失敗時は background error が空でも fallback エラーを扱う', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.sendMessageMock.mockImplementation(
      (message: unknown, callback?: (response: { status: string }) => void) => {
        const action = (message as { action?: string })?.action
        if (action === 'removeUrlFromStorage') {
          callback?.({ status: 'error' })
          return
        }

        callback?.({ status: 'removed' })
      },
    )

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: 'Delete tab: Example Docs' }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to delete the tab')
    })
  })

  it('一括削除失敗時はエラートーストを表示して確認ダイアログを閉じる', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadSettingsMock.mockResolvedValue({
      ...defaultSettings,
      confirmDeleteAll: true,
    })
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(bulkDeleteRecords)
    analyticsRouteMocks.sendMessageMock.mockImplementation(
      (
        message: unknown,
        callback?: (response: { error?: string; status: string }) => void,
      ) => {
        const action = (message as { action?: string })?.action
        if (action === 'removeUrlRecordsFromStorage') {
          callback?.({ error: 'background failed', status: 'error' })
          return
        }

        callback?.({ status: 'removed' })
      },
    )

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: deleteAllTabsName }),
    )

    expect(await screen.findByText('Delete all tabs?')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to delete the tabs')
    })

    await waitFor(() => {
      expect(screen.queryByText('Delete all tabs?')).toBeNull()
    })
    expect(toast.info).not.toHaveBeenCalled()
    expect(screen.getByText('Example Docs')).toBeTruthy()
    expect(screen.getByText('Example Docs B')).toBeTruthy()
  })

  it('一括削除失敗時は background error が空でも fallback エラーを扱う', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadSettingsMock.mockResolvedValue({
      ...defaultSettings,
      confirmDeleteAll: true,
    })
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(bulkDeleteRecords)
    analyticsRouteMocks.sendMessageMock.mockImplementation(
      (message: unknown, callback?: (response: { status: string }) => void) => {
        const action = (message as { action?: string })?.action
        if (action === 'removeUrlRecordsFromStorage') {
          callback?.({ status: 'error' })
          return
        }

        callback?.({ status: 'removed' })
      },
    )

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: deleteAllTabsName }),
    )
    await user.click(await screen.findByRole('button', { name: 'Delete' }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to delete the tabs')
    })
  })

  it('削除 Undo は削除前の snapshot と削除した URL を渡して復元する', async () => {
    const user = userEvent.setup()
    const undoSnapshot = {
      revision: 9,
      savedTabs: {
        categories: [],
        collections: [],
        groups: [],
        memberships: [],
        urls: [],
      },
    }
    analyticsRouteMocks.readUndoSnapshotMock.mockResolvedValue(undoSnapshot)
    analyticsRouteMocks.loadRecordsMock
      .mockResolvedValueOnce(records)
      .mockResolvedValueOnce([records[1]])

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: 'Delete tab: Example Docs' }),
    )

    await waitFor(() => {
      expect(toast.info).toHaveBeenCalled()
    })

    const undoOptions = vi.mocked(toast.info).mock.calls.at(-1)?.[1] as
      | {
          action?: {
            onClick?: () => Promise<void>
          }
        }
      | undefined
    await undoOptions?.action?.onClick?.()

    expect(analyticsRouteMocks.restoreDeletedUrlsMock).toHaveBeenCalledWith(
      undoSnapshot,
      ['https://docs.example.com/a'],
    )
  })

  it('confirmDeleteEach=true のとき確認ダイアログ経由で削除する', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadSettingsMock.mockResolvedValue({
      ...defaultSettings,
      confirmDeleteEach: true,
    })
    analyticsRouteMocks.loadRecordsMock
      .mockResolvedValueOnce(records)
      .mockResolvedValueOnce([records[1]])

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: 'Delete tab: Example Docs' }),
    )

    expect(await screen.findByText('Delete this tab?')).toBeTruthy()
    expect(analyticsRouteMocks.sendMessageMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => {
      expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledTimes(1)
    })
  })

  it('単体削除確認はキャンセルできる', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadSettingsMock.mockResolvedValue({
      ...defaultSettings,
      confirmDeleteEach: true,
    })

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: 'Delete tab: Example Docs' }),
    )

    expect(await screen.findByText('Delete this tab?')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.queryByText('Delete this tab?')).toBeNull()
    })
    expect(analyticsRouteMocks.sendMessageMock).not.toHaveBeenCalled()
  })

  it('削除中は二重送信しない', async () => {
    const user = userEvent.setup()
    let resolveRemoval: ((value: { status: string }) => void) | undefined
    analyticsRouteMocks.sendMessageMock.mockImplementation(
      (
        _message: unknown,
        callback?: (response: { status: string }) => void,
      ) => {
        resolveRemoval = callback
      },
    )

    render(<AnalyticsRoute />)

    expect((await screen.findAllByText('Saved count by domain')).length).toBe(1)
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))

    const deleteButton = await screen.findByRole('button', {
      name: 'Delete tab: Example Docs',
    })
    await user.click(deleteButton)
    await user.click(deleteButton)

    await waitFor(() => {
      expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledTimes(1)
    })

    resolveRemoval?.({ status: 'removed' })
  })
})

describe('Analytics saved views across windows', () => {
  const view = {
    id: 'other',
    name: 'Other window',
    query: getDefaultAnalyticsQuery(),
    createdAt: 1,
    updatedAt: 1,
  }

  it('submits only the new ID and refreshes the committed list', async () => {
    analyticsRouteMocks.loadViewsMock.mockResolvedValue([view])
    const user = userEvent.setup()
    render(<AnalyticsRoute />)
    await screen.findByRole('button', { name: view.name })
    await user.type(screen.getByLabelText('View name'), 'Local')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(analyticsRouteMocks.saveViewsMock).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ name: 'Local' }),
    ])
    expect(analyticsRouteMocks.loadViewsMock).toHaveBeenCalledTimes(2)
  })

  it('retains input and the committed view after failed writes', async () => {
    analyticsRouteMocks.loadViewsMock.mockResolvedValue([view])
    analyticsRouteMocks.saveViewsMock.mockRejectedValueOnce(
      new Error('revision conflict'),
    )
    analyticsRouteMocks.deleteViewMock.mockRejectedValueOnce(
      new Error('revision conflict'),
    )
    const user = userEvent.setup()
    render(<AnalyticsRoute />)
    await screen.findByRole('button', { name: view.name })
    const input = screen.getByLabelText('View name')
    await user.type(input, 'Local')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(toast.error).toHaveBeenCalledWith('Unable to update saved views')
    expect(input).toHaveValue('Local')
    expect(screen.queryByRole('button', { name: 'Local' })).toBeNull()
    await user.click(
      screen.getByRole('button', { name: 'Delete Other window' }),
    )
    expect(toast.error).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: view.name })).toBeInTheDocument()
  })

  it('does not overwrite a focus refresh with an older pending read', async () => {
    const pending = Promise.withResolvers<SavedAnalyticsView[]>()
    analyticsRouteMocks.loadViewsMock
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue([view])
    const { unmount } = render(<AnalyticsRoute />)
    window.dispatchEvent(new Event('focus'))
    await screen.findByRole('button', { name: view.name })
    await act(async () => {
      pending.resolve([])
    })
    expect(screen.getByRole('button', { name: view.name })).toBeInTheDocument()
    unmount()
    window.dispatchEvent(new Event('focus'))
    expect(analyticsRouteMocks.loadViewsMock).toHaveBeenCalledTimes(2)
  })

  it('reports failed reads and never substitutes the empty-library sample', async () => {
    analyticsRouteMocks.loadRecordsMock.mockRejectedValueOnce(
      new Error('unavailable'),
    )
    analyticsRouteMocks.loadViewsMock.mockRejectedValueOnce(
      new Error('unavailable'),
    )
    render(<AnalyticsRoute />)
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledTimes(2)
    })
    expect(screen.queryByTestId('analytics-ghost-preview')).toBeNull()
  })
})

describe('ドリルダウンのすべて開くと「新しいウィンドウで開く」設定 (#1342)', () => {
  const openDrilldown = async () => {
    const user = userEvent.setup()
    render(<AnalyticsRoute />)
    await screen.findAllByText('Saved count by domain')
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    const openAll = await screen.findByRole('button', {
      name: 'Open all tabs in this item',
    })
    return { openAll, user }
  }

  it('設定がオンなら、1 つの新しいウィンドウでまとめて開く', async () => {
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue([
      records[0],
      { ...records[0], id: 'docs-2', url: 'https://docs.example.com/2' },
    ])
    analyticsRouteMocks.loadSettingsMock.mockResolvedValue({
      ...defaultSettings,
      openAllInNewWindow: true,
    })
    const { openAll, user } = await openDrilldown()

    await user.click(openAll)

    expect(
      analyticsRouteMocks.openUrlsMock.mock.calls.map(([urls, options]) => [
        urls.toSorted((left, right) => left.localeCompare(right)),
        options.openInNewWindow,
      ]),
    ).toEqual([
      [['https://docs.example.com/2', 'https://docs.example.com/a'], true],
    ])
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('画面を開いた後に設定を変えても、押した時点の設定に従う', async () => {
    const { openAll, user } = await openDrilldown()
    analyticsRouteMocks.requireSettingsMock.mockResolvedValue({
      ...defaultSettings,
      openAllInNewWindow: true,
      openUrlInBackground: false,
    })

    await user.click(openAll)

    expect(analyticsRouteMocks.openUrlsMock).toHaveBeenCalledExactlyOnceWith(
      ['https://docs.example.com/a'],
      expect.objectContaining({
        openInBackground: false,
        openInNewWindow: true,
      }),
    )
  })

  it('開き終わる前にもう一度押しても、ウィンドウを 2 つ作らない', async () => {
    analyticsRouteMocks.loadSettingsMock.mockResolvedValue({
      ...defaultSettings,
      openAllInNewWindow: true,
    })
    const pending = Promise.withResolvers<OpeningResult>()
    analyticsRouteMocks.openUrlsMock.mockReturnValue(pending.promise)
    const { openAll, user } = await openDrilldown()

    await user.click(openAll)
    await user.click(openAll)
    expect(analyticsRouteMocks.openUrlsMock).toHaveBeenCalledOnce()

    await act(async () => {
      pending.resolve(openedAll())
      await pending.promise
    })
    await user.click(openAll)
    expect(analyticsRouteMocks.openUrlsMock).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['一部を開けない', async () => ({ hasFailure: true, openedUrls: [] })],
    [
      'ウィンドウを作れない',
      async () => {
        throw new Error('no window')
      },
    ],
  ])('%sときは、失敗を通知する', async (_name, open) => {
    analyticsRouteMocks.loadSettingsMock.mockResolvedValue({
      ...defaultSettings,
      openAllInNewWindow: true,
    })
    analyticsRouteMocks.openUrlsMock.mockImplementation(open)
    const { openAll, user } = await openDrilldown()

    await user.click(openAll)

    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      'Some URLs could not be opened. They remain saved.',
    )
  })

  it('設定を読めないときは、既定の開き方にする', async () => {
    const { openAll, user } = await openDrilldown()
    analyticsRouteMocks.requireSettingsMock.mockRejectedValue(
      new Error('User settings unavailable'),
    )

    await user.click(openAll)

    expect(analyticsRouteMocks.openUrlsMock).toHaveBeenCalledExactlyOnceWith(
      ['https://docs.example.com/a'],
      expect.objectContaining({
        openInBackground: true,
        openInNewWindow: false,
      }),
    )
  })
})

describe('ドリルダウンのすべて開くの段階実行 (#1279)', () => {
  const recordsOf = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...records[0],
      id: `docs-${index}`,
      url: `https://docs.example.com/${index}`,
    }))

  const startOpenAll = async (count: number) => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(recordsOf(count))
    render(<AnalyticsRoute />)
    await screen.findAllByText('Saved count by domain')
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    const openAll = await screen.findByRole('button', {
      name: 'Open all tabs in this item',
    })
    await user.click(openAll)
    return { openAll, user }
  }

  const confirmOpen = async (user: ReturnType<typeof userEvent.setup>) =>
    user.click(await screen.findByRole('button', { name: 'Open' }))

  it.each([
    [
      'en' as const,
      'Open 12 tabs for "docs.example.com". Continue?',
      'Open all tabs in this item',
    ],
    [
      'ja' as const,
      '「docs.example.com」のタブ12件を開きます。続行しますか？',
      'この項目のタブをすべて開く',
    ],
  ])('%s の確認文は実際の件数を表示する', async (language, text, name) => {
    const user = userEvent.setup()
    analyticsRouteMocks.language = language
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(recordsOf(12))
    render(<AnalyticsRoute />)
    await user.click(
      await screen.findByRole('button', { name: 'emit-chart-click' }),
    )

    await user.click(await screen.findByRole('button', { name }))

    expect(await screen.findByRole('alertdialog')).toHaveTextContent(text)
  })

  it('開き終わるまで中止の操作を出し、押すと中止を伝える', async () => {
    const pending = Promise.withResolvers<OpeningResult>()
    analyticsRouteMocks.openUrlsMock.mockReturnValue(pending.promise)
    const { user } = await startOpenAll(10)
    await confirmOpen(user)

    await waitFor(() => {
      expect(analyticsRouteMocks.openUrlsMock).toHaveBeenCalledOnce()
    })
    expect(toast.loading).toHaveBeenCalledExactlyOnceWith('Opening 10 URLs…', {
      cancel: { label: 'Cancel', onClick: expect.any(Function) },
    })
    const signal = analyticsRouteMocks.openUrlsMock.mock.calls[0]?.[1].signal
    expect(signal?.aborted).toBe(false)
    const toastOptions = vi.mocked(toast.loading).mock
      .calls[0]?.[1] as unknown as { cancel: { onClick: () => void } }
    toastOptions.cancel.onClick()
    expect(signal?.aborted).toBe(true)
    expect(toast.dismiss).not.toHaveBeenCalled()

    await act(async () => {
      pending.resolve(openedAll())
      await pending.promise
    })
    await waitFor(() => {
      expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith('running-toast')
    })
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('開く処理が失敗しても、中止の通知を閉じて失敗を伝える', async () => {
    analyticsRouteMocks.openUrlsMock.mockRejectedValue(new Error('no window'))
    const { user } = await startOpenAll(10)
    await confirmOpen(user)

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        'Some URLs could not be opened. They remain saved.',
      )
    })
    expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith('running-toast')
  })

  it('確認の要らない件数では中止の通知を出さない', async () => {
    await startOpenAll(9)

    await waitFor(() => {
      expect(analyticsRouteMocks.openUrlsMock).toHaveBeenCalledOnce()
    })
    expect(toast.loading).not.toHaveBeenCalled()
    expect(toast.dismiss).not.toHaveBeenCalled()
  })

  it('開いている途中の別の項目は、終わってから順番に開く', async () => {
    const first = Promise.withResolvers<OpeningResult>()
    analyticsRouteMocks.openUrlsMock.mockReturnValueOnce(first.promise)
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue([
      records[0],
      {
        ...records[0],
        id: 'other-1',
        domain: 'other.example.com',
        url: 'https://other.example.com/1',
      },
    ])
    const user = userEvent.setup()
    render(<AnalyticsRoute />)
    await screen.findAllByText('Saved count by domain')
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    await user.click(
      await screen.findByRole('button', { name: 'Open all tabs in this item' }),
    )
    await user.click(screen.getByRole('button', { name: 'emit-other-click' }))
    await user.click(
      screen.getByRole('button', { name: 'Open all tabs in this item' }),
    )
    expect(analyticsRouteMocks.openUrlsMock).toHaveBeenCalledOnce()

    await act(async () => {
      first.resolve(openedAll())
      await first.promise
    })

    await waitFor(() => {
      expect(
        analyticsRouteMocks.openUrlsMock.mock.calls.map(([urls]) => urls),
      ).toEqual([
        ['https://docs.example.com/a'],
        ['https://other.example.com/1'],
      ])
    })
  })
})

describe('ドリルダウンのすべて開くと「開いたら削除」設定 (#1279)', () => {
  const urlOf = (id: string) => `https://docs.example.com/${id}`
  const recordsOf = (ids: readonly string[]) =>
    ids.map((id) => ({ ...records[0], id, title: id, url: urlOf(id) }))

  const openAllWith = async ({
    favorites = [],
    ids = ['a', 'b'],
    settings = {},
  }: {
    favorites?: readonly string[]
    ids?: readonly string[]
    settings?: Partial<typeof defaultSettings>
  } = {}) => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(recordsOf(ids))
    analyticsRouteMocks.loadSettingsMock.mockResolvedValue({
      ...defaultSettings,
      removeTabAfterOpen: true,
      ...settings,
    })
    analyticsRouteMocks.readUndoSnapshotMock.mockResolvedValue({
      revision: 1,
      savedTabs: {
        categories: [],
        collections: [],
        groups: [],
        memberships: [],
        urls: ids.map((id) => ({
          id,
          isFavorite: favorites.includes(id),
          url: urlOf(id),
        })),
      },
    })
    render(<AnalyticsRoute />)
    await user.click(
      await screen.findByRole('button', { name: 'emit-chart-click' }),
    )
    const click = async () =>
      user.click(
        await screen.findByRole('button', {
          name: 'Open all tabs in this item',
        }),
      )
    return { click, user }
  }

  const removedIds = () =>
    analyticsRouteMocks.sendMessageMock.mock.calls.map(
      ([message]) => message as unknown,
    )

  it('開けた URL だけを削除し、開けなかった URL は残して、元に戻せる', async () => {
    const { click } = await openAllWith()
    analyticsRouteMocks.openUrlsMock.mockResolvedValue({
      hasFailure: true,
      openedUrls: [urlOf('a')],
    })
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(recordsOf(['b']))

    await click()

    await waitFor(() => {
      expect(toast.info).toHaveBeenCalledExactlyOnceWith(
        'Removed 1 opened tab from saved data',
        expect.anything(),
      )
    })
    expect(removedIds()).toEqual([
      { action: 'removeUrlRecordsFromStorage', urlIds: ['a'] },
    ])
    const panel = screen.getByTestId('analytics-drilldown-panel')
    expect(panel).toHaveTextContent('/ 1 items')
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        'Some URLs could not be opened. They remain saved.',
      )
    })

    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(recordsOf(['a', 'b']))
    const undoOptions = vi.mocked(toast.info).mock.calls[0]?.[1] as unknown as {
      action: { onClick: () => Promise<void> }
    }
    await act(async () => undoOptions.action.onClick())
    expect(
      analyticsRouteMocks.restoreDeletedUrlsMock,
    ).toHaveBeenCalledExactlyOnceWith(expect.anything(), [urlOf('a')])
    expect(panel).toHaveTextContent('/ 2 items')
  })

  it('途中で止めたら、開いた分だけを削除する', async () => {
    const { click, user } = await openAllWith({
      ids: Array.from({ length: 10 }, (_, index) => `tab-${index}`),
    })
    analyticsRouteMocks.openUrlsMock.mockResolvedValue(
      openedAll(['tab-0', 'tab-1'].map(urlOf)),
    )

    await click()
    await user.click(await screen.findByRole('button', { name: 'Open' }))

    await waitFor(() => {
      expect(toast.info).toHaveBeenCalledExactlyOnceWith(
        'Removed 2 opened tabs from saved data',
        expect.anything(),
      )
    })
    expect(removedIds()).toEqual([
      { action: 'removeUrlRecordsFromStorage', urlIds: ['tab-0', 'tab-1'] },
    ])
    expect(toast.error).not.toHaveBeenCalled()
  })

  it.each([
    [true, ['b']],
    [false, ['a', 'b']],
  ])(
    'お気に入りの保護が %s なら、%j を削除する',
    async (protectFavoriteFromAutoRemoval, urlIds) => {
      const { click } = await openAllWith({
        favorites: ['a'],
        settings: { protectFavoriteFromAutoRemoval },
      })

      await click()

      await waitFor(() => {
        expect(removedIds()).toEqual([
          { action: 'removeUrlRecordsFromStorage', urlIds },
        ])
      })
    },
  )

  it('開いた URL がすべて保護されたお気に入りなら、何も削除しない', async () => {
    const { click } = await openAllWith({
      favorites: ['a', 'b'],
      settings: { protectFavoriteFromAutoRemoval: true },
    })

    await click()

    await waitFor(() => {
      expect(analyticsRouteMocks.readUndoSnapshotMock).toHaveBeenCalledOnce()
    })
    expect(removedIds()).toEqual([])
    expect(toast.info).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it.each(['設定がオフ', '設定を読めない'])(
    '%sなら、開くだけで削除しない',
    async (reason) => {
      const { click } = await openAllWith({
        settings: { removeTabAfterOpen: false },
      })
      if (reason === '設定を読めない') {
        analyticsRouteMocks.requireSettingsMock.mockRejectedValue(
          new Error('User settings unavailable'),
        )
      }

      await click()

      await waitFor(() => {
        expect(analyticsRouteMocks.openUrlsMock).toHaveBeenCalledOnce()
      })
      expect(analyticsRouteMocks.readUndoSnapshotMock).not.toHaveBeenCalled()
      expect(removedIds()).toEqual([])
      expect(toast.info).not.toHaveBeenCalled()
    },
  )

  it('削除に失敗したら、開けなかった場合とは別の通知を出す', async () => {
    const { click } = await openAllWith()
    analyticsRouteMocks.sendMessageMock.mockImplementation(
      (_message: unknown, callback?: (response: { error: string }) => void) => {
        callback?.({ error: 'quota' })
      },
    )

    await click()

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        'URLs were opened, but saved data or the list could not be updated. Reload before continuing.',
      )
    })
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('開いている間に分析条件を変えたら、変えた後の条件で一覧を作り直す', async () => {
    const pending = Promise.withResolvers<OpeningResult>()
    const view: SavedAnalyticsView = {
      ...membershipView,
      name: 'Work only',
      query: {
        ...getDefaultAnalyticsQuery(),
        filters: {
          ...getDefaultAnalyticsQuery().filters,
          includedParentCategories: ['Work'],
        },
        groupBy: 'domain',
      },
    }
    analyticsRouteMocks.loadViewsMock.mockResolvedValue([view])
    const { click, user } = await openAllWith({ ids: ['a'] })
    analyticsRouteMocks.openUrlsMock.mockReturnValue(pending.promise)
    await click()
    await user.click(screen.getByRole('button', { name: view.name }))
    await user.click(screen.getByRole('button', { name: 'emit-chart-click' }))
    const [inside, outside] = recordsOf(['inside', 'outside'])
    assert.isDefined(inside)
    assert.isDefined(outside)
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue([
      { ...inside, parentCategories: ['Work'] },
      { ...outside, parentCategories: [] },
    ])

    await act(async () => {
      pending.resolve(openedAll([urlOf('a')]))
      await pending.promise
    })

    await waitFor(() => {
      expect(toast.info).toHaveBeenCalledOnce()
    })
    const panel = screen.getByTestId('analytics-drilldown-panel')
    expect(within(panel).getByText('inside')).toBeInTheDocument()
    expect(within(panel).queryByText('outside')).toBeNull()
  })
})

describe('AnalyticsRoute の内訳は URL ごとに1件 (#1319)', () => {
  it('複数のコレクションに入る URL は内訳で1行にまとめる', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(membershipRecords)

    const panel = await openMembershipDrilldown(user)

    expect(within(panel).getAllByText('Example Docs')).toHaveLength(1)
    expect(panel).toHaveTextContent('/ 1 items')
    expect(within(panel).getByText('Work')).toBeInTheDocument()
    expect(within(panel).getByText('Research')).toBeInTheDocument()
  })

  it('複数のコレクションに入る URL はすべて開くで1回だけ開く', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(membershipRecords)
    await openMembershipDrilldown(user)

    await user.click(
      screen.getByRole('button', { name: 'Open all tabs in this item' }),
    )

    await waitFor(() => {
      expect(analyticsRouteMocks.openUrlsMock).toHaveBeenCalledExactlyOnceWith(
        ['https://docs.example.com/a'],
        expect.anything(),
      )
    })
  })

  it('重複した所属は一括で開く確認の件数に数えない', async () => {
    const user = userEvent.setup()
    const manyRecords = Array.from({ length: 5 }, (_, index) =>
      membershipRecords.map((record) => ({
        ...record,
        eventId: `${record.eventId}-${index}`,
        id: `docs-${index}`,
        url: `https://docs.example.com/${index}`,
      })),
    ).flat()
    analyticsRouteMocks.loadRecordsMock.mockResolvedValue(manyRecords)
    await openMembershipDrilldown(user)

    await user.click(
      screen.getByRole('button', { name: 'Open all tabs in this item' }),
    )

    await waitFor(() => {
      expect(
        analyticsRouteMocks.openUrlsMock.mock.calls.map(
          ([urls]) => urls.length,
        ),
      ).toEqual([5])
    })
    expect(screen.queryByText('Open all tabs?')).toBeNull()
  })

  it('複数のコレクションに入る URL の一括削除は実際に消える件数を通知する', async () => {
    const user = userEvent.setup()
    analyticsRouteMocks.loadRecordsMock
      .mockResolvedValueOnce(membershipRecords)
      .mockResolvedValueOnce([])
    await openMembershipDrilldown(user)

    await user.click(screen.getByRole('button', { name: deleteAllTabsName }))

    await waitFor(() => {
      expect(toast.info).toHaveBeenCalledWith(
        'You can restore 1 deleted tabs to saved data',
        expect.anything(),
      )
    })
    expect(analyticsRouteMocks.sendMessageMock).toHaveBeenCalledExactlyOnceWith(
      { action: 'removeUrlRecordsFromStorage', urlIds: ['1'] },
      expect.any(Function),
    )

    analyticsRouteMocks.loadRecordsMock.mockResolvedValueOnce(membershipRecords)
    const undoOptions = vi.mocked(toast.info).mock.calls.at(-1)?.[1] as
      | { action?: { onClick?: () => Promise<void> } }
      | undefined
    await act(async () => {
      await undoOptions?.action?.onClick?.()
    })

    expect(analyticsRouteMocks.restoreDeletedUrlsMock).toHaveBeenCalledWith(
      expect.anything(),
      ['https://docs.example.com/a'],
    )
    // 元に戻した後の内訳も、1行のまま。
    const panel = screen.getByTestId('analytics-drilldown-panel')
    expect(within(panel).getAllByText('Example Docs')).toHaveLength(1)
    expect(panel).toHaveTextContent('/ 1 items')
  })
})
