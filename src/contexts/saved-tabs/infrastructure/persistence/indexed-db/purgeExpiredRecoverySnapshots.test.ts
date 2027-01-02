import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'

import { IndexedDbConnectionManager } from './IndexedDbConnectionManager'
import { PERSISTENCE_STORE_NAMES } from './persistenceDatabaseSchema'
import { purgeExpiredRecoverySnapshots } from './purgeExpiredRecoverySnapshots'

const NOW = 1_000
const REVISION = 12
const STORE_NAMES = [
  PERSISTENCE_STORE_NAMES.metadata,
  PERSISTENCE_STORE_NAMES.recoverySnapshots,
]

let connectionManager: IndexedDbConnectionManager

const seed = async (records: readonly object[]): Promise<void> => {
  const database = await connectionManager.open()
  const transaction = database.transaction(STORE_NAMES, 'readwrite')
  transaction
    .objectStore(PERSISTENCE_STORE_NAMES.metadata)
    .put({ key: 'revision', value: REVISION })
  for (const record of records) {
    transaction
      .objectStore(PERSISTENCE_STORE_NAMES.recoverySnapshots)
      .put(record)
  }
  await new Promise<void>((resolve, reject) => {
    transaction.addEventListener('complete', () => {
      resolve()
    })
    transaction.addEventListener('abort', () => {
      reject(transaction.error ?? new Error('seed aborted'))
    })
  })
}

const readStored = async () => {
  const database = await connectionManager.open()
  const transaction = database.transaction(STORE_NAMES, 'readonly')
  const snapshots = transaction
    .objectStore(PERSISTENCE_STORE_NAMES.recoverySnapshots)
    .getAll()
  const revision = transaction
    .objectStore(PERSISTENCE_STORE_NAMES.metadata)
    .get('revision')
  await new Promise<void>((resolve) => {
    transaction.addEventListener('complete', () => {
      resolve()
    })
  })
  return {
    revision: revision.result as unknown,
    snapshots: snapshots.result as unknown,
  }
}

const purge = async (
  operationGate = createReadyPersistenceOperationGateStub(),
): Promise<void> =>
  purgeExpiredRecoverySnapshots({ connectionManager, operationGate }, NOW)

beforeEach(() => {
  connectionManager = new IndexedDbConnectionManager({
    indexedDb: new IDBFactory(),
  })
})

afterEach(() => {
  connectionManager.close()
})

describe('purgeExpiredRecoverySnapshots', () => {
  it('期限ちょうどまでの控えを消し、期限内の控えと revision は変えない', async () => {
    const available = { data: { marker: 'keep' }, expiresAt: NOW + 1, id: 'a' }
    await seed([
      available,
      { data: { marker: 'private' }, expiresAt: NOW, id: 'b' },
      { data: { marker: 'private' }, expiresAt: NOW - 1, id: 'c' },
    ])

    await purge()

    await expect(readStored()).resolves.toEqual({
      revision: { key: 'revision', value: REVISION },
      snapshots: [available],
    })
  })

  it('本体が壊れて読めない控えも、期限を過ぎれば消す', async () => {
    await seed([{ expiresAt: NOW - 1, id: 'corrupt', serializedBytes: -1 }])

    await purge()

    await expect(readStored()).resolves.toMatchObject({ snapshots: [] })
  })

  it('期限を判定できない控えは残す', async () => {
    const unknownExpiry = { expiresAt: 'unknown', id: 'unknown' }
    await seed([unknownExpiry, { expiresAt: NOW - 1, id: 'expired' }])

    await purge()

    await expect(readStored()).resolves.toMatchObject({
      snapshots: [unknownExpiry],
    })
  })

  it('控えがなくても失敗しない', async () => {
    await expect(purge()).resolves.toBeUndefined()
  })

  it('保存データの排他に従い、使えない間は何も消さない', async () => {
    await seed([{ expiresAt: NOW - 1, id: 'expired' }])
    const runIndexedDbWrite = vi.fn(async () => {
      throw new Error('gate closed')
    })

    await expect(
      purge({
        ...createReadyPersistenceOperationGateStub(),
        runIndexedDbWrite,
      }),
    ).rejects.toThrow('gate closed')
    await expect(readStored()).resolves.toMatchObject({
      snapshots: [{ id: 'expired' }],
    })
  })
})
