import type { AiChartType } from '@/types/chart-spec'

import { DEFAULT_LIMIT, EMPTY_FILTERS } from './analyticsDefaults'
import type {
  AnalyticsCollectionType,
  AnalyticsCompareBy,
  AnalyticsDateRange,
  AnalyticsFilters,
  AnalyticsGroupBy,
  AnalyticsMode,
  AnalyticsQuery,
  AnalyticsQueryInput,
  AnalyticsSort,
  AnalyticsTimeBucket,
  AnalyticsTimeRange,
  LegacyAnalyticsGroupBy,
} from './analyticsModel'
import type { SavedTabsAnalyticsMetric } from './analyticsRecords'

export const getDefaultAnalyticsQuery = (): AnalyticsQuery => ({
  chartType: 'bar',
  collectionType: 'all',
  compareBy: 'none',
  filters: {
    ...EMPTY_FILTERS,
  },
  groupBy: 'domain',
  limit: DEFAULT_LIMIT,
  metric: 'first-saved',
  mode: 'both',
  normalize: false,
  schemaVersion: 2,
  sort: 'value-desc',
  stacked: false,
  timeBucket: 'day',
  timeRange: 'all',
})

const LEGACY_CUSTOM_COLLECTION_GROUPS = new Set<LegacyAnalyticsGroupBy>([
  'project',
  'projectCategory',
])
const LEGACY_DOMAIN_COLLECTION_GROUPS = new Set<LegacyAnalyticsGroupBy>([
  'parentCategory',
  'subCategory',
])
const COLLECTION_SCOPED_GROUPS = new Set<LegacyAnalyticsGroupBy>([
  'collection',
  'collectionCategory',
  'collectionGroup',
  ...LEGACY_CUSTOM_COLLECTION_GROUPS,
  ...LEGACY_DOMAIN_COLLECTION_GROUPS,
])
export const isCollectionScopedGroupBy = (
  groupBy: LegacyAnalyticsGroupBy,
): boolean => COLLECTION_SCOPED_GROUPS.has(groupBy)
const URL_METRIC_GROUPS = new Set<AnalyticsGroupBy>([
  'domain',
  'timeRecent',
  'timeTop',
])

const getNormalizedCollectionType = (
  query: AnalyticsQueryInput,
): AnalyticsCollectionType => {
  if (LEGACY_CUSTOM_COLLECTION_GROUPS.has(query.groupBy)) {
    return 'custom'
  }
  if (LEGACY_DOMAIN_COLLECTION_GROUPS.has(query.groupBy)) {
    return 'domain'
  }
  return query.collectionType ?? (query.mode === 'both' ? 'all' : query.mode)
}

const getNormalizedGroupBy = (
  groupBy: LegacyAnalyticsGroupBy,
): AnalyticsGroupBy => {
  if (groupBy === 'time') {
    return 'timeRecent'
  }
  if (groupBy === 'parentCategory') {
    return 'collectionGroup'
  }
  if (groupBy === 'project') {
    return 'collection'
  }
  if (groupBy === 'projectCategory' || groupBy === 'subCategory') {
    return 'collectionCategory'
  }
  return groupBy
}

export const normalizeAnalyticsQuery = (
  query: AnalyticsQueryInput,
): AnalyticsQuery => {
  const collectionType = getNormalizedCollectionType(query)
  const collectionScoped =
    isCollectionScopedGroupBy(query.groupBy) ||
    query.compareBy === 'mode' ||
    collectionType !== 'all'
  let metric = query.metric
  metric ??= collectionScoped ? 'membership-added' : 'first-saved'
  let groupBy = getNormalizedGroupBy(query.groupBy)
  if (metric !== 'membership-added' && !URL_METRIC_GROUPS.has(groupBy)) {
    groupBy = 'domain'
  }
  return {
    ...query,
    collectionType: metric === 'membership-added' ? collectionType : 'all',
    compareBy: metric === 'membership-added' ? query.compareBy : 'none',
    groupBy,
    metric,
    schemaVersion: 2,
  }
}

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

const isJsonRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isAnalyticsFilters = (value: unknown): value is AnalyticsFilters =>
  isJsonRecord(value) &&
  isStringArray(value.excludedDomains) &&
  isStringArray(value.excludedParentCategories) &&
  isStringArray(value.excludedProjectCategories) &&
  isStringArray(value.excludedProjects) &&
  isStringArray(value.excludedSubCategories) &&
  isStringArray(value.includedDomains) &&
  isStringArray(value.includedParentCategories) &&
  isStringArray(value.includedProjectCategories) &&
  isStringArray(value.includedProjects) &&
  isStringArray(value.includedSubCategories)

const isAnalyticsDateRange = (value: unknown): value is AnalyticsDateRange =>
  isJsonRecord(value) &&
  (value.from === undefined || typeof value.from === 'string') &&
  (value.to === undefined || typeof value.to === 'string')

