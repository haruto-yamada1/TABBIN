import type { PersistenceOperationGatePort } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'

import type { IndexedDbConnectionManager } from './IndexedDbConnectionManager'
import { queueIndexedDbTransaction } from './IndexedDbTransaction'
import { PERSISTENCE_STORE_NAMES } from './persistenceDatabaseSchema'

type PurgeExpiredRecoverySnapshotsDeps = {
  readonly connectionManager: IndexedDbConnectionManager
  readonly operationGate: PersistenceOperationGatePort
}

/**
 * 期限を過ぎた控えを消す (#1350)。
 *
 * 索引のキーだけを読む。控えの本体は最大 128 MiB あり、壊れていても消せる必要がある。
 * 期限切れの控えはどの画面からも読めないため、revision は進めない。進めると、
 * 確認中の取り込みや「元に戻す」が競合として失敗する。
 */
export const purgeExpiredRecoverySnapshots = async (
  { connectionManager, operationGate }: PurgeExpiredRecoverySnapshotsDeps,
  now: number,
): Promise<void> => {
  await operationGate.runIndexedDbWrite(async () => {
    const database = await connectionManager.open()
    await queueIndexedDbTransaction(
      {
        database,
        mode: 'readwrite',
        storeNames: [PERSISTENCE_STORE_NAMES.recoverySnapshots],
      },
      (transaction) => {
        const snapshots = transaction.objectStore(
          PERSISTENCE_STORE_NAMES.recoverySnapshots,
        )
        const request = snapshots.index('expiresAt').openKeyCursor()
        request.addEventListener('success', () => {
          const cursor = request.result
          // 期限の早い順に並ぶ。`listAvailable` が隠す条件（expiresAt <= now）と揃える。
          if (typeof cursor?.key !== 'number' || cursor.key > now) {
            return
          }
          snapshots.delete(cursor.primaryKey)
          cursor.continue()
        })
      },
    )
  })
}
