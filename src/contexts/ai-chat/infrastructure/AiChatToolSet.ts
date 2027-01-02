import { tool } from 'ai'
import { z } from 'zod'

import type {
  AiChatToolCallStartHandler,
  OrganizationToolPort,
} from '@/contexts/ai-chat/application/ports/AiChatToolPort'
import type { AiChartSpec } from '@/contexts/ai-chat/domain/chartSpec'
import { validateOrganizationProposal } from '@/contexts/ai-chat/domain/organizationProposal'
import type {
  SavedUrlPage,
  SavedUrlRecord,
} from '@/contexts/ai-chat/domain/savedUrlQuery'
import {
  DEFAULT_SAVED_URL_PAGE,
  DEFAULT_SAVED_URL_PAGE_SIZE,
  MAX_SAVED_URL_PAGE_SIZE,
  createSavedUrlMonthQueries,
  listSavedUrlPage,
  paginateValues,
  searchSavedUrlsPage,
} from '@/contexts/ai-chat/domain/savedUrlQuery'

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

const TOOL_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  day: '2-digit',
  hour: '2-digit',
  hour12: false,
  minute: '2-digit',
  month: '2-digit',
  second: '2-digit',
  year: 'numeric',
})

type SavedUrlToolItem = Pick<
  SavedUrlRecord,
  | 'domain'
  | 'id'
  | 'parentCategories'
  | 'savedAt'
  | 'savedInProjects'
  | 'title'
  | 'url'
>
const mapRecordForToolOutput = (record: SavedUrlRecord): SavedUrlToolItem => ({
  domain: record.domain,
  id: record.id,
  parentCategories: record.parentCategories,
  savedAt: record.savedAt,
  savedInProjects: record.savedInProjects,
  title: record.title,
  url: record.url,
})