const isOneOf = <Value extends string>(
  value: unknown,
  options: readonly Value[],
): value is Value =>
  typeof value === 'string' && options.some((option) => option === value)

const ANALYTICS_CHART_TYPES: readonly AiChartType[] = [
  'area',
  'bar',
  'line',
  'pie',
  'radar',
]
const ANALYTICS_GROUP_BY_VALUES: readonly LegacyAnalyticsGroupBy[] = [
  'collection',
  'collectionCategory',
  'collectionGroup',
  'domain',
  'parentCategory',
  'project',
  'projectCategory',
  'subCategory',
  'time',
  'timeRecent',
  'timeTop',
]
const ANALYTICS_MODE_VALUES: readonly AnalyticsMode[] = [
  'both',
  'custom',
  'domain',
]
const ANALYTICS_COMPARE_VALUES: readonly AnalyticsCompareBy[] = ['mode', 'none']
const ANALYTICS_SORT_VALUES: readonly AnalyticsSort[] = [
  'label-asc',
  'label-desc',
  'value-asc',
  'value-desc',
]
const ANALYTICS_BUCKET_VALUES: readonly AnalyticsTimeBucket[] = [
  'day',
  'month',
  'week',
]
const ANALYTICS_RANGE_VALUES: readonly AnalyticsTimeRange[] = [
  '30d',
  '365d',
  '7d',
  '90d',
  'all',
  'custom',
]
const ANALYTICS_COLLECTION_TYPE_VALUES: readonly AnalyticsCollectionType[] = [
  'all',
  'custom',
  'domain',
]
const ANALYTICS_METRIC_VALUES: readonly SavedTabsAnalyticsMetric[] = [
  'first-saved',
  'last-saved',
  'membership-added',
]

type ParsedAnalyticsQueryRecord = Record<string, unknown> & {
  chartType: AiChartType
  collectionType?: AnalyticsCollectionType
  compareBy: AnalyticsCompareBy
  customDateRange?: AnalyticsDateRange
  filters: AnalyticsFilters
  groupBy: LegacyAnalyticsGroupBy
  limit: number
  metric?: SavedTabsAnalyticsMetric
  mode: AnalyticsMode
  normalize: boolean
  schemaVersion?: 2
  sort: AnalyticsSort
  stacked: boolean
  timeBucket: AnalyticsTimeBucket
  timeRange: AnalyticsTimeRange
}

const isOptionalOneOf = <Value extends string>(
  value: unknown,
  options: readonly Value[],
): value is Value | undefined => value === undefined || isOneOf(value, options)

const isPositiveSafeInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

const isParsedAnalyticsQueryRecord = (
  value: Record<string, unknown>,
): value is ParsedAnalyticsQueryRecord =>
  [
    isAnalyticsFilters(value.filters),
    value.customDateRange === undefined ||
      isAnalyticsDateRange(value.customDateRange),
    isOneOf(value.chartType, ANALYTICS_CHART_TYPES),
    isOneOf(value.compareBy, ANALYTICS_COMPARE_VALUES),
    isOneOf(value.groupBy, ANALYTICS_GROUP_BY_VALUES),
    isOneOf(value.mode, ANALYTICS_MODE_VALUES),
    isOneOf(value.sort, ANALYTICS_SORT_VALUES),
    isOneOf(value.timeBucket, ANALYTICS_BUCKET_VALUES),
    isOneOf(value.timeRange, ANALYTICS_RANGE_VALUES),
    isPositiveSafeInteger(value.limit),
    typeof value.normalize === 'boolean',
    typeof value.stacked === 'boolean',
    value.schemaVersion === undefined || value.schemaVersion === 2,
    isOptionalOneOf(value.collectionType, ANALYTICS_COLLECTION_TYPE_VALUES),
    isOptionalOneOf(value.metric, ANALYTICS_METRIC_VALUES),
  ].every(Boolean)

export const parseAnalyticsQuery = (value: unknown): AnalyticsQuery | null => {
  if (!isJsonRecord(value) || !isParsedAnalyticsQueryRecord(value)) {
    return null
  }
  const query: AnalyticsQueryInput = {
    chartType: value.chartType,
    ...(value.collectionType === undefined
      ? {}
      : { collectionType: value.collectionType }),
    compareBy: value.compareBy,
    ...(value.customDateRange === undefined
      ? {}
      : { customDateRange: value.customDateRange }),
    filters: value.filters,
    groupBy: value.groupBy,
    limit: value.limit,
    ...(value.metric === undefined ? {} : { metric: value.metric }),
    mode: value.mode,
    normalize: value.normalize,
    sort: value.sort,
    stacked: value.stacked,
    timeBucket: value.timeBucket,
    timeRange: value.timeRange,
    ...(typeof value.title === 'string' ? { title: value.title } : {}),
  }
  return normalizeAnalyticsQuery(query)
}
