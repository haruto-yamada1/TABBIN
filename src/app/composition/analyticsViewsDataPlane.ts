import { createIndexedDbAnalyticsViewsDataPlane } from '@/contexts/analytics/infrastructure/IndexedDbAnalyticsViewsRepository'
import type { AnalyticsViewsDataPlane } from '@/contexts/analytics/public-api'
import { restrictPersistenceUnitOfWork } from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import { createBroadcastChannelPersistenceChangeAdapter } from '@/contexts/saved-tabs/infrastructure/browser/BroadcastChannelPersistenceChangeAdapter'
import { createSystemIdGenerator } from '@/contexts/saved-tabs/infrastructure/browser/SystemIdGeneratorAdapter'
import { createNotifyingPersistenceV2UnitOfWork } from '@/contexts/saved-tabs/infrastructure/composition/createNotifyingPersistenceV2UnitOfWork'
import { getPersistenceBootstrapRuntime } from '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import { logger } from '@/lib/logging/logger'

const createProductionIndexedDbDataPlane = (): AnalyticsViewsDataPlane => {
  const runtime = getPersistenceBootstrapRuntime()
  const reader = new IndexedDbPersistenceSnapshotReader(
    runtime.connectionManager,
    runtime.operationGate,
  )
  const unitOfWork = createNotifyingPersistenceV2UnitOfWork({
    changePort: createBroadcastChannelPersistenceChangeAdapter(),
    idGenerator: createSystemIdGenerator(),
    onNotificationFailure: (diagnostic) => {
      logger.error('persistence_notification_failed_after_commit', diagnostic)
    },
    unitOfWork: new IndexedDbPersistenceUnitOfWork(
      runtime.connectionManager,
      runtime.operationGate,
    ),
  })
  return createIndexedDbAnalyticsViewsDataPlane({
    reader: {
      readConsistentSnapshot: async () => reader.readAnalyticsViewsSnapshot(),
    },
    unitOfWork: restrictPersistenceUnitOfWork(unitOfWork, ['analyticsViews']),
  })
}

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
