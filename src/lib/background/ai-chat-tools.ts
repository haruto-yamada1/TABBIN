/* eslint-disable typescript/require-await -- AI SDK tool() の execute シグネチャは async を要求するが、本ファイルでは同期値を返すだけ */
import { tool } from 'ai'
import { z } from 'zod'

import type { SavedTabsAnalyticsRecord } from '@/app/composition/backgroundSavedTabsDataPlaneTypes'
import { savedTabsOrganizationProposalSchema } from '@/contexts/saved-tabs/public-api'
import type {
  SavedTabsOrganizationCatalogDto,
  SavedTabsOrganizationProposal,
} from '@/contexts/saved-tabs/public-api'
import { inferUserInterests } from '@/features/ai-chat/lib/inferInterests'
import {
  DEFAULT_SAVED_URL_PAGE,
  DEFAULT_SAVED_URL_PAGE_SIZE,
  MAX_SAVED_URL_PAGE_SIZE,
  findSavedUrlsAddedInMonthPage,
  listSavedUrlPage,
  paginateValues,
  searchSavedUrlsPage,
} from '@/features/ai-chat/lib/savedUrlQuery'
import type {
  AiSavedUrlPage,
  AiSavedUrlRecord,
  AiSavedUrlToolItem,
} from '@/features/ai-chat/types'
import {
  generateAnalyticsResult,
  getDefaultAnalyticsQuery,
  normalizeAnalyticsQuery,
} from '@/features/analytics/lib/analytics'
import { getAiChatToolDescription } from '@/features/i18n/lib/aiChatTools'
import { getMessage } from '@/features/i18n/lib/language'
import type { AppLanguage } from '@/features/i18n/messages'

const paginationSchema = z.object({
  page: z.number().int().min(1).default(DEFAULT_SAVED_URL_PAGE),
  pageSize: z
    .number()
    .int()
    .min(1)
    .max(MAX_SAVED_URL_PAGE_SIZE)
    .default(DEFAULT_SAVED_URL_PAGE_SIZE),
  sortDirection: z.enum(['desc', 'asc']).default('desc'),
})

// Ollama's ToolFunctionParameters retains root type/properties/required;
// a root oneOf loses the parameters. Keep variant validation at execute.
const [moveProposal, categoryProposal, deleteProposal, createProposal] =
  savedTabsOrganizationProposalSchema.options
const organizationToolInputSchema = z.strictObject({
  kind: z
    .enum([
      moveProposal.shape.kind.value,
      categoryProposal.shape.kind.value,
      deleteProposal.shape.kind.value,
      createProposal.shape.kind.value,
    ])
    .describe(
      'move_urls requires urlIds, sourceProjectId, targetProjectId; set_category requires urlIds, projectId, categoryId (null clears); delete_urls requires urlIds; create_project requires name. Omit unrelated fields.',
    ),
  urlIds: moveProposal.shape.urlIds.optional(),
  sourceProjectId: moveProposal.shape.sourceProjectId.optional(),
  targetProjectId: moveProposal.shape.targetProjectId.optional(),
  projectId: categoryProposal.shape.projectId.optional(),
  categoryId: categoryProposal.shape.categoryId.optional(),
  name: createProposal.shape.name.optional(),
})

const TOOL_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  day: '2-digit',
  hour: '2-digit',
  hour12: false,
  minute: '2-digit',
  month: '2-digit',
  second: '2-digit',
  year: 'numeric',
})

const mapRecordForToolOutput = (
  record: AiSavedUrlRecord,
): AiSavedUrlToolItem => ({
  domain: record.domain,
  id: record.id,
  parentCategories: record.parentCategories,
  savedAt: record.savedAt,
  savedInProjects: record.savedInProjects,
  title: record.title,
  url: record.url,
})

const mapPageForToolOutput = (
  page: AiSavedUrlPage<AiSavedUrlRecord>,
): AiSavedUrlPage<AiSavedUrlToolItem> => ({
  ...page,
  items: page.items.map(mapRecordForToolOutput),
})

