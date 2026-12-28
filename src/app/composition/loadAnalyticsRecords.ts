import { getBackgroundSavedTabsDataPlane } from '@/app/composition/backgroundSavedTabsDataPlane'
import { createLoadAnalyticsRecordsQuery } from '@/contexts/analytics/public-api'
import { getUserSettings } from '@/lib/storage/settings'

export const loadAnalyticsRecords = createLoadAnalyticsRecordsQuery({
  readRecords: async () =>
    getBackgroundSavedTabsDataPlane().readAnalyticsRecords(),
  readSettings: getUserSettings,
})
