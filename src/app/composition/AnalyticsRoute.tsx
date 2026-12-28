import { AnalyticsRoute as AnalyticsScreen } from '@/contexts/analytics/presentation/routes/AnalyticsRoute'
import { createBroadcastChannelPersistenceChangeAdapter } from '@/contexts/saved-tabs/infrastructure/browser/BroadcastChannelPersistenceChangeAdapter'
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

const subscribeViews = (reload: () => void) => {
  window.addEventListener('focus', reload)
  let unsubscribe: (() => void) | undefined
  try {
    unsubscribe = createBroadcastChannelPersistenceChangeAdapter().subscribe(
      ({ scopes }) => {
        if (scopes.includes('analyticsViews')) {
          reload()
        }
      },
    )
  } catch {
    // 通信経路が使えないブラウザでも再フォーカス時に再同期する。
  }
  return () => {
    window.removeEventListener('focus', reload)
    unsubscribe?.()
  }
}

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
    prepareDeleteUndo={prepareDeleteUndo}
    removeUrlFromStorage={removeUrlFromStorage}
    removeUrlRecordsFromStorage={removeUrlRecordsFromStorage}
  />
)