const createCurrentDateTimeOutput = (now = new Date()) => {
  const parts = Object.fromEntries(
    TOOL_DATE_TIME_FORMATTER.formatToParts(now).reduce<[string, string][]>(
      (items, part) => {
        if (part.type !== 'literal') {
          items.push([part.type, part.value])
        }
        return items
      },
      [],
    ),
  )

  const { year, month, day, hour, minute, second } = parts
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined
  ) {
    throw new Error('Date formatter did not provide all date and time parts')
  }
  const localDate = `${year}-${month}-${day}`
  const localTime = `${hour}:${minute}:${second}`

  return {
    iso8601: now.toISOString(),
    localDate,
    localDateTime: `${localDate} ${localTime}`,
    localTime,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    unixMs: now.getTime(),
  }
}

const createAnalyticsMessages = (language: AppLanguage) => ({
  chartDailySavedTrend: getMessage(language, 'analytics.chart.dailySavedTrend'),
  chartDescriptionAggregated: getMessage(
    language,
    'analytics.chart.descriptionAggregated',
  ),
  chartDescriptionCompareMode: getMessage(
    language,
    'analytics.chart.descriptionCompareMode',
  ),
  chartMonthlySavedTrend: getMessage(
    language,
    'analytics.chart.monthlySavedTrend',
  ),
  chartSavedCountByDomain: getMessage(
    language,
    'analytics.chart.savedCountByDomain',
  ),
  chartSavedCountByParentCategory: getMessage(
    language,
    'analytics.chart.savedCountByParentCategory',
  ),
  chartSavedCountByProject: getMessage(
    language,
    'analytics.chart.savedCountByProject',
  ),
  chartSavedCountByProjectCategory: getMessage(
    language,
    'analytics.chart.savedCountByProjectCategory',
  ),
  chartSavedCountBySubCategory: getMessage(
    language,
    'analytics.chart.savedCountBySubCategory',
  ),
  chartSeriesCustomMode: getMessage(
    language,
    'analytics.chart.seriesCustomMode',
  ),
  chartSeriesDomainMode: getMessage(
    language,
    'analytics.chart.seriesDomainMode',
  ),
  chartSeriesSavedCount: getMessage(
    language,
    'analytics.chart.seriesSavedCount',
  ),
  chartSeriesShare: getMessage(language, 'analytics.chart.seriesShare'),
  chartSummary: getMessage(language, 'analytics.summary'),
  chartWeeklySavedTrend: getMessage(
    language,
    'analytics.chart.weeklySavedTrend',
  ),
  uncategorizedLabel: getMessage(language, 'analytics.uncategorized'),
})

const MIN_MONTH = 1
const MAX_MONTH = 12
const MAX_ANALYTICS_LIMIT = 20
const DEFAULT_ANALYTICS_LIMIT = 8

const validateOrganizationProposal = (
  proposal: SavedTabsOrganizationProposal,
  records: readonly AiSavedUrlRecord[],
  catalog: SavedTabsOrganizationCatalogDto,
): void => {
  if (proposal.kind === 'create_project') {
    const name = proposal.name.toLowerCase()
    if (
      catalog.projects.some(
        (project) => project.name.trim().toLowerCase() === name,
      )
    ) {
      throw new Error('A project with this name already exists')
    }
    return
  }

  const knownUrlIds = new Set(records.map((record) => record.id))
  const selectedUrlIds = new Set(proposal.urlIds)
  if (proposal.urlIds.some((urlId) => !knownUrlIds.has(urlId))) {
    throw new Error('The proposal contains an unknown saved URL ID')
  }
  if (proposal.kind === 'delete_urls') {
    return
  }

  const projectId =
    proposal.kind === 'move_urls'
      ? proposal.sourceProjectId
      : proposal.projectId
  const project = catalog.projects.find((item) => item.id === projectId)
  if (!project) {
    throw new Error('The proposal contains an unknown project ID')
  }

  if (proposal.kind === 'move_urls') {
    if (proposal.sourceProjectId === proposal.targetProjectId) {
      throw new Error('The source and target project must be different')
    }
    if (
      !catalog.projects.some((item) => item.id === proposal.targetProjectId)
    ) {
      throw new Error('The proposal contains an unknown target project ID')
    }
    if (
      catalog.memberships.some(
        (membership) =>
          membership.projectId === proposal.targetProjectId &&
          selectedUrlIds.has(membership.urlId),
      )
    ) {
      throw new Error('The target project already contains a selected URL')
    }
  } else if (
    proposal.categoryId !== null &&
    !project.categories.some((category) => category.id === proposal.categoryId)
  ) {
    throw new Error('The category does not belong to the selected project')
  }

  const memberUrlIds = new Set(
    catalog.memberships
      .filter((membership) => membership.projectId === projectId)
      .map((membership) => membership.urlId),
  )
  if (proposal.urlIds.some((urlId) => !memberUrlIds.has(urlId))) {
    throw new Error('The saved URL does not belong to the selected project')
  }
}

