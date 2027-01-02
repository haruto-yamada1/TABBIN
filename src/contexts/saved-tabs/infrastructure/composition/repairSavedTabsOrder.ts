import type { PersistenceChangePort } from '@/contexts/saved-tabs/application/ports/PersistenceChangePort'
import { PersistenceRevisionConflictError } from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import { repairOverlappingCustomOrders } from '@/contexts/saved-tabs/domain/services/CustomOrderRepairer'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'

import { createSavedTabsWriter } from './createOwnedPersistence'
import { createSavedTabsWritePlan } from './IndexedDbSavedTabsSessionService'
import type { PersistenceBootstrapRuntime } from './persistenceBootstrapRuntime'

const MAX_ATTEMPTS = 3

/**
 * 番号が重なった並び順を直し、書き込んだかどうかを返す (#1316)。
 *
 * 毎回、最新の保存内容から計算し直すため、途中で別の保存があっても、その内容を
 * 上書きせずにやり直せる。直すものがなければ何も書かない。
 */
export const repairSavedTabsOrder = async (
  runtime: Pick<
    PersistenceBootstrapRuntime,
    'connectionManager' | 'operationGate'
  >,
  changePort?: PersistenceChangePort,
): Promise<boolean> => {
  const reader = new IndexedDbPersistenceSnapshotReader(
    runtime.connectionManager,
    runtime.operationGate,
  )
  const attempt = async (remaining: number): Promise<boolean> => {
    const { revision, savedTabs } = await reader.readVerifiedSavedTabsSnapshot()
    const repaired = repairOverlappingCustomOrders(savedTabs)
    if (repaired === savedTabs) {
      return false
    }
    try {
      await createSavedTabsWriter(runtime, changePort).commit(
        createSavedTabsWritePlan(savedTabs, repaired),
        { expectedRevision: revision },
      )
      return true
    } catch (error) {
      if (remaining > 1 && error instanceof PersistenceRevisionConflictError) {
        return attempt(remaining - 1)
      }
      throw error
    }
  }
  return attempt(MAX_ATTEMPTS)
}
