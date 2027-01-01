import type { PersistenceChangePort } from '@/contexts/saved-tabs/application/ports/PersistenceChangePort'
import { repairPersistenceSnapshot } from '@/contexts/saved-tabs/domain/services/PersistenceSnapshotRepairer'
import {
  materializeSavedTabsSnapshot,
  queueSavedTabsRequests,
  SAVED_TABS_DOMAIN_STORE_NAMES,
} from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbSavedTabsSnapshot'
import { waitForIndexedDbTransaction } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbTransaction'
import { PERSISTENCE_STORE_NAMES } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/persistenceDatabaseSchema'
import { readIndexedDbRequestResult } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/PersistenceRecordDecoders'
import { decodePersistenceRevision } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/PersistenceRevision'

import { createSavedTabsWriter } from './createOwnedPersistence'
import { createSavedTabsWritePlan } from './IndexedDbSavedTabsSessionService'
import type { PersistenceBootstrapRuntime } from './persistenceBootstrapRuntime'

type Runtime = Pick<
  PersistenceBootstrapRuntime,
  'connectionManager' | 'operationGate'
>

/** 修復だけに使う。通常の読み込みは検査済みの snapshot reader を使うこと。 */
const readUncheckedSavedTabs = async ({
  connectionManager,
  operationGate,
}: Runtime) =>
  operationGate.runIndexedDbRead(async () => {
    const database = await connectionManager.open()
    const transaction = database.transaction(
      [...SAVED_TABS_DOMAIN_STORE_NAMES, PERSISTENCE_STORE_NAMES.metadata],
      'readonly',
    )
    const requests = queueSavedTabsRequests(transaction)
    const revision = transaction
      .objectStore(PERSISTENCE_STORE_NAMES.metadata)
      .get('revision')
    await waitForIndexedDbTransaction(transaction)
    return {
      revision: decodePersistenceRevision(readIndexedDbRequestResult(revision)),
      savedTabs: materializeSavedTabsSnapshot(requests),
    }
  })

/**
 * 読み込めなくなった保存データを修復する。利用者が明示的に選んだときだけ呼ぶ。
 *
 * 書き込みは通常の UnitOfWork を通るため、修復後の状態も commit 前に検査される。
 * 読み取り後に別の画面が更新していた場合は、revision の不一致で何も書かない。
 */
export const repairSavedTabs = async (
  runtime: Runtime,
  changePort?: PersistenceChangePort,
): Promise<void> => {
  const { revision, savedTabs } = await readUncheckedSavedTabs(runtime)
  const repaired = repairPersistenceSnapshot(savedTabs)
  if (!repaired) {
    throw new Error('Saved tabs contain a problem that cannot be repaired.')
  }
  // 別の画面が先に修復していれば、書き込むものはない。
  if (repaired === savedTabs) {
    return
  }
  await createSavedTabsWriter(runtime, changePort).commit(
    createSavedTabsWritePlan(savedTabs, repaired),
    { durability: 'strict', expectedRevision: revision },
  )
}
