import type {
  AnalyticsQuery,
  AnalyticsResult,
} from '@/contexts/analytics/domain/analytics'
import {
  filterAnalyticsRecords,
  getLabelsForGroup,
  generateAnalyticsResult,
} from '@/contexts/analytics/domain/analytics'

export type { AnalyticsQuery } from '@/contexts/analytics/domain/analytics'
export type { AnalyticsHealth } from '@/contexts/analytics/domain/analyticsHealth'
export type { SavedTabsInsightRecord } from '@/contexts/analytics/domain/analyticsRecords'
export type { SavedAnalyticsView } from '@/contexts/analytics/application/services/SavedAnalyticsViewsService'
export type AnalyticsChart = AnalyticsResult['chartSpecs'][number]

export {
  getAnalyticsPresets,
  getDefaultAnalyticsQuery,
  getNormalizedCount,
  getSingleSeriesTitle,
  isCollectionScopedGroupBy,
  normalizeAnalyticsQuery,
  parseAnalyticsQuery,
} from '@/contexts/analytics/domain/analytics'
export { calculateAnalyticsHealth } from '@/contexts/analytics/domain/analyticsHealth'
export { mergeRecordsByUrl } from '@/contexts/analytics/domain/analyticsRecords'

/** 集計と絞り込みで同じ基準時刻、タイムゾーンを使う。 */
export const createAnalyticsPresentationQuery = (
  clock: () => { now: number; timeZone: string },
  calendar: Parameters<typeof generateAnalyticsResult>[2]['calendar'],
) => {
  const resolve = (
    options: Partial<
      Omit<Parameters<typeof generateAnalyticsResult>[2], 'calendar'>
    >,
  ) => {
    const current = clock()
    const override = options.timeZone?.trim()
    return {
      ...options,
      calendar,
      now: options.now ?? current.now,
      timeZone:
        override !== undefined && override !== '' ? override : current.timeZone,
    }
  }
  return {
    getLabelsForGroup: (
      ...args: Parameters<ReturnType<typeof getLabelsForGroup>>
    ) => getLabelsForGroup({ calendar, timeZone: clock().timeZone })(...args),
    filterAnalyticsRecords: (
      records: Parameters<typeof filterAnalyticsRecords>[0],
      query: AnalyticsQuery,
      options: Partial<
        Omit<Parameters<typeof filterAnalyticsRecords>[2], 'calendar'>
      > = {},
    ) => filterAnalyticsRecords(records, query, resolve(options)),
    generateAnalyticsResult: (
      records: Parameters<typeof generateAnalyticsResult>[0],
      query: AnalyticsQuery,
      options: Partial<
        Omit<Parameters<typeof generateAnalyticsResult>[2], 'calendar'>
      > = {},
    ) => generateAnalyticsResult(records, query, resolve(options)),
  }
}
