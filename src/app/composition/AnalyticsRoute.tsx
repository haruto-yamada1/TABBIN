import { AnalyticsRoute as AnalyticsScreen } from '@/contexts/analytics/presentation/routes/AnalyticsRoute'
import { AiChartRenderer } from '@/features/ai-chat/components/AiChartRenderer'
import { LazySavedTabsChatWidget } from '@/features/ai-chat/components/LazySavedTabsChatWidget'
import {
  createSavedAnalyticsView,
  deleteSavedAnalyticsView,
  loadSavedAnalyticsViews,
  saveSavedAnalyticsViews,
} from '@/lib/storage/analytics'
import type { SavedAnalyticsView } from '@/lib/storage/analytics'
import { requireUserSettings } from '@/lib/storage/settings'

import {
  prepareDeleteUndo,
  removeOpenedRecords,
  removeUrlFromStorage,
  removeUrlRecordsFromStorage,
} from './analyticsDrilldown'
import { loadAnalyticsRecords } from './loadAnalyticsRecords'
import { openAnalyticsUrls } from './openAnalyticsUrls'
import { subscribePersistenceScope } from './subscribePersistenceScope'

const subscribeViews = (reload: () => void) =>
  subscribePersistenceScope('analyticsViews', reload)

const saveView = async (view: SavedAnalyticsView) =>
  saveSavedAnalyticsViews([view])

export const AnalyticsRoute = () => (
  <AnalyticsScreen
    ChartRenderer={AiChartRenderer}
    ChatWidget={LazySavedTabsChatWidget}
    loadAnalyticsRecords={loadAnalyticsRecords}
    createSavedAnalyticsView={createSavedAnalyticsView}
    loadSavedAnalyticsViews={loadSavedAnalyticsViews}
    saveView={saveView}
    deleteSavedAnalyticsView={deleteSavedAnalyticsView}
    subscribeViews={subscribeViews}
    requireUserSettings={requireUserSettings}
    openUrls={openAnalyticsUrls}
    prepareDeleteUndo={prepareDeleteUndo}
    removeOpenedRecords={removeOpenedRecords}
    removeUrlFromStorage={removeUrlFromStorage}
    removeUrlRecordsFromStorage={removeUrlRecordsFromStorage}
  />
)
