import { createIndexedDbAiConversationHistoryDataPlane } from '@/contexts/ai-chat/infrastructure/IndexedDbConversationHistoryRepository'
import type {
  AiConversationHistoryData,
  AiConversationHistoryDataPlane,
} from '@/contexts/ai-chat/public-api'
import { PersistenceRevisionConflictError } from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import { createAiConversationPersistence } from '@/contexts/saved-tabs/infrastructure/composition/createOwnedPersistence'
import { getChromeStorageLocal } from '@/lib/browser/chrome-storage'

import { subscribePersistenceScope } from './subscribePersistenceScope'

const createProductionIndexedDbDataPlane =
  (): AiConversationHistoryDataPlane => {
    return createIndexedDbAiConversationHistoryDataPlane({
      ...createAiConversationPersistence(),
      isRevisionConflict: (error) =>
        error instanceof PersistenceRevisionConflictError,
      selectionStorage: {
        get: async (keys) =>
          getChromeStorageLocal()?.get(
            typeof keys === 'string' ? keys : [...keys],
          ) ?? {},
        set: async (values) => getChromeStorageLocal()?.set(values),
      },
    })
  }

let productionDataPlane: AiConversationHistoryDataPlane | undefined

const getAiConversationHistoryDataPlane =
  (): AiConversationHistoryDataPlane => {
    productionDataPlane ??= createProductionIndexedDbDataPlane()
    return productionDataPlane
  }

const subscribeAiConversationHistory = (listener: () => void): (() => void) =>
  subscribePersistenceScope('conversations', listener)

const resetAiConversationHistoryDataPlaneForTesting = (): void => {
  productionDataPlane = undefined
}

export type { AiConversationHistoryData, AiConversationHistoryDataPlane }
export {
  createIndexedDbAiConversationHistoryDataPlane,
  getAiConversationHistoryDataPlane,
  resetAiConversationHistoryDataPlaneForTesting,
  subscribeAiConversationHistory,
}
