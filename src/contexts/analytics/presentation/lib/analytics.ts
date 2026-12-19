import { createAnalyticsPresentationQuery } from '@/contexts/analytics/application/queries/analyticsPresentationQuery'

export {
  getAnalyticsPresets,
  getDefaultAnalyticsQuery,
  getLabelsForGroup,
  getNormalizedCount,
  getSingleSeriesTitle,
  isCollectionScopedGroupBy,
  normalizeAnalyticsQuery,
  parseAnalyticsQuery,
} from '@/contexts/analytics/application/queries/analyticsPresentationQuery'

export const { filterAnalyticsRecords, generateAnalyticsResult } =
  createAnalyticsPresentationQuery(() => ({
    now: Date.now(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }))
