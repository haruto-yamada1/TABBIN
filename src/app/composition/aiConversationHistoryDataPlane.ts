import { createIndexedDbAiConversationHistoryDataPlane } from '@/contexts/ai-chat/infrastructure/IndexedDbConversationHistoryRepository'
import type {
  AiConversationHistoryData,
  AiConversationHistoryDataPlane,
} from '@/contexts/ai-chat/public-api'
import { createAiConversationPersistence } from '@/contexts/saved-tabs/infrastructure/composition/createOwnedPersistence'
import { getChromeStorageLocal } from '@/lib/browser/chrome-storage'

const createProductionIndexedDbDataPlane =
  (): AiConversationHistoryDataPlane => {
    return createIndexedDbAiConversationHistoryDataPlane({
      ...createAiConversationPersistence(),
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

const resetAiConversationHistoryDataPlaneForTesting = (): void => {
  productionDataPlane = undefined
}

export type { AiConversationHistoryData, AiConversationHistoryDataPlane }
export {
  createIndexedDbAiConversationHistoryDataPlane,
  getAiConversationHistoryDataPlane,
  resetAiConversationHistoryDataPlaneForTesting,
}
