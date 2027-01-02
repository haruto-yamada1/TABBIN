import { createAiChatToolSet } from '@/contexts/ai-chat/infrastructure/AiChatToolSet'
import type {
  SavedUrlRecord,
  AiChatToolCallStartHandler,
} from '@/contexts/ai-chat/public-api'
import type { SavedTabsAnalyticsRecord } from '@/contexts/analytics/public-api'
import {
  generateAnalyticsResult,
  getDefaultAnalyticsQuery,
  normalizeAnalyticsQuery,
} from '@/contexts/analytics/public-api'
import { savedTabsOrganizationProposalSchema } from '@/contexts/saved-tabs/public-api'
import type { SavedTabsOrganizationCatalogDto } from '@/contexts/saved-tabs/public-api'
import { inferUserInterests } from '@/features/ai-chat/lib/inferInterests'
import { getAiChatToolDescription } from '@/features/i18n/lib/aiChatTools'
import { getMessage } from '@/features/i18n/lib/language'
import type { AppLanguage } from '@/features/i18n/messages'
import { isTimestampInLocalMonth, zonedCalendar } from '@/utils/localDateTime'

const createAnalyticsMessages = (language: AppLanguage) => ({
  chartDailySavedTrend: getMessage(language, 'analytics.chart.dailySavedTrend'),
  chartDescriptionAggregated: getMessage(
    language,
    'analytics.chart.descriptionAggregated',
  ),
  chartDescriptionCompareCustomOnly: getMessage(
    language,
    'analytics.chart.descriptionCompareCustomOnly',
  ),
  chartDescriptionCompareDomainOnly: getMessage(
    language,
    'analytics.chart.descriptionCompareDomainOnly',
  ),
  chartDescriptionCompareMode: getMessage(
    language,
    'analytics.chart.descriptionCompareMode',
  ),
  chartMonthlySavedTrend: getMessage(
    language,
    'analytics.chart.monthlySavedTrend',
  ),
  chartSavedCountByCollection: getMessage(
    language,
    'analytics.chart.savedCountByCollection',
  ),
  chartSavedCountByCollectionCategory: getMessage(
    language,
    'analytics.chart.savedCountByCollectionCategory',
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

/** Bind the public read contracts. The SDK and validation remain inside the adapter. */
export const createAiChatTools = (
  ...[
    records,
    language = 'ja',
    analyticsRecords = [],
    catalog = { memberships: [], projects: [], revision: 0 },
    onToolCallStart,
  ]: [
    records: SavedUrlRecord[],
    language?: AppLanguage,
    analyticsRecords?: readonly SavedTabsAnalyticsRecord[],
    catalog?: SavedTabsOrganizationCatalogDto,
    onToolCallStart?: AiChatToolCallStartHandler,
  ]
) =>
  createAiChatToolSet({
    records,
    describe: (name) => getAiChatToolDescription(language, name),
    organization: {
      catalog,
      proposalSchema: savedTabsOrganizationProposalSchema,
    },
    matchesMonth: isTimestampInLocalMonth,
    onToolCallStart,
    defaultFilters: getDefaultAnalyticsQuery().filters,
    infer: () => inferUserInterests(records, language),
    generate: (input) => {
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
          calendar: zonedCalendar,
          now: Date.now(),
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        },
      )
    },
  })
