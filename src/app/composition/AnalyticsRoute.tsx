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
  removeUrlFromStorage,
  removeUrlRecordsFromStorage,
} from './analyticsDrilldown'
import { loadAnalyticsRecords } from './loadAnalyticsRecords'
import { openUrlsInNewWindow } from './openUrlsInNewWindow'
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
    openUrlsInNewWindow={openUrlsInNewWindow}
    prepareDeleteUndo={prepareDeleteUndo}
    removeUrlFromStorage={removeUrlFromStorage}
    removeUrlRecordsFromStorage={removeUrlRecordsFromStorage}
  />
)
