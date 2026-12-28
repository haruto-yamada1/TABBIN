import { createIndexedDbAnalyticsViewsDataPlane } from '@/contexts/analytics/infrastructure/IndexedDbAnalyticsViewsRepository'
import type { AnalyticsViewsDataPlane } from '@/contexts/analytics/public-api'
import { createAnalyticsViewsPersistence } from '@/contexts/saved-tabs/infrastructure/composition/createOwnedPersistence'

const createProductionIndexedDbDataPlane = (): AnalyticsViewsDataPlane =>
  createIndexedDbAnalyticsViewsDataPlane(createAnalyticsViewsPersistence())

let productionDataPlane: AnalyticsViewsDataPlane | undefined

const getAnalyticsViewsDataPlane = (): AnalyticsViewsDataPlane => {
  productionDataPlane ??= createProductionIndexedDbDataPlane()
  return productionDataPlane
}

const resetAnalyticsViewsDataPlaneForTesting = (): void => {
  productionDataPlane = undefined
}

export type { AnalyticsViewsDataPlane }
export {
  createIndexedDbAnalyticsViewsDataPlane,
  getAnalyticsViewsDataPlane,
  resetAnalyticsViewsDataPlaneForTesting,
}
