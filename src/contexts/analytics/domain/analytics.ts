import {
  createModeComparisonChart,
  createSingleSeriesChart,
} from './analyticsChart'
import { DEFAULT_ANALYTICS_MESSAGES } from './analyticsDefaults'
import {
  isWithinTimeRange,
  matchesFilters,
  matchesMetric,
  matchesMode,
  toFilterTarget,
} from './analyticsFilters'
import { interpolate } from './analyticsLabels'
import type {
  AnalyticsQueryInput,
  AnalyticsResult,
  GenerateAnalyticsResultOptions,
} from './analyticsModel'
import { normalizeAnalyticsQuery } from './analyticsQuery'
import { countDistinctUrls } from './analyticsRecords'
import type { SavedTabsInsightRecord as AiSavedUrlRecord } from './analyticsRecords'

export const filterAnalyticsRecords = (
  records: AiSavedUrlRecord[],
  query: AnalyticsQueryInput,
  options: GenerateAnalyticsResultOptions,
): AiSavedUrlRecord[] => {
  const normalizedQuery = normalizeAnalyticsQuery(query)
  const now = options.now
  const messages = {
    ...DEFAULT_ANALYTICS_MESSAGES,
    ...options.messages,
  }

  return records.filter(
    (record) =>
      matchesMetric(record, normalizedQuery) &&
      matchesMode(record, normalizedQuery.mode) &&
      isWithinTimeRange(record.savedAt, {
        customDateRange: normalizedQuery.customDateRange,
        now,
        timeRange: normalizedQuery.timeRange,
        context: options,
      }) &&
      matchesFilters(
        toFilterTarget(record, normalizedQuery.collectionType),
        normalizedQuery.filters,
        messages.uncategorizedLabel,
      ),
  )
}

export const generateAnalyticsResult = (
  records: AiSavedUrlRecord[],
  query: AnalyticsQueryInput,
  options: GenerateAnalyticsResultOptions,
): AnalyticsResult => {
  const normalizedQuery = normalizeAnalyticsQuery(query)
  const now = options.now
  const messages = {
    ...DEFAULT_ANALYTICS_MESSAGES,
    ...options.messages,
  }
  const filteredRecords = filterAnalyticsRecords(records, normalizedQuery, {
    ...options,
    now,
  })

  const urlCount = countDistinctUrls(filteredRecords)

  const chartSpec =
    normalizedQuery.compareBy === 'mode'
      ? createModeComparisonChart(
          filteredRecords,
          normalizedQuery,
          messages,
          options,
        )
      : createSingleSeriesChart(
          filteredRecords,
          normalizedQuery,
          messages,
          options,
        )

  return {
    chartSpecs: [chartSpec],
    filteredRecordCount: urlCount,
    historicalDataQuality: filteredRecords.some(
      (record) =>
        !('timestampAccuracy' in record) ||
        record.timestampAccuracy === 'legacy-fallback',
    )
      ? 'partial'
      : 'exact',
    query: normalizedQuery,
    summary: interpolate(messages.chartSummary, {
      count: String(urlCount),
      title: chartSpec.title,
    }),
  }
}

export { getNormalizedCount } from './analyticsChart'
export { UNCATEGORIZED_LABEL } from './analyticsDefaults'
export {
  getCollectionCategoryLabelsForType,
  getCollectionLabelsForType,
  getLabelsForGroup,
  getSingleSeriesTitle,
} from './analyticsLabels'
export { getAnalyticsPresets } from './analyticsPresets'
export {
  getDefaultAnalyticsQuery,
  isCollectionScopedGroupBy,
  normalizeAnalyticsQuery,
  parseAnalyticsQuery,
} from './analyticsQuery'
export type {
  AnalyticsCollectionType,
  AnalyticsCompareBy,
  AnalyticsDateRange,
  AnalyticsFilters,
  AnalyticsGroupBy,
  AnalyticsHistoricalDataQuality,
  AnalyticsMode,
  AnalyticsPreset,
  AnalyticsQuery,
  AnalyticsResult,
  AnalyticsSort,
  AnalyticsTimeBucket,
  AnalyticsTimeRange,
  GenerateAnalyticsResultOptions,
} from './analyticsModel'
