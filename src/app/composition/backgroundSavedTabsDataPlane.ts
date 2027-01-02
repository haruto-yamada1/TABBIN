import { createSavedTabsWriter } from '@/contexts/saved-tabs/infrastructure/composition/createOwnedPersistence'
import { IndexedDbSavedTabsSessionService } from '@/contexts/saved-tabs/infrastructure/composition/IndexedDbSavedTabsSessionService'
import { getPersistenceBootstrapRuntime } from '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'

import type { BackgroundSavedTabsDataPlane } from './backgroundSavedTabsDataPlaneTypes'
import { createBackgroundSavedTabsIndexedDbDataPlane } from './backgroundSavedTabsIndexedDbDataPlane'

export { createChromeOpenTabsAdapter as createBackgroundOpenTabsSource } from '@/contexts/saved-tabs/infrastructure/browser/ChromeOpenTabsAdapter'

export type {
  BackgroundSavedTabInput,
  BackgroundSavedTabsDataPlane,
  SavedTabsAnalyticsMetric,
  SavedTabsAnalyticsRecord,
  SavedTabsInsightRecord,
} from './backgroundSavedTabsDataPlaneTypes'

const createProductionBackgroundSavedTabsDataPlane =
  (): BackgroundSavedTabsDataPlane => {
    const runtime = getPersistenceBootstrapRuntime()
    const snapshotReader = new IndexedDbPersistenceSnapshotReader(
      runtime.connectionManager,
      runtime.operationGate,
    )
    return createBackgroundSavedTabsIndexedDbDataPlane({
      hasAnySavedUrl: async (urls) => snapshotReader.hasAnySavedUrl(urls),
      hasHiddenUrl: async () => snapshotReader.hasUrlWithoutMembership(),
      idGenerator: () => crypto.randomUUID(),
      now: () => Date.now(),
      readExpiredUrls: async () => snapshotReader.readExpiredUrls(),
      readSnapshot: async () => snapshotReader.readVerifiedSavedTabsSnapshot(),
      session: new IndexedDbSavedTabsSessionService({
        readWithExpiredUrls: async () =>
          snapshotReader.readVerifiedSavedTabsWithExpiredUrls(),
        snapshotReaderPort: snapshotReader,
        unitOfWorkPort: createSavedTabsWriter(runtime),
      }),
      waitForHiddenUrls: async () => snapshotReader.waitForOrphanUrls(),
    })
  }

let productionDataPlane: BackgroundSavedTabsDataPlane | undefined

export const getBackgroundSavedTabsDataPlane =
  (): BackgroundSavedTabsDataPlane => {
    productionDataPlane ??= createProductionBackgroundSavedTabsDataPlane()
    return productionDataPlane
  }

export const resetBackgroundSavedTabsDataPlaneForTesting = (): void => {
  productionDataPlane = undefined
}
