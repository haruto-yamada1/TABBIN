import type { AiChartSpec } from '@/types/chart-spec'

import { CHART_COLORS } from './analyticsDefaults'
import {
  getLabelsForGroup,
  getSingleSeriesTitle,
  getTimeBucketLabel,
  getTimeTitle,
  interpolate,
} from './analyticsLabels'
import type {
  AnalyticsCollectionType,
  AnalyticsGroupBy,
  AnalyticsMessages,
  AnalyticsQuery,
  AnalyticsSort,
  CalendarContext,
} from './analyticsModel'
import { countDistinctUrls } from './analyticsRecords'
import type { SavedTabsInsightRecord as AiSavedUrlRecord } from './analyticsRecords'

const sortEntries = (
  entries: { count: number; label: string }[],
  sort: AnalyticsSort,
) => {
  type Entry = (typeof entries)[number]
  const byLabel = (left: Entry, right: Entry) =>
    left.label.localeCompare(right.label, 'en')
  const comparators: Record<AnalyticsSort, typeof byLabel> = {
    'label-asc': byLabel,
    'label-desc': (left, right) => byLabel(right, left),
    'value-asc': (left, right) =>
      left.count - right.count || byLabel(left, right),
    'value-desc': (left, right) =>
      right.count - left.count || byLabel(left, right),
  }
  entries.sort(comparators[sort])
}

const PERCENTAGE_MULTIPLIER = 100

export const getNormalizedCount = (count: number, total: number): number => {
  if (total === 0) {
    return 0
  }

  return Math.round((count / total) * PERCENTAGE_MULTIPLIER)
}

const sortTimeEntriesByTotalDesc = (
  entries: { count: number; label: string }[],
) => {
  entries.sort(
    (left, right) =>
      right.count - left.count || left.label.localeCompare(right.label, 'en'),
  )
}

const getTimeGroupByVariant = (
  groupBy: AnalyticsGroupBy,
): 'timeRecent' | 'timeTop' | null => {
  if (groupBy === 'timeRecent' || groupBy === 'timeTop') {
    return groupBy
  }

  return null
}

const getLimitedTimeEntries = <T extends { count: number; label: string }>(
  entries: T[],
  groupBy: 'timeRecent' | 'timeTop',
  limit: number,
): T[] => {
  if (groupBy === 'timeRecent') {
    sortEntries(entries, 'label-asc')
    return entries.slice(-limit)
  }

  sortTimeEntriesByTotalDesc(entries)
  const limitedEntries = entries.slice(0, limit)
  sortEntries(limitedEntries, 'label-asc')
  return limitedEntries
}

const getChartTitle = (
  query: AnalyticsQuery,
  messages: AnalyticsMessages,
): string => {
  if (query.title !== undefined) {
    return query.title
  }
  return getTimeGroupByVariant(query.groupBy) === null
    ? getSingleSeriesTitle(query.groupBy, messages, query.collectionType)
    : getTimeTitle(query.timeBucket, messages)
}

type ComparisonSide = Exclude<AnalyticsCollectionType, 'all'>

/** 片側だけを数える条件では、もう片側を0件にする。 */
const getCountedSides = (
  record: AiSavedUrlRecord,
  collectionType: AnalyticsCollectionType = 'all',
): ComparisonSide[] => {
  const memberships: Record<ComparisonSide, string[]> = {
    custom: record.savedInProjects,
    domain: record.savedInTabGroups,
  }
  const sides: ComparisonSide[] =
    collectionType === 'all' ? ['domain', 'custom'] : [collectionType]
  return sides.filter((side) => memberships[side].length > 0)
}

const getComparisonDescription = (
  messages: AnalyticsMessages,
  collectionType: AnalyticsCollectionType = 'all',
): string =>
  ({
    all: messages.chartDescriptionCompareMode,
    custom: messages.chartDescriptionCompareCustomOnly,
    domain: messages.chartDescriptionCompareDomainOnly,
  })[collectionType]

