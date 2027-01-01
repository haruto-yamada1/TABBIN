import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it, vi } from 'vitest'

import { createPersistenceBootstrapRuntime } from '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime'
import { repairSavedTabs } from '@/contexts/saved-tabs/infrastructure/composition/repairSavedTabs'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { waitForIndexedDbTransaction } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbTransaction'
import { PERSISTENCE_STORE_NAMES } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/persistenceDatabaseSchema'
import { writeUncheckedPersistenceRecords } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/uncheckedPersistenceRecords.fixture'
import { createExamplePersistenceFixture } from '@/test/fixtures/persistenceBrowserFixtures'

const createRepairFixture = (databaseName: string) => {
  const manager = new IndexedDbConnectionManager({
    databaseName,
    indexedDb: new IDBFactory(),
  })
  const runtime = createPersistenceBootstrapRuntime({
    connectionManager: manager,
    coordination: {
      runExclusive: async (operation) => operation(),
      runShared: async (operation) => operation(),
    },
  })
  const publish = vi.fn(async () => undefined)
  return {
    manager,
    publish,
    reader: new IndexedDbPersistenceSnapshotReader(
      manager,
      runtime.operationGate,
    ),
    repair: async () =>
      repairSavedTabs(runtime, { publish, subscribe: () => () => undefined }),
    runtime,
  }
}

