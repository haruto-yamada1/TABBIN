import type { AiChartSpec, AiChartType } from '@/types/chart-spec'

import type { SavedTabsAnalyticsMetric } from './analyticsRecords'

export type AnalyticsMode = 'both' | 'custom' | 'domain'
export type AnalyticsGroupBy =
  | 'collection'
  | 'collectionCategory'
  | 'collectionGroup'
  | 'domain'
  | 'parentCategory'
  | 'project'
  | 'projectCategory'
  | 'subCategory'
  | 'timeRecent'
  | 'timeTop'
export type AnalyticsTimeRange =
  | '30d'
  | '365d'
  | '7d'
  | '90d'
  | 'all'
  | 'custom'
export type AnalyticsTimeBucket = 'day' | 'month' | 'week'
export type AnalyticsSort =
  | 'label-asc'
  | 'label-desc'
  | 'value-asc'
  | 'value-desc'
export type AnalyticsCompareBy = 'mode' | 'none'
export type AnalyticsCollectionType = 'all' | 'custom' | 'domain'
export type AnalyticsHistoricalDataQuality = 'exact' | 'partial'

export type AnalyticsDateRange = {
  from?: string
  to?: string
}

export type AnalyticsFilters = {
  excludedDomains: string[]
  excludedParentCategories: string[]
  excludedProjectCategories: string[]
  excludedProjects: string[]
  excludedSubCategories: string[]
  includedDomains: string[]
  includedParentCategories: string[]
  includedProjectCategories: string[]
  includedProjects: string[]
  includedSubCategories: string[]
}

export type AnalyticsQuery = {
  chartType: AiChartType
  collectionType?: AnalyticsCollectionType
  compareBy: AnalyticsCompareBy
  customDateRange?: AnalyticsDateRange
  filters: AnalyticsFilters
  groupBy: AnalyticsGroupBy
  limit: number
  metric?: SavedTabsAnalyticsMetric
  mode: AnalyticsMode
  normalize: boolean
  schemaVersion?: 2
  sort: AnalyticsSort
  stacked: boolean
  timeBucket: AnalyticsTimeBucket
  timeRange: AnalyticsTimeRange
  title?: string
}

export type LegacyAnalyticsGroupBy =
  | AnalyticsGroupBy
  | 'parentCategory'
  | 'project'
  | 'projectCategory'
  | 'subCategory'
  | 'time'

export type AnalyticsQueryInput = Omit<AnalyticsQuery, 'groupBy'> & {
  groupBy: LegacyAnalyticsGroupBy
}

export type AnalyticsPreset = {
  id: string
  description: string
  isReadonly: true
  name: string
  query: AnalyticsQuery
}

export type AnalyticsResult = {
  chartSpecs: AiChartSpec[]
  filteredRecordCount: number
  historicalDataQuality: AnalyticsHistoricalDataQuality
  query: AnalyticsQuery
  summary: string
}

type ZonedDateKey = (timestamp: number, timeZone: string) => string

export type CalendarContext = {
  readonly calendar: {
    readonly getLocalDateKey: ZonedDateKey
    readonly getLocalMonthKey: ZonedDateKey
    readonly getLocalWeekStartKey: ZonedDateKey
    readonly isTimestampInLocalDateRange: (
      timestamp: number,
      from: string | undefined,
      to: string | undefined,
      timeZone: string,
    ) => boolean
  }
  readonly timeZone: string
}

export type GenerateAnalyticsResultOptions = CalendarContext & {
  messages?: Partial<AnalyticsMessages>
  now: number
}

export type AnalyticsMessages = {
  chartDescriptionAggregated: string
  chartDescriptionCompareCustomOnly: string
  chartDescriptionCompareDomainOnly: string
  chartDescriptionCompareMode: string
  chartMonthlySavedTrend: string
  chartSavedCountByCollection: string
  chartSavedCountByCollectionCategory: string
  chartSavedCountByDomain: string
  chartSavedCountByParentCategory: string
  chartSavedCountByProject: string
  chartSavedCountByProjectCategory: string
  chartSavedCountBySubCategory: string
  chartSeriesCustomMode: string
  chartSeriesDomainMode: string
  chartSeriesSavedCount: string
  chartSeriesShare: string
  chartSummary: string
  chartWeeklySavedTrend: string
  chartDailySavedTrend: string
  uncategorizedLabel: string
}