export const createSingleSeriesChart = (
  filteredRecords: AiSavedUrlRecord[],
  query: AnalyticsQuery,
  messages: AnalyticsMessages,
  context: CalendarContext,
): AiChartSpec => {
  // 内訳と同じく、棒ごとに同じ URL を1件と数える。
  const bucketMap = new Map<string, Set<string>>()
  const timeGroupBy = getTimeGroupByVariant(query.groupBy)
  const isTimeSeries = timeGroupBy !== null

  for (const record of filteredRecords) {
    const labels = isTimeSeries
      ? [getTimeBucketLabel(record.savedAt, query.timeBucket, context)]
      : getLabelsForGroup(context)(
          record,
          query.groupBy,
          messages.uncategorizedLabel,
          query.collectionType,
        )

    for (const label of labels) {
      const urlIds = bucketMap.get(label) ?? new Set()
      urlIds.add(record.id)
      bucketMap.set(label, urlIds)
    }
  }

  const entries = [...bucketMap.entries()].map(([label, urlIds]) => ({
    count: urlIds.size,
    label,
  }))
  const limitedEntries = isTimeSeries
    ? getLimitedTimeEntries(entries, timeGroupBy, query.limit)
    : (() => {
        sortEntries(entries, query.sort)
        return entries.slice(0, query.limit)
      })()
  const total = limitedEntries.reduce((sum, entry) => sum + entry.count, 0)
  const data = limitedEntries.map((entry) => ({
    count: query.normalize
      ? getNormalizedCount(entry.count, total)
      : entry.count,
    label: entry.label,
  }))

  return {
    categoryKey: 'label',
    data,
    description: interpolate(messages.chartDescriptionAggregated, {
      count: String(countDistinctUrls(filteredRecords)),
    }),
    series: [
      {
        colorToken: CHART_COLORS[0],
        dataKey: 'count',
        label: query.normalize
          ? messages.chartSeriesShare
          : messages.chartSeriesSavedCount,
      },
    ],
    showLegend: query.chartType !== 'pie',
    stacked: query.stacked,
    title: getChartTitle(query, messages),
    type: query.chartType,
    valueFormat: query.normalize ? 'percent' : 'count',
    ...(query.chartType !== 'pie' ? { xKey: 'label' } : {}),
  }
}

export const createModeComparisonChart = (
  filteredRecords: AiSavedUrlRecord[],
  query: AnalyticsQuery,
  messages: AnalyticsMessages,
  context: CalendarContext,
): AiChartSpec => {
  const timeGroupBy = getTimeGroupByVariant(query.groupBy)
  const isTimeSeries = timeGroupBy !== null
  const buckets = new Map<
    string,
    {
      custom: Set<string>
      domain: Set<string>
    }
  >()

  for (const record of filteredRecords) {
    for (const side of getCountedSides(record, query.collectionType)) {
      // 分類はモードごとに別なので、数える側の分類だけを使う。
      const labels = isTimeSeries
        ? [getTimeBucketLabel(record.savedAt, query.timeBucket, context)]
        : getLabelsForGroup(context)(
            record,
            query.groupBy,
            messages.uncategorizedLabel,
            side,
          )

      for (const label of labels) {
        const current = buckets.get(label) ?? {
          custom: new Set(),
          domain: new Set(),
        }
        current[side].add(record.id)
        buckets.set(label, current)
      }
    }
  }

  const entries = [...buckets.entries()].map(([label, { custom, domain }]) => ({
    count: custom.size + domain.size,
    counts: { custom: custom.size, domain: domain.size },
    label,
  }))
  const limitedEntries = isTimeSeries
    ? getLimitedTimeEntries(entries, timeGroupBy, query.limit)
    : (() => {
        sortEntries(entries, query.sort)
        return entries.slice(0, query.limit)
      })()
  const rawData = limitedEntries.map(({ counts, label }) => ({
    ...counts,
    label,
  }))
  const data = query.normalize
    ? rawData.map((entry) => {
        const total = entry.domain + entry.custom
        return {
          custom: getNormalizedCount(entry.custom, total),
          domain: getNormalizedCount(entry.domain, total),
          label: entry.label,
        }
      })
    : rawData

  return {
    data,
    description: interpolate(
      getComparisonDescription(messages, query.collectionType),
      { count: String(countDistinctUrls(filteredRecords)) },
    ),
    series: [
      {
        colorToken: CHART_COLORS[0],
        dataKey: 'domain',
        label: messages.chartSeriesDomainMode,
      },
      {
        colorToken: CHART_COLORS[1],
        dataKey: 'custom',
        label: messages.chartSeriesCustomMode,
      },
    ],
    stacked: query.stacked,
    title: getChartTitle(query, messages),
    type: query.chartType,
    valueFormat: query.normalize ? 'percent' : 'count',
    ...(query.chartType !== 'pie' ? { xKey: 'label' } : {}),
  }
}