/** ツール呼び出しの開始通知。`toolName` は `getAiChatToolDefinitions` のキー。 */
type AiChatToolCallStart = {
  input: unknown
  toolCallId: string
  toolName: string
}

// eslint-disable-next-line eslint/max-params -- ツール生成の入力は位置引数で固定されており、開始フックは5番目の引数として追加する
const createAiChatTools = (
  records: AiSavedUrlRecord[],
  language: AppLanguage = 'ja',
  analyticsRecords: readonly SavedTabsAnalyticsRecord[] = [],
  organizationCatalog: SavedTabsOrganizationCatalogDto = {
    memberships: [],
    projects: [],
    revision: 0,
  },
  // ツール呼び出しの開始時に呼ばれる。background 側で実行中のトレースを
  // Panel へ届け、ステップ完了を待たずに進捗表示するためのフック。
  onToolCallStart?: (toolCall: AiChatToolCallStart) => void,
) => ({
  findUrlsByMonth: tool({
    description: getAiChatToolDescription(language, 'findUrlsByMonth'),
    inputSchema: paginationSchema.extend({
      year: z.number().int(),
      month: z.number().int().min(MIN_MONTH).max(MAX_MONTH),
    }),

    execute: async (input) =>
      mapPageForToolOutput(findSavedUrlsAddedInMonthPage(records, input)),
    onInputAvailable: ({ input, toolCallId }) => {
      onToolCallStart?.({ input, toolCallId, toolName: 'findUrlsByMonth' })
    },
  }),
  generateSavedTabsAnalytics: tool({
    description: getAiChatToolDescription(
      language,
      'generateSavedTabsAnalytics',
    ),
    inputSchema: z.object({
      chartType: z.enum(['area', 'bar', 'line', 'pie', 'radar']).default('bar'),
      collectionType: z.enum(['all', 'custom', 'domain']).optional(),
      compareBy: z.enum(['mode', 'none']).default('none'),
      customDateRange: z
        .object({
          from: z.string().optional(),
          to: z.string().optional(),
        })
        .optional(),
      filters: z
        .object({
          excludedDomains: z.array(z.string()).default([]),
          excludedParentCategories: z.array(z.string()).default([]),
          excludedProjectCategories: z.array(z.string()).default([]),
          excludedProjects: z.array(z.string()).default([]),
          excludedSubCategories: z.array(z.string()).default([]),
          includedDomains: z.array(z.string()).default([]),
          includedParentCategories: z.array(z.string()).default([]),
          includedProjectCategories: z.array(z.string()).default([]),
          includedProjects: z.array(z.string()).default([]),
          includedSubCategories: z.array(z.string()).default([]),
        })
        .default(getDefaultAnalyticsQuery().filters),
      groupBy: z
        .enum([
          'domain',
          'parentCategory',
          'project',
          'projectCategory',
          'subCategory',
          'time',
          'timeRecent',
          'timeTop',
        ])
        .default('domain'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(MAX_ANALYTICS_LIMIT)
        .default(DEFAULT_ANALYTICS_LIMIT),
      metric: z
        .enum(['first-saved', 'last-saved', 'membership-added'])
        .optional(),
      mode: z.enum(['both', 'custom', 'domain']).default('both'),
      normalize: z.boolean().default(false),
      sort: z
        .enum(['label-asc', 'label-desc', 'value-asc', 'value-desc'])
        .default('value-desc'),
      stacked: z.boolean().default(false),
      timeBucket: z.enum(['day', 'month', 'week']).default('day'),
      timeRange: z
        .enum(['30d', '365d', '7d', '90d', 'all', 'custom'])
        .default('all'),
      title: z.string().trim().optional(),
    }),

    execute: async (input) => {
      const { collectionType, customDateRange, metric, title, ...required } =
        input
      const normalizedInput: Parameters<typeof normalizeAnalyticsQuery>[0] = {
        ...required,
        ...(collectionType !== undefined ? { collectionType } : {}),
        ...(customDateRange !== undefined
          ? {
              customDateRange: {
                ...(customDateRange.from !== undefined
                  ? { from: customDateRange.from }
                  : {}),
                ...(customDateRange.to !== undefined
                  ? { to: customDateRange.to }
                  : {}),
              },
            }
          : {}),
        ...(metric !== undefined ? { metric } : {}),
        ...(title !== undefined ? { title } : {}),
      }
      return generateAnalyticsResult(
        analyticsRecords.length > 0 ? [...analyticsRecords] : records,
        normalizeAnalyticsQuery(normalizedInput),
        {
          messages: createAnalyticsMessages(language),
        },
      )
    },
    onInputAvailable: ({ input, toolCallId }) => {
      onToolCallStart?.({
        input,
        toolCallId,
        toolName: 'generateSavedTabsAnalytics',
      })
    },
  }),
  getCurrentDateTime: tool({
    description: getAiChatToolDescription(language, 'getCurrentDateTime'),
    inputSchema: z.object({}),

    execute: async () => createCurrentDateTimeOutput(),
    onInputAvailable: ({ input, toolCallId }) => {
      onToolCallStart?.({ input, toolCallId, toolName: 'getCurrentDateTime' })
    },
  }),

  inferUserInterests: tool({
    description: getAiChatToolDescription(language, 'inferUserInterests'),
    inputSchema: z.object({}),

    execute: async () => inferUserInterests(records, language),
    onInputAvailable: ({ input, toolCallId }) => {
      onToolCallStart?.({ input, toolCallId, toolName: 'inferUserInterests' })
    },
  }),
  listOrganizationTargets: tool({
    description: getAiChatToolDescription(language, 'listOrganizationTargets'),
    inputSchema: paginationSchema
      .pick({ page: true, pageSize: true })
      .extend({
        projectId: categoryProposal.shape.projectId.optional(),
        urlIds: moveProposal.shape.urlIds.optional(),
      })
      .strict(),

    execute: async (input) => {
      const selectedIds =
        input.urlIds === undefined ? undefined : new Set(input.urlIds)
      const memberships = organizationCatalog.memberships.filter(
        (membership) =>
          (input.projectId === undefined ||
            membership.projectId === input.projectId) &&
          (selectedIds === undefined || selectedIds.has(membership.urlId)),
      )
      const { items, ...metadata } = paginateValues(memberships, input)
      return {
        ...metadata,
        memberships: structuredClone(items),
        projects: structuredClone(organizationCatalog.projects),
      }
    },
    onInputAvailable: ({ input, toolCallId }) => {
      onToolCallStart?.({
        input,
        toolCallId,
        toolName: 'listOrganizationTargets',
      })
    },
  }),
  listSavedUrls: tool({
    description: getAiChatToolDescription(language, 'listSavedUrls'),
    inputSchema: paginationSchema,

    execute: async (input) =>
      mapPageForToolOutput(listSavedUrlPage(records, input)),
    onInputAvailable: ({ input, toolCallId }) => {
      onToolCallStart?.({ input, toolCallId, toolName: 'listSavedUrls' })
    },
  }),

  proposeSavedTabsAction: tool({
    description: getAiChatToolDescription(language, 'proposeSavedTabsAction'),
    inputSchema: organizationToolInputSchema,

    execute: async (input) => {
      const proposal = savedTabsOrganizationProposalSchema.parse(input)
      validateOrganizationProposal(proposal, records, organizationCatalog)
      return { proposal }
    },
    onInputAvailable: ({ input, toolCallId }) => {
      onToolCallStart?.({
        input,
        toolCallId,
        toolName: 'proposeSavedTabsAction',
      })
    },
  }),

  searchSavedUrls: tool({
    description: getAiChatToolDescription(language, 'searchSavedUrls'),
    inputSchema: paginationSchema.extend({
      query: z.string().min(1),
    }),

    execute: async (input) =>
      mapPageForToolOutput(searchSavedUrlsPage(records, input)),
    onInputAvailable: ({ input, toolCallId }) => {
      onToolCallStart?.({ input, toolCallId, toolName: 'searchSavedUrls' })
    },
  }),
})

export { createAiChatTools }
export type { AiChatToolCallStart }
