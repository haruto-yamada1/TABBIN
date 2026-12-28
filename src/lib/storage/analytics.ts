import { getAnalyticsViewsDataPlane } from '@/app/composition/analyticsViewsDataPlane'
import type {
  AnalyticsQuery,
  SavedAnalyticsView,
} from '@/contexts/analytics/public-api'
import {
  createSavedAnalyticsViewsService,
  createSavedAnalyticsViewWithIdentity,
} from '@/contexts/analytics/public-api'

const HEX_RADIX_AS = 16

export type { SavedAnalyticsView } from '@/contexts/analytics/public-api'

export const createSavedAnalyticsView = ({
  name,
  now = Date.now(),
  query,
}: {
  name: string
  now?: number
  query: AnalyticsQuery
}): SavedAnalyticsView =>
  createSavedAnalyticsViewWithIdentity({
    name,
    now,
    query,
    id: `analytics-view-${now}-${Math.random().toString(HEX_RADIX_AS).slice(2)}`,
  })

export const loadSavedAnalyticsViews = async () =>
  createSavedAnalyticsViewsService(getAnalyticsViewsDataPlane()).load()
export const saveSavedAnalyticsViews = async (views: SavedAnalyticsView[]) =>
  createSavedAnalyticsViewsService(getAnalyticsViewsDataPlane()).save(views)
export const deleteSavedAnalyticsView = async (viewId: string) =>
  createSavedAnalyticsViewsService(getAnalyticsViewsDataPlane()).remove(viewId)
