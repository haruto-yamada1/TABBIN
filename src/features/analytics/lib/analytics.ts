import {
  filterAnalyticsRecords as filterWithClock,
  generateAnalyticsResult as generateWithClock,
} from '@/contexts/analytics/public-api'
import type { GenerateAnalyticsResultOptions } from '@/contexts/analytics/public-api'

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
} from '@/contexts/analytics/public-api'
export {
  UNCATEGORIZED_LABEL,
  getAnalyticsPresets,
  getCollectionCategoryLabelsForType,
  getCollectionLabelsForType,
  getDefaultAnalyticsQuery,
  getLabelsForGroup,
  getNormalizedCount,
  getSingleSeriesTitle,
  isCollectionScopedGroupBy,
  normalizeAnalyticsQuery,
  parseAnalyticsQuery,
} from '@/contexts/analytics/public-api'

type Options = Partial<GenerateAnalyticsResultOptions>
const resolveTimeZone = (timeZone: string | undefined): string => {
  const trimmed = timeZone?.trim()
  if (trimmed) {
    return trimmed
  }
  const systemTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (systemTimeZone) {
    return systemTimeZone
  }
  return 'UTC'
}

const resolveOptions = (options: Options): GenerateAnalyticsResultOptions => ({
  ...options,
  now: options.now ?? Date.now(),
  timeZone: resolveTimeZone(options.timeZone),
})

/** 既存UI向け境界でのみ現在時刻とローカルtimezoneを決定する。 */
export const filterAnalyticsRecords = (
  records: Parameters<typeof filterWithClock>[0],
  query: Parameters<typeof filterWithClock>[1],
  options: Options = {},
) => filterWithClock(records, query, resolveOptions(options))

export const generateAnalyticsResult = (
  records: Parameters<typeof generateWithClock>[0],
  query: Parameters<typeof generateWithClock>[1],
  options: Options = {},
) => generateWithClock(records, query, resolveOptions(options))
