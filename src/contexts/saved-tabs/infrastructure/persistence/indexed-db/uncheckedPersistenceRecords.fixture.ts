import type { PersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'

import type { IndexedDbConnectionManager } from './IndexedDbConnectionManager'
import { waitForIndexedDbTransaction } from './IndexedDbTransaction'
import { PERSISTENCE_STORE_NAMES } from './persistenceDatabaseSchema'

const STORE_KEYS = [
  'categories',
  'collections',
  'groups',
  'memberships',
  'urls',
] as const satisfies readonly (keyof PersistenceV2Snapshot)[]

/**
 * commit 前の検査を通さずに記録を書く。検査がなかった版で壊れた利用者の
 * データを再現するときだけ使う。
 */
export const writeUncheckedPersistenceRecords = async (
  manager: IndexedDbConnectionManager,
  records: Partial<PersistenceV2Snapshot>,
): Promise<void> => {
  const database = await manager.open()
  const transaction = database.transaction(
    STORE_KEYS.map((key) => PERSISTENCE_STORE_NAMES[key]),
    'readwrite',
  )
  for (const key of STORE_KEYS) {
    const store = transaction.objectStore(PERSISTENCE_STORE_NAMES[key])
    for (const record of records[key] ?? []) {
      store.put(record)
    }
  }
  await waitForIndexedDbTransaction(transaction)
}
