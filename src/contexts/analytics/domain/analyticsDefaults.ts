import type {
  AnalyticsFilters,
  AnalyticsMessages,
  AnalyticsTimeRange,
} from './analyticsModel'

export const CHART_COLORS = [
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
] as const
export const UNCATEGORIZED_LABEL = 'Uncategorized'
export const DEFAULT_ANALYTICS_MESSAGES: AnalyticsMessages = {
  chartDailySavedTrend: 'Daily saved trend',
  chartDescriptionAggregated: '{{count}} saved records aggregated',
  chartDescriptionCompareCustomOnly:
    '{{count}} saved records aggregated. Only Custom mode is counted with this grouping and these filters; Domain mode is not included.',
  chartDescriptionCompareDomainOnly:
    '{{count}} saved records aggregated. Only Domain mode is counted with this grouping and these filters; Custom mode is not included.',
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
  uncategorizedLabel: UNCATEGORIZED_LABEL,
}
export const DEFAULT_LIMIT = 8
export const EMPTY_FILTERS: AnalyticsFilters = {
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
}

const HOURS_IN_DAY_A = 24
const MINUTES_IN_HOUR_A = 60
const SECONDS_IN_MINUTE_A = 60
const MS_IN_SECOND_A = 1000
export const DAY_MS =
  HOURS_IN_DAY_A * MINUTES_IN_HOUR_A * SECONDS_IN_MINUTE_A * MS_IN_SECOND_A

export const RANGE_IN_DAYS: Record<
  Exclude<AnalyticsTimeRange, 'all' | 'custom'>,
  number
> = {
  '30d': 30,
  '365d': 365,
  '7d': 7,
  '90d': 90,
}
