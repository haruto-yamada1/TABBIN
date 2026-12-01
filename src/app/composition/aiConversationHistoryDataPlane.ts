import { createIndexedDbAiConversationHistoryDataPlane } from '@/contexts/ai-chat/infrastructure/IndexedDbConversationHistoryRepository'
import type {
  AiConversationHistoryData,
  AiConversationHistoryDataPlane,
} from '@/contexts/ai-chat/public-api'
import { restrictPersistenceUnitOfWork } from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import { createBroadcastChannelPersistenceChangeAdapter } from '@/contexts/saved-tabs/infrastructure/browser/BroadcastChannelPersistenceChangeAdapter'
import { createSystemIdGenerator } from '@/contexts/saved-tabs/infrastructure/browser/SystemIdGeneratorAdapter'
import { createNotifyingPersistenceV2UnitOfWork } from '@/contexts/saved-tabs/infrastructure/composition/createNotifyingPersistenceV2UnitOfWork'
import { getPersistenceBootstrapRuntime } from '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import { getChromeStorageLocal } from '@/lib/browser/chrome-storage'
import { logger } from '@/lib/logging/logger'

const createProductionIndexedDbDataPlane =
  (): AiConversationHistoryDataPlane => {
    const runtime = getPersistenceBootstrapRuntime()
    const snapshotReader = new IndexedDbPersistenceSnapshotReader(
      runtime.connectionManager,
      runtime.operationGate,
    )
    return createIndexedDbAiConversationHistoryDataPlane({
      reader: {
        readConsistentSnapshot: async () =>
          snapshotReader.readAiConversationSnapshot(),
      },
      selectionStorage: {
        get: async (keys) =>
          getChromeStorageLocal()?.get(
            typeof keys === 'string' ? keys : [...keys],
          ) ?? {},
        set: async (values) => getChromeStorageLocal()?.set(values),
      },
      unitOfWork: restrictPersistenceUnitOfWork(
        createNotifyingPersistenceV2UnitOfWork({
          changePort: createBroadcastChannelPersistenceChangeAdapter(),
          idGenerator: createSystemIdGenerator(),
          onNotificationFailure: (diagnostic) => {
            logger.error(
              'persistence_notification_failed_after_commit',
              diagnostic,
            )
          },
          unitOfWork: new IndexedDbPersistenceUnitOfWork(
            runtime.connectionManager,
            runtime.operationGate,
          ),
        }),
        ['conversations', 'messages'],
      ),
    })
  }

let productionDataPlane: AiConversationHistoryDataPlane | undefined

const getAiConversationHistoryDataPlane =
  (): AiConversationHistoryDataPlane => {
    productionDataPlane ??= createProductionIndexedDbDataPlane()
    return productionDataPlane
  }

const resetAiConversationHistoryDataPlaneForTesting = (): void => {
  productionDataPlane = undefined
}

export type { AiConversationHistoryData, AiConversationHistoryDataPlane }
export {
  createIndexedDbAiConversationHistoryDataPlane,
  getAiConversationHistoryDataPlane,
  resetAiConversationHistoryDataPlaneForTesting,
}
