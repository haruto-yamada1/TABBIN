import type { SemanticSearchSourcePort } from '@/contexts/saved-tabs/application/ports/SemanticSearchSourcePort'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbSavedTabsQueryAdapter } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbSavedTabsQueryAdapter'
import { waitForIndexedDbTransaction } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbTransaction'
import { PERSISTENCE_STORE_NAMES } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/persistenceDatabaseSchema'
import { readIndexedDbRequestResult } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/PersistenceRecordDecoders'
import { decodePersistenceRevision } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/PersistenceRevision'

import type { PersistenceBootstrapRuntime } from './persistenceBootstrapRuntime'

export const createSemanticSearchSource = (
  runtime: PersistenceBootstrapRuntime,
): SemanticSearchSourcePort => {
  const queries = new IndexedDbSavedTabsQueryAdapter(
    new IndexedDbPersistenceSnapshotReader(
      runtime.connectionManager,
      runtime.operationGate,
    ),
  )
  return {
    read: async () => queries.readInitialLoad(),
    // Use the same barrier as source writers. Only the revision check and
    // derived transaction take the exclusive lock, never Ollama inference.
    commitIfCurrent: async (revision, action) => {
      await runtime.bootstrap.ready()
      return runtime.coordination.runExclusive(async () => {
        const database = await runtime.connectionManager.open()
        const store = PERSISTENCE_STORE_NAMES.metadata
        const transaction = database.transaction(store, 'readonly')
        const request = transaction.objectStore(store).get('revision')
        await waitForIndexedDbTransaction(transaction)
        if (
          decodePersistenceRevision(readIndexedDbRequestResult(request)) !==
          revision
        ) {
          return undefined
        }
        return action()
      })
    },
  }
}