describe('corrupt persistence recovery', () => {
  it.each(['missing-url', 'nonnumeric-date'])(
    '%s reports recovery and retry cannot hide unresolved corruption',
    async (scenario) => {
      const manager = new IndexedDbConnectionManager({
        databaseName: scenario,
        indexedDb: new IDBFactory(),
      })
      const runtime = createPersistenceBootstrapRuntime({
        connectionManager: manager,
        coordination: {
          runExclusive: async (operation) => operation(),
          runShared: async (operation) => operation(),
        },
      })
      const database = await manager.open()
      const fixture = createExamplePersistenceFixture(1)
      const write = database.transaction(
        Object.values(PERSISTENCE_STORE_NAMES),
        'readwrite',
      )
      for (const row of fixture.collections) {
        write.objectStore(PERSISTENCE_STORE_NAMES.collections).put(row)
      }
      for (const row of fixture.memberships) {
        write.objectStore(PERSISTENCE_STORE_NAMES.memberships).put(row)
      }
      if (scenario === 'nonnumeric-date') {
        for (const row of fixture.urls) {
          write.objectStore(PERSISTENCE_STORE_NAMES.urls).put({
            ...row,
            firstSavedAt: 'private-invalid-date',
          })
        }
      }
      await waitForIndexedDbTransaction(write)
      const reader = new IndexedDbPersistenceSnapshotReader(
        manager,
        runtime.operationGate,
      )

      const expectedError =
        scenario === 'missing-url'
          ? /failed integrity validation/
          : /invalid persistence record/
      await expect(reader.readVerifiedSavedTabsSnapshot()).rejects.toThrow(
        expectedError,
      )
      expect(runtime.recovery.getSnapshot()).toEqual({
        errorCode: 'PERSISTENCE_RECOVERY_REQUIRED',
        status: 'unavailable',
      })
      await expect(runtime.recovery.retry()).rejects.toThrow(expectedError)
      expect(runtime.recovery.getSnapshot().status).toBe('unavailable')
      const reopened = await manager.open()
      const repair = reopened.transaction(
        PERSISTENCE_STORE_NAMES.urls,
        'readwrite',
      )
      for (const row of fixture.urls) {
        repair.objectStore(PERSISTENCE_STORE_NAMES.urls).put(row)
      }
      await waitForIndexedDbTransaction(repair)
      await expect(runtime.recovery.retry()).resolves.toBeUndefined()
      expect(runtime.recovery.getSnapshot().status).toBe('available')
      manager.close()
    },
  )

  it('同じ URL が重複して読めなくなったデータを、修復して読み込める (#1268)', async () => {
    const { manager, publish, reader, repair, runtime } =
      createRepairFixture('repair-duplicates')
    const saved = createExamplePersistenceFixture(2)
    await writeUncheckedPersistenceRecords(manager, {
      ...saved,
      // 修正前の「元に戻す」が残した、所属のない2件目の記録。
      urls: [
        ...saved.urls,
        ...saved.urls.slice(0, 1).map((url) => ({
          ...url,
          id: 'resaved',
          firstSavedAt: 100,
          lastSavedAt: 100,
          updatedAt: 100,
        })),
      ],
    })
    await expect(reader.readVerifiedSavedTabsSnapshot()).rejects.toThrow(
      /failed integrity validation/,
    )
    expect(runtime.recovery.getSnapshot()).toEqual({
      canRepair: true,
      errorCode: 'PERSISTENCE_RECOVERY_REQUIRED',
      status: 'unavailable',
    })
    await expect(runtime.recovery.retry()).rejects.toThrow(
      /failed integrity validation/,
    )

    await repair()
    await runtime.recovery.retry()

    expect(runtime.recovery.getSnapshot().status).toBe('available')
    const { revision, savedTabs } = await reader.readVerifiedSavedTabsSnapshot()
    expect(revision).toBe(1)
    expect(savedTabs.urls.map(({ id }) => id).toSorted()).toEqual(
      saved.urls.map(({ id }) => id).toSorted(),
    )
    expect(savedTabs.memberships).toEqual(saved.memberships)
    // 開いている他の画面にも、読み直しを知らせる。
    expect(publish).toHaveBeenCalledOnce()

    // 別の画面が修復済みなら、もう一度押しても書き込まない。
    await repair()
    await expect(reader.readVerifiedSavedTabsSnapshot()).resolves.toMatchObject(
      { revision },
    )
    manager.close()
  })

  it('日時の前後が逆転して読めなくなったデータを、URL を失わずに修復する (#1310)', async () => {
    const { manager, reader, repair, runtime } =
      createRepairFixture('repair-timestamps')
    const saved = createExamplePersistenceFixture(3)
    // 時計が戻った状態での更新を再現し、どの記録も作成より前に更新する。
    await writeUncheckedPersistenceRecords(manager, {
      collections: saved.collections.map((collection) => ({
        ...collection,
        createdAt: collection.updatedAt + 5000,
      })),
      memberships: saved.memberships.map((membership) => ({
        ...membership,
        addedAt: membership.updatedAt + 5000,
      })),
      urls: saved.urls.map((url) => ({
        ...url,
        firstSavedAt: url.lastSavedAt + 5000,
      })),
    })
    await expect(reader.readVerifiedSavedTabsSnapshot()).rejects.toThrow(
      /failed integrity validation/,
    )
    expect(runtime.recovery.getSnapshot()).toEqual({
      canRepair: true,
      errorCode: 'PERSISTENCE_RECOVERY_REQUIRED',
      status: 'unavailable',
    })

    await repair()
    await runtime.recovery.retry()

    expect(runtime.recovery.getSnapshot().status).toBe('available')
    const { savedTabs } = await reader.readVerifiedSavedTabsSnapshot()
    expect(savedTabs.urls.map(({ url }) => url)).toEqual(
      saved.urls.map(({ url }) => url),
    )
    expect(savedTabs.urls.map(({ lastSavedAt }) => lastSavedAt)).toEqual(
      saved.urls.map(({ lastSavedAt }) => lastSavedAt + 5000),
    )
    expect(savedTabs.memberships).toHaveLength(saved.memberships.length)
    manager.close()
  })

  it('自動で直せない問題には修復を案内せず、データも変えない', async () => {
    const { manager, publish, reader, repair, runtime } =
      createRepairFixture('repair-unsupported')
    const { collections, memberships } = createExamplePersistenceFixture(1)
    await writeUncheckedPersistenceRecords(manager, {
      collections,
      memberships,
    })
    await expect(reader.readVerifiedSavedTabsSnapshot()).rejects.toThrow(
      /failed integrity validation/,
    )

    expect(runtime.recovery.getSnapshot()).not.toHaveProperty('canRepair')
    await expect(repair()).rejects.toThrow('cannot be repaired')

    const database = await manager.open()
    const read = database.transaction(
      [PERSISTENCE_STORE_NAMES.memberships, PERSISTENCE_STORE_NAMES.metadata],
      'readonly',
    )
    const stored = read
      .objectStore(PERSISTENCE_STORE_NAMES.memberships)
      .getAll()
    const metadata = read.objectStore(PERSISTENCE_STORE_NAMES.metadata).getAll()
    await waitForIndexedDbTransaction(read)
    expect(stored.result).toEqual(memberships)
    expect(metadata.result).toEqual([])
    expect(publish).not.toHaveBeenCalled()
    manager.close()
  })
})
