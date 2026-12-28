import { createAnalyticsPresentationQuery } from '@/contexts/analytics/application/queries/analyticsPresentationQuery'
import { zonedCalendar } from '@/utils/localDateTime'

export {
  getAnalyticsPresets,
  getDefaultAnalyticsQuery,
  getNormalizedCount,
  getSingleSeriesTitle,
  isCollectionScopedGroupBy,
  normalizeAnalyticsQuery,
  parseAnalyticsQuery,
} from '@/contexts/analytics/application/queries/analyticsPresentationQuery'

export const {
  filterAnalyticsRecords,
  generateAnalyticsResult,
  getLabelsForGroup,
} = createAnalyticsPresentationQuery(
  () => ({
    now: Date.now(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }),
  zonedCalendar,
)
