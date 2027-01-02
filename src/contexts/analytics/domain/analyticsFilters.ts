import { DAY_MS, RANGE_IN_DAYS, UNCATEGORIZED_LABEL } from './analyticsDefaults'
import type {
  AnalyticsCollectionType,
  AnalyticsDateRange,
  AnalyticsFilters,
  AnalyticsMode,
  AnalyticsQuery,
  AnalyticsTimeRange,
  CalendarContext,
} from './analyticsModel'
import type {
  SavedTabsAnalyticsRecord,
  SavedTabsClassification,
  SavedTabsInsightRecord as AiSavedUrlRecord,
} from './analyticsRecords'

const lowerCaseSet = (values: string[]): Set<string> =>
  new Set(
    values.reduce<string[]>((items, value) => {
      const normalizedValue = value.trim().toLowerCase()
      if (normalizedValue) {
        items.push(normalizedValue)
      }
      return items
    }, []),
  )

const isWithinCustomDateRange = (
  savedAt: number,
  customDateRange: AnalyticsDateRange | undefined,
  { calendar, timeZone }: CalendarContext,
): boolean =>
  calendar.isTimestampInLocalDateRange(
    savedAt,
    customDateRange?.from,
    customDateRange?.to,
    timeZone,
  )

export const matchesMode = (
  record: AiSavedUrlRecord,
  mode: AnalyticsMode,
): boolean => {
  if ('metric' in record) {
    return true
  }
  const inDomainMode = record.savedInTabGroups.length > 0
  const inCustomMode = record.savedInProjects.length > 0

  if (mode === 'domain') {
    return inDomainMode
  }

  if (mode === 'custom') {
    return inCustomMode
  }

  return inDomainMode || inCustomMode
}

export const matchesMetric = (
  record: AiSavedUrlRecord | SavedTabsAnalyticsRecord,
  query: AnalyticsQuery,
): boolean => {
  if (!('metric' in record)) {
    return true
  }
  if (record.metric !== query.metric) {
    return false
  }
  return (
    record.metric !== 'membership-added' ||
    query.collectionType === 'all' ||
    record.collectionType === query.collectionType
  )
}

export const isWithinTimeRange = (
  savedAt: number,
  options: {
    customDateRange: AnalyticsDateRange | undefined
    now: number
    timeRange: AnalyticsTimeRange
    context: CalendarContext
  },
): boolean => {
  if (options.timeRange === 'all') {
    return true
  }

  if (options.timeRange === 'custom') {
    return isWithinCustomDateRange(
      savedAt,
      options.customDateRange,
      options.context,
    )
  }

  return savedAt >= options.now - RANGE_IN_DAYS[options.timeRange] * DAY_MS
}

const arrayMatchesFilters = (
  values: string[],
  included: string[],
  excluded: string[],
  uncategorizedLabel = UNCATEGORIZED_LABEL,
): boolean => {
  const normalizedValues = lowerCaseSet(
    values.length > 0 ? values : [uncategorizedLabel],
  )
  const includedSet = lowerCaseSet(included)
  const excludedSet = lowerCaseSet(excluded)

  if (
    includedSet.size > 0 &&
    ![...normalizedValues].some((value) => includedSet.has(value))
  ) {
    return false
  }

  if ([...normalizedValues].some((value) => excludedSet.has(value))) {
    return false
  }

  return true
}

type FilterTargetRecord = AiSavedUrlRecord &
  Partial<Pick<SavedTabsAnalyticsRecord, 'metric' | 'urlClassification'>>

const getFilterClassification = (
  record: FilterTargetRecord,
  collectionType: AnalyticsCollectionType,
): SavedTabsClassification => {
  const { urlClassification } = record
  // AI の保存一覧の行は、自分がすべての分類を持つ。
  if (!urlClassification) {
    return record
  }
  // 初回保存と最終保存の行は、分類を持たない。
  if (record.metric !== 'membership-added') {
    return urlClassification
  }
  // 片側の追加だけを数えるときは、もう一方の分類を URL の所属から補う。
  if (collectionType === 'domain') {
    const { parentCategories, subCategories } = record
    return { ...urlClassification, parentCategories, subCategories }
  }
  if (collectionType === 'custom') {
    const { projectCategories, savedInProjects } = record
    return { ...urlClassification, projectCategories, savedInProjects }
  }
  // 両側の追加を数えるときは、追加1件ごとの分類で判定する。
  return record
}

/** 絞り込みの判定に使う行を作る。集計とグラフには元の行を使う。 */
export const toFilterTarget = (
  record: FilterTargetRecord,
  collectionType: AnalyticsCollectionType = 'all',
): AiSavedUrlRecord => ({
  ...record,
  ...getFilterClassification(record, collectionType),
})

export const matchesFilters = (
  record: AiSavedUrlRecord,
  filters: AnalyticsFilters,
  uncategorizedLabel = UNCATEGORIZED_LABEL,
): boolean =>
  arrayMatchesFilters(
    [record.domain],
    filters.includedDomains,
    filters.excludedDomains,
    uncategorizedLabel,
  ) &&
  arrayMatchesFilters(
    record.parentCategories,
    filters.includedParentCategories,
    filters.excludedParentCategories,
    uncategorizedLabel,
  ) &&
  arrayMatchesFilters(
    record.subCategories,
    filters.includedSubCategories,
    filters.excludedSubCategories,
    uncategorizedLabel,
  ) &&
  arrayMatchesFilters(
    record.savedInProjects,
    filters.includedProjects,
    filters.excludedProjects,
    uncategorizedLabel,
  ) &&
  arrayMatchesFilters(
    record.projectCategories,
    filters.includedProjectCategories,
    filters.excludedProjectCategories,
    uncategorizedLabel,
  )
