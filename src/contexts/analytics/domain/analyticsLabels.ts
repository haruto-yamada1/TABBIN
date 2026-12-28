import { UNCATEGORIZED_LABEL } from './analyticsDefaults'
import type {
  AnalyticsCollectionType,
  AnalyticsGroupBy,
  AnalyticsMessages,
  AnalyticsTimeBucket,
  CalendarContext,
} from './analyticsModel'
import type { SavedTabsInsightRecord as AiSavedUrlRecord } from './analyticsRecords'

export const interpolate = (
  template: string,
  values: Partial<Record<string, string>>,
): string =>
  template.replaceAll(
    /\{\{(\w+)\}\}/g,
    (_, token: string) => values[token] ?? '',
  )

export const getTimeBucketLabel = (
  savedAt: number,
  bucket: AnalyticsTimeBucket,
  { calendar, timeZone }: CalendarContext,
): string => {
  if (bucket === 'month') {
    return calendar.getLocalMonthKey(savedAt, timeZone)
  }

  if (bucket === 'week') {
    return calendar.getLocalWeekStartKey(savedAt, timeZone)
  }

  return calendar.getLocalDateKey(savedAt, timeZone)
}

export const getCollectionLabelsForType = (
  record: AiSavedUrlRecord,
  collectionType: AnalyticsCollectionType = 'all',
): string[] => {
  if (collectionType === 'domain') {
    return record.savedInTabGroups
  }
  if (collectionType === 'custom') {
    return record.savedInProjects
  }
  return [...record.savedInTabGroups, ...record.savedInProjects]
}

export const getCollectionCategoryLabelsForType = (
  record: AiSavedUrlRecord,
  collectionType: AnalyticsCollectionType = 'all',
): string[] => {
  if (collectionType === 'domain') {
    return record.subCategories
  }
  if (collectionType === 'custom') {
    return record.projectCategories
  }
  return [...record.subCategories, ...record.projectCategories]
}

const withUncategorizedLabel = (
  labels: string[],
  uncategorizedLabel: string,
): string[] => (labels.length > 0 ? labels : [uncategorizedLabel])

export const getLabelsForGroup =
  (context: CalendarContext) =>
  (
    record: AiSavedUrlRecord,
    groupBy: AnalyticsGroupBy,
    uncategorizedLabel = UNCATEGORIZED_LABEL,
    collectionType: AnalyticsCollectionType = 'all',
  ): string[] => {
    switch (groupBy) {
      case 'domain': {
        return [record.domain]
      }
      case 'collection': {
        return withUncategorizedLabel(
          getCollectionLabelsForType(record, collectionType),
          uncategorizedLabel,
        )
      }
      case 'project': {
        return withUncategorizedLabel(
          getCollectionLabelsForType(record, 'custom'),
          uncategorizedLabel,
        )
      }
      case 'collectionCategory': {
        return withUncategorizedLabel(
          getCollectionCategoryLabelsForType(record, collectionType),
          uncategorizedLabel,
        )
      }
      case 'projectCategory': {
        return withUncategorizedLabel(
          getCollectionCategoryLabelsForType(record, 'custom'),
          uncategorizedLabel,
        )
      }
      case 'subCategory': {
        return withUncategorizedLabel(
          getCollectionCategoryLabelsForType(record, 'domain'),
          uncategorizedLabel,
        )
      }
      case 'collectionGroup':
      case 'parentCategory': {
        return record.parentCategories.length > 0
          ? record.parentCategories
          : [uncategorizedLabel]
      }
      case 'timeRecent':
      case 'timeTop': {
        return [getTimeBucketLabel(record.savedAt, 'day', context)]
      }
      default: {
        return [record.domain]
      }
    }
  }

const getCollectionTitle = (
  collectionType: AnalyticsCollectionType,
  messages: AnalyticsMessages,
): string =>
  ({
    all: messages.chartSavedCountByCollection,
    custom: messages.chartSavedCountByProject,
    domain: messages.chartSavedCountByDomain,
  })[collectionType]

const getCollectionCategoryTitle = (
  collectionType: AnalyticsCollectionType,
  messages: AnalyticsMessages,
): string =>
  ({
    all: messages.chartSavedCountByCollectionCategory,
    custom: messages.chartSavedCountByProjectCategory,
    domain: messages.chartSavedCountBySubCategory,
  })[collectionType]

export const getSingleSeriesTitle = (
  groupBy: AnalyticsGroupBy,
  messages: AnalyticsMessages,
  collectionType: AnalyticsCollectionType = 'all',
): string => {
  switch (groupBy) {
    case 'domain': {
      return messages.chartSavedCountByDomain
    }
    case 'collectionGroup':
    case 'parentCategory': {
      return messages.chartSavedCountByParentCategory
    }
    case 'project': {
      return messages.chartSavedCountByProject
    }
    case 'projectCategory': {
      return messages.chartSavedCountByProjectCategory
    }
    case 'subCategory': {
      return messages.chartSavedCountBySubCategory
    }
    case 'collection': {
      return getCollectionTitle(collectionType, messages)
    }
    case 'collectionCategory': {
      return getCollectionCategoryTitle(collectionType, messages)
    }
    case 'timeRecent':
    case 'timeTop': {
      return messages.chartDailySavedTrend
    }
    default: {
      return messages.chartSavedCountByDomain
    }
  }
}

export const getTimeTitle = (
  bucket: AnalyticsTimeBucket,
  messages: AnalyticsMessages,
): string => {
  const titles: Record<AnalyticsTimeBucket, string> = {
    day: messages.chartDailySavedTrend,
    month: messages.chartMonthlySavedTrend,
    week: messages.chartWeeklySavedTrend,
  }
  return titles[bucket]
}
