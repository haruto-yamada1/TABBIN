import { createSavedTabsOrganizationService } from '@/contexts/saved-tabs/application/services/SavedTabsOrganizationService'
import type { SavedTabsOrganizationService } from '@/contexts/saved-tabs/application/services/SavedTabsOrganizationService'
import { createSystemIdGenerator } from '@/contexts/saved-tabs/infrastructure/browser/SystemIdGeneratorAdapter'
import { createOrganizationWriter } from '@/contexts/saved-tabs/infrastructure/composition/createOwnedPersistence'
import { getPersistenceBootstrapRuntime } from '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'

let productionService: SavedTabsOrganizationService | undefined

export const getSavedTabsOrganizationService =
  (): SavedTabsOrganizationService => {
    if (productionService === undefined) {
      const runtime = getPersistenceBootstrapRuntime()
      const idGenerator = createSystemIdGenerator()
      productionService = createSavedTabsOrganizationService({
        clock: { now: () => Date.now() },
        idGenerator,
        mutationCoordinator: createOrganizationWriter(runtime, idGenerator),
        snapshotReader: new IndexedDbPersistenceSnapshotReader(
          runtime.connectionManager,
          runtime.operationGate,
        ),
      })
    }
    return productionService
  }
