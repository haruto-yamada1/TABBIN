import { IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PersistenceRevisionConflictError } from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import { repairSavedTabsOrder } from '@/contexts/saved-tabs/infrastructure/composition/repairSavedTabsOrder'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import {
  createCustomCollectionFixture,
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

const managers: IndexedDbConnectionManager[] = []
const urlIds = ['url-a', 'url-b', 'url-c']

const createFixture = async (
  projectOrders: readonly number[],
  urlOrders: readonly number[],
) => {
  const connectionManager = new IndexedDbConnectionManager({
    databaseName: 'custom-order-repair',
    indexedDb: new IDBFactory(),
  })
  managers.push(connectionManager)
  const operationGate = createReadyPersistenceOperationGateStub()
  const unitOfWork = new IndexedDbPersistenceUnitOfWork(
    connectionManager,
    operationGate,
  )
  await unitOfWork.commit({
    collections: {
      put: projectOrders.map((sortOrder, index) =>
        createCustomCollectionFixture(
          `project-${index}`,
          `Project ${index}`,
          1,
          sortOrder,
        ),
      ),
    },
    memberships: {
      put: urlOrders.map((sortOrder, index) => ({
        ...createMembershipFixture(
          'project-0',
          urlIds[index] ?? '',
          1,
          sortOrder,
        ),
        notes: `memo ${index}`,
      })),
    },
    urls: {
      put: urlIds.map((id) =>
        createUrlFixture(id, `https://${id}.example/`, id, 1),
      ),
    },
  })
  const reader = new IndexedDbPersistenceSnapshotReader(
    connectionManager,
    operationGate,
  )
  const publish = vi.fn(async () => undefined)
  return {
    publish,
    read: async () => reader.readVerifiedSavedTabsSnapshot(),
    repair: async () =>
      repairSavedTabsOrder(
        { connectionManager, operationGate },
        { publish, subscribe: () => () => undefined },
      ),
    unitOfWork,
  }
}

describe('番号が重なった Custom モードの並び順の修復 (#1316)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    for (const manager of managers.splice(0)) {
      manager.close()
    }
  })

  it('1 回の書き込みで直し、もう一度呼んでも何も書かない', async () => {
    const { publish, read, repair } = await createFixture([0, 1, 0], [1, 0, 0])
    const before = await read()

    await expect(repair()).resolves.toBe(true)

    const repaired = await read()
    expect(repaired.revision).toBe(before.revision + 1)
    expect(repaired.savedTabs).toEqual({
      ...before.savedTabs,
      collections: before.savedTabs.collections.map((collection, index) => ({
        ...collection,
        sortOrder: [0, 2, 1][index],
      })),
      memberships: before.savedTabs.memberships.map((membership, index) => ({
        ...membership,
        sortOrder: [2, 0, 1][index],
      })),
    })
    expect(publish).toHaveBeenCalledOnce()

    await expect(repair()).resolves.toBe(false)
    expect(await read()).toEqual(repaired)
    expect(publish).toHaveBeenCalledOnce()
  })

  it('番号が重なっていなければ、欠番や間隔があっても書き込まない', async () => {
    const { publish, read, repair } = await createFixture(
      [1024, 3, 7],
      [5, 2048, 0],
    )
    const before = await read()

    await expect(repair()).resolves.toBe(false)

    expect(await read()).toEqual(before)
    expect(publish).not.toHaveBeenCalled()
  })

  it('読み取りの後に別の保存があれば、その内容を残して最新の並びから直す', async () => {
    const { read, repair, unitOfWork } = await createFixture(
      [0, 0, 1],
      [0, 1, 2],
    )
    const commit = vi.spyOn(IndexedDbPersistenceUnitOfWork.prototype, 'commit')
    commit.mockImplementationOnce(async () => {
      commit.mockRestore()
      await unitOfWork.commit({
        collections: {
          put: [
            createCustomCollectionFixture('project-3', 'Saved later', 2, 3),
          ],
        },
      })
      throw new PersistenceRevisionConflictError(1, 2)
    })

    await expect(repair()).resolves.toBe(true)

    expect(
      (await read()).savedTabs.collections.map(({ id, name, sortOrder }) => [
        id,
        name,
        sortOrder,
      ]),
    ).toEqual([
      ['project-0', 'Project 0', 0],
      ['project-1', 'Project 1', 1],
      ['project-2', 'Project 2', 2],
      ['project-3', 'Saved later', 3],
    ])
  })

  it('競合が続けば 3 回で止め、保存内容は変えない', async () => {
    const { read, repair } = await createFixture([0, 0], [0, 1, 2])
    const before = await read()
    const commit = vi
      .spyOn(IndexedDbPersistenceUnitOfWork.prototype, 'commit')
      .mockRejectedValue(new PersistenceRevisionConflictError(1, 2))

    await expect(repair()).rejects.toThrow(PersistenceRevisionConflictError)

    expect(commit).toHaveBeenCalledTimes(3)
    expect(await read()).toEqual(before)
  })

  it('競合ではない失敗は、やり直さずに伝える', async () => {
    const { repair } = await createFixture([0, 0], [0, 1, 2])
    const commit = vi
      .spyOn(IndexedDbPersistenceUnitOfWork.prototype, 'commit')
      .mockRejectedValue(new Error('disk full'))

    await expect(repair()).rejects.toThrow('disk full')

    expect(commit).toHaveBeenCalledOnce()
  })
})