const mapPageForToolOutput = (
  page: SavedUrlPage<SavedUrlRecord>,
): SavedUrlPage<SavedUrlToolItem> => ({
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

const MIN_MONTH = 1
const MAX_MONTH = 12
const MAX_ANALYTICS_LIMIT = 20
const DEFAULT_ANALYTICS_LIMIT = 8

const filtersSchema = z.object({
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

const createAnalyticsInput = (defaultFilters: z.output<typeof filtersSchema>) =>
  z.object({
    chartType: z.enum(['area', 'bar', 'line', 'pie', 'radar']).default('bar'),
    collectionType: z.enum(['all', 'custom', 'domain']).optional(),
    compareBy: z.enum(['mode', 'none']).default('none'),
    customDateRange: z
      .object({
        from: z.string().optional(),
        to: z.string().optional(),
      })
      .optional(),
    filters: filtersSchema.default(defaultFilters),
    groupBy: z
      .enum([
        'collection',
        'collectionCategory',
        'domain',
        'parentCategory',
        'project',
        'projectCategory',
        'subCategory',
        'time',
        'timeRecent',
        'timeTop',
      ])
      .default('domain')
      .describe(
        'collection and collectionCategory cover both Domain and Custom modes; use them with compareBy=mode to compare the modes by collection or by category. project and projectCategory count Custom mode only; parentCategory and subCategory count Domain mode only.',
      ),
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
  })

type ChartOutput = {
  readonly chartSpecs: readonly AiChartSpec[]
  readonly summary: string
}
type ToolDependencies = {
  records: SavedUrlRecord[]
  organization: OrganizationToolPort
  describe: (name: string) => string
  matchesMonth: Parameters<typeof createSavedUrlMonthQueries>[0]
  defaultFilters: z.output<typeof filtersSchema>
  generate: (
    input: z.output<ReturnType<typeof createAnalyticsInput>>,
  ) => ChartOutput
  infer: () => ChartOutput
  onToolCallStart: AiChatToolCallStartHandler | undefined
}

export const createAiChatToolSet = ({
  records,
  organization,
  describe,
  matchesMonth,
  defaultFilters,
  generate,
  infer,
  onToolCallStart,
}: ToolDependencies) => {
  const {
    catalog: organizationCatalog,
    proposalSchema: savedTabsOrganizationProposalSchema,
  } = organization
  const { findSavedUrlsAddedInMonthPage } =
    createSavedUrlMonthQueries(matchesMonth)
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

  return {
    findUrlsByMonth: tool({
      description: describe('findUrlsByMonth'),
      inputSchema: paginationSchema.extend({
        year: z.number().int(),
        month: z.number().int().min(MIN_MONTH).max(MAX_MONTH),
      }),

      execute: async (input) =>
        Promise.resolve().then(() =>
          mapPageForToolOutput(findSavedUrlsAddedInMonthPage(records, input)),
        ),
      onInputAvailable: ({ input, toolCallId }) => {
        onToolCallStart?.({ input, toolCallId, toolName: 'findUrlsByMonth' })
      },
    }),
    generateSavedTabsAnalytics: tool({
      description: describe('generateSavedTabsAnalytics'),
      inputSchema: createAnalyticsInput(defaultFilters),
      execute: async (input) => Promise.resolve().then(() => generate(input)),
      onInputAvailable: ({ input, toolCallId }) => {
        onToolCallStart?.({
          input,
          toolCallId,
          toolName: 'generateSavedTabsAnalytics',
        })
      },
    }),
    getCurrentDateTime: tool({
      description: describe('getCurrentDateTime'),
      inputSchema: z.object({}),

      execute: async () =>
        Promise.resolve().then(() => createCurrentDateTimeOutput()),
      onInputAvailable: ({ input, toolCallId }) => {
        onToolCallStart?.({ input, toolCallId, toolName: 'getCurrentDateTime' })
      },
    }),

    inferUserInterests: tool({
      description: describe('inferUserInterests'),
      inputSchema: z.object({}),

      execute: async () => Promise.resolve().then(infer),
      onInputAvailable: ({ input, toolCallId }) => {
        onToolCallStart?.({ input, toolCallId, toolName: 'inferUserInterests' })
      },
    }),
    listOrganizationTargets: tool({
      description: describe('listOrganizationTargets'),
      inputSchema: paginationSchema
        .pick({ page: true, pageSize: true })
        .extend({
          projectId: categoryProposal.shape.projectId.optional(),
          urlIds: moveProposal.shape.urlIds.optional(),
        })
        .strict(),

      execute: async (input) =>
        Promise.resolve().then(() => {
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
        }),
      onInputAvailable: ({ input, toolCallId }) => {
        onToolCallStart?.({
          input,
          toolCallId,
          toolName: 'listOrganizationTargets',
        })
      },
    }),
    listSavedUrls: tool({
      description: describe('listSavedUrls'),
      inputSchema: paginationSchema,

      execute: async (input) =>
        Promise.resolve().then(() =>
          mapPageForToolOutput(listSavedUrlPage(records, input)),
        ),
      onInputAvailable: ({ input, toolCallId }) => {
        onToolCallStart?.({ input, toolCallId, toolName: 'listSavedUrls' })
      },
    }),

    proposeSavedTabsAction: tool({
      description: describe('proposeSavedTabsAction'),
      inputSchema: organizationToolInputSchema,

      execute: async (input) => {
        const proposal =
          await savedTabsOrganizationProposalSchema.parseAsync(input)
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
      description: describe('searchSavedUrls'),
      inputSchema: paginationSchema.extend({
        query: z.string().min(1),
      }),

      execute: async (input) =>
        Promise.resolve().then(() =>
          mapPageForToolOutput(searchSavedUrlsPage(records, input)),
        ),
      onInputAvailable: ({ input, toolCallId }) => {
        onToolCallStart?.({ input, toolCallId, toolName: 'searchSavedUrls' })
      },
    }),
  }
}
