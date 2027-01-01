import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { describe, expect, it, vi } from 'vitest'

import { PersistenceCommitIntegrityError } from '@/contexts/saved-tabs/application/errors/PersistenceCommitIntegrityError'
import { PersistenceUnavailableError } from '@/contexts/saved-tabs/application/errors/PersistenceUnavailableError'
import {
  PersistenceRevisionConflictError,
  restrictPersistenceUnitOfWork,
} from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'

import { IndexedDbConnectionManager } from './IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from './IndexedDbPersistenceSnapshotReader'
import {
  IndexedDbPersistenceUnitOfWork,
  PersistenceEmptyWritePlanError,
} from './IndexedDbPersistenceUnitOfWork'
import {
  IndexedDbExternalAsyncTransactionError,
  queueIndexedDbTransaction,
} from './IndexedDbTransaction'
import { PERSISTENCE_STORE_NAMES } from './persistenceDatabaseSchema'
import { writeUncheckedPersistenceRecords } from './uncheckedPersistenceRecords.fixture'

const operationGate = createReadyPersistenceOperationGateStub()

const createUrl = (id: string) => ({
  firstSavedAt: 1,
  id,
  lastSavedAt: 1,
  normalizedUrl: `https://${id}.example.com/`,
  title: id,
  updatedAt: 1,
  url: `https://${id}.example.com/`,
})

const createDomainCollection = (id: string, domain = `${id}.example.com`) => ({
  createdAt: 1,
  definition: { domain, type: 'domain' as const },
  id,
  name: id,
  sortOrder: 1024,
  updatedAt: 1,
})

const createExpiredUrl = (id: string) => ({
  expiredAt: 2,
  id,
  memberships: [
    {
      collection: createDomainCollection('domain', `${id}.example.com`),
      membership: {
        addedAt: 1,
        collectionId: 'domain',
        sortOrder: 0,
        updatedAt: 1,
        urlId: id,
      },
    },
  ],
  recoverUntil: 7,
  url: createUrl(id),
})

describe('IndexedDbPersistenceUnitOfWork', () => {
  it('never writes an unowned store from a JSON __proto__ plan key', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'reject-json-proto-store',
      indexedDb: new IDBFactory(),
    })
    const unit = new IndexedDbPersistenceUnitOfWork(manager, operationGate)
    const reader = new IndexedDbPersistenceSnapshotReader(
      manager,
      operationGate,
    )
    const writer = restrictPersistenceUnitOfWork(unit, ['analyticsViews'])
    const plan: unknown = JSON.parse(
      '{"analyticsViews":{"delete":["view"]},"__proto__":{"urls":{"delete":["owned-url"]}}}',
    )
    if (typeof plan !== 'object' || plan === null) {
      throw new TypeError('Invalid fixture')
    }
    const originalPlanPrototype = Reflect.getPrototypeOf(plan)
    const originalObjectPrototype = Reflect.getPrototypeOf(Object.prototype)
    const originalUrlsProperty = Object.hasOwn(Object.prototype, 'urls')

    try {
      await unit.commit({ urls: { put: [createUrl('owned-url')] } })
      await expect(writer.commit(plan)).rejects.toThrow(
        'outside the owned stores',
      )
      expect(Reflect.getPrototypeOf(plan)).toBe(originalPlanPrototype)
      expect(Reflect.getPrototypeOf(Object.prototype)).toBe(
        originalObjectPrototype,
      )
      expect(Object.hasOwn(Object.prototype, 'urls')).toBe(originalUrlsProperty)
      await expect(reader.readConsistentSnapshot()).resolves.toMatchObject({
        revision: 1,
        savedTabs: { urls: [createUrl('owned-url')] },
      })
    } finally {
      manager.close()
    }
  })

  it('commits expiration archive and active deletion with the same revision', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'expiry-archive-commit',
      indexedDb: new IDBFactory(),
    })
    const unit = new IndexedDbPersistenceUnitOfWork(manager, operationGate)
    const reader = new IndexedDbPersistenceSnapshotReader(
      manager,
      operationGate,
    )
    try {
      const archive = createExpiredUrl('expired')
      await unit.commit({ urls: { put: [archive.url] } })
      await expect(
        unit.commit(
          { expiredUrls: { put: [archive] }, urls: { delete: [archive.id] } },
          { expectedRevision: 1 },
        ),
      ).resolves.toEqual({
        changedScopes: ['expiredUrls', 'urls'],
        revision: 2,
      })
      await expect(reader.readExpiredUrls()).resolves.toEqual([archive])
      await expect(
        reader.readVerifiedSavedTabsWithExpiredUrls(),
      ).resolves.toMatchObject({
        expiredUrls: [archive],
        revision: 2,
        savedTabs: { urls: [] },
      })
      const backup = await reader.readConsistentSnapshot()
      expect(backup).not.toHaveProperty('expiredUrls')
      expect(backup.savedTabs.urls).toEqual([])
    } finally {
      manager.close()
    }
  })

  it('checks the recovery deadline before applying the inverse transaction', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'expiry-undo-deadline',
      indexedDb: new IDBFactory(),
    })
    const unit = new IndexedDbPersistenceUnitOfWork(manager, operationGate)
    const reader = new IndexedDbPersistenceSnapshotReader(
      manager,
      operationGate,
    )
    const archive = createExpiredUrl('expired')
    const expired = new Error('The original recovery deadline has passed.')
    try {
      await unit.commit({ urls: { put: [archive.url] } })
      await expect(
        unit.commit(
          { expiredUrls: { put: [archive] }, urls: { delete: [archive.id] } },
          {
            expectedRevision: 1,
            assertCanCommit: () => {
              throw expired
            },
          },
        ),
      ).rejects.toBe(expired)
      await expect(
        reader.readVerifiedSavedTabsWithExpiredUrls(),
      ).resolves.toMatchObject({
        expiredUrls: [],
        revision: 1,
        savedTabs: { urls: [archive.url] },
      })
    } finally {
      manager.close()
    }
  })

  it('retains active URL and revision if writing the expiration archive fails', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'expiry-archive-quota-failure',
      indexedDb: new IDBFactory(),
    })
    const unit = new IndexedDbPersistenceUnitOfWork(manager, operationGate)
    const reader = new IndexedDbPersistenceSnapshotReader(
      manager,
      operationGate,
    )
    const archive = createExpiredUrl('expired')
    const originalPut = IDBObjectStore.prototype.put
    const put = vi
      .spyOn(IDBObjectStore.prototype, 'put')
      .mockImplementation(function putWithQuotaLimit(
        this: IDBObjectStore,
        ...args: Parameters<typeof originalPut>
      ) {
        if (this.name === 'expiredUrls') {
          throw new DOMException('Test quota limit', 'QuotaExceededError')
        }
        return originalPut.apply(this, args)
      })
    try {
      await unit.commit({ urls: { put: [archive.url] } })
      await expect(
        unit.commit({
          expiredUrls: { put: [archive] },
          urls: { delete: [archive.id] },
        }),
      ).rejects.toMatchObject({
        cause: { name: 'QuotaExceededError' },
        code: 'PERSISTENCE_RECOVERY_REQUIRED',
      })
      await expect(
        reader.readVerifiedSavedTabsWithExpiredUrls(),
      ).resolves.toMatchObject({
        expiredUrls: [],
        revision: 1,
        savedTabs: { urls: [archive.url] },
      })
    } finally {
      put.mockRestore()
      manager.close()
    }
  })

  it('同じ domain の Collection を別 ID へ原子的に置換できる', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'replace-domain-id',
      indexedDb: new IDBFactory(),
    })
    const unit = new IndexedDbPersistenceUnitOfWork(manager, operationGate)
    try {
      await unit.commit({
        collections: {
          put: [createDomainCollection('old', 'fixture.invalid')],
        },
      })
      const before = await unit.readRevision()
      await unit.commit(
        {
          collections: {
            delete: ['old'],
            put: [createDomainCollection('restored', 'fixture.invalid')],
          },
        },
        { expectedRevision: before },
      )
      const after = await new IndexedDbPersistenceSnapshotReader(
        manager,
        operationGate,
      ).readConsistentSnapshot()
      expect(after.revision).toBe(before + 1)
      expect(after.savedTabs.collections.map(({ id }) => id)).toEqual([
        'restored',
      ])
    } finally {
      manager.close()
    }
  })

  it('multi-store mutation と revision increment を1 transactionでcommitする', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'unit-of-work',
      indexedDb: new IDBFactory(),
    })
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(
      manager,
      operationGate,
    )

    const result = await unitOfWork.commit(
      {
        collections: { put: [createDomainCollection('collection-1')] },
        memberships: {
          put: [
            {
              addedAt: 1,
              collectionId: 'collection-1',
              sortOrder: 1024,
              updatedAt: 1,
              urlId: 'url-1',
            },
          ],
        },
        urls: { put: [createUrl('url-1')] },
      },
      { expectedRevision: 0 },
    )

    expect(result).toEqual({
      changedScopes: ['collections', 'memberships', 'urls'],
      revision: 1,
    })
    const snapshot = await new IndexedDbPersistenceSnapshotReader(
      manager,
      operationGate,
    ).readConsistentSnapshot()
    expect(snapshot.savedTabs.urls).toHaveLength(1)
    expect(snapshot.savedTabs.collections).toHaveLength(1)
    expect(snapshot.savedTabs.memberships).toHaveLength(1)
    manager.close()
  })

  it('expected revision conflictでmulti-store mutationとrevisionをrollbackする', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'revision-conflict',
      indexedDb: new IDBFactory(),
    })
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(
      manager,
      operationGate,
    )
    await unitOfWork.commit(
      {
        collections: { put: [createDomainCollection('collection-1')] },
        memberships: {
          put: [
            {
              addedAt: 1,
              collectionId: 'collection-1',
              sortOrder: 1024,
              updatedAt: 1,
              urlId: 'url-1',
            },
          ],
        },
        urls: { put: [createUrl('url-1')] },
      },
      { expectedRevision: 0 },
    )

    const error = await unitOfWork
      .commit(
        {
          collections: { put: [createDomainCollection('collection-2')] },
          memberships: {
            put: [
              {
                addedAt: 2,
                collectionId: 'collection-2',
                sortOrder: 2048,
                updatedAt: 2,
                urlId: 'url-2',
              },
            ],
          },
          urls: { put: [createUrl('url-2')] },
        },
        { expectedRevision: 0 },
      )
      .catch((error: unknown) => error)

    expect(error).toMatchObject({
      actualRevision: 1,
      expectedRevision: 0,
      name: 'PersistenceRevisionConflictError',
    })
    expect(error).toBeInstanceOf(PersistenceRevisionConflictError)
    const snapshot = await new IndexedDbPersistenceSnapshotReader(
      manager,
      operationGate,
    ).readConsistentSnapshot()
    expect(snapshot.savedTabs.collections.map(({ id }) => id)).toEqual([
      'collection-1',
    ])
    expect(snapshot.savedTabs.memberships).toHaveLength(1)
    expect(snapshot.savedTabs.urls.map(({ id }) => id)).toEqual(['url-1'])
    await expect(unitOfWork.readRevision()).resolves.toBe(1)
    manager.close()
  })

  it('message mutationをlogical conversations scopeとして返す', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'message-change-scope',
      indexedDb: new IDBFactory(),
    })
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(
      manager,
      operationGate,
    )

    const result = await unitOfWork.commit({
      messages: {
        put: [
          {
            conversationId: 'conversation-1',
            createdAt: 1,
            id: 'message-1',
            value: { role: 'user', text: 'hello' },
          },
        ],
      },
    })

    expect(result).toEqual({
      changedScopes: ['conversations'],
      revision: 1,
    })
    manager.close()
  })

  it('既存Collection削除後の置換失敗は元のindexとrevisionを復元する', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'replace-domain-rollback',
      indexedDb: new IDBFactory(),
    })
    const unit = new IndexedDbPersistenceUnitOfWork(manager, operationGate)
    const reader = new IndexedDbPersistenceSnapshotReader(
      manager,
      operationGate,
    )
    try {
      await unit.commit({
        collections: {
          put: [createDomainCollection('old', 'fixture.invalid')],
        },
      })
      const before = await reader.readConsistentSnapshot()
      await expect(
        unit.commit({
          collections: {
            delete: ['old'],
            put: [
              createDomainCollection('new-a', 'fixture.invalid'),
              createDomainCollection('new-b', 'fixture.invalid'),
            ],
          },
          urls: { put: [createUrl('rollback-url')] },
        }),
      ).rejects.toMatchObject({ name: 'ConstraintError' })
      expect(await reader.readConsistentSnapshot()).toEqual(before)
    } finally {
      manager.close()
    }
  })

  it('途中のunique index violationで全storeとrevisionをrollbackする', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'rollback',
      indexedDb: new IDBFactory(),
    })
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(
      manager,
      operationGate,
    )

    await expect(
      unitOfWork.commit({
        collections: {
          put: [
            createDomainCollection('collection-1', 'example.com'),
            createDomainCollection('collection-2', 'example.com'),
          ],
        },
        urls: { put: [createUrl('url-1')] },
      }),
    ).rejects.toMatchObject({ name: 'ConstraintError' })

    const snapshot = await new IndexedDbPersistenceSnapshotReader(
      manager,
      operationGate,
    ).readConsistentSnapshot()
    expect(snapshot.savedTabs.urls).toEqual([])
    expect(snapshot.savedTabs.collections).toEqual([])
    await expect(unitOfWork.readRevision()).resolves.toBe(0)
    manager.close()
  })

  it('別 context の concurrent commit を直列化しrevisionを欠番なく増やす', async () => {
    const indexedDb = new IDBFactory()
    const firstManager = new IndexedDbConnectionManager({
      databaseName: 'concurrent-revision',
      indexedDb,
    })
    const secondManager = new IndexedDbConnectionManager({
      databaseName: 'concurrent-revision',
      indexedDb,
    })
    const first = new IndexedDbPersistenceUnitOfWork(
      firstManager,
      operationGate,
    )
    const second = new IndexedDbPersistenceUnitOfWork(
      secondManager,
      operationGate,
    )

    const results = await Promise.all([
      first.commit({ urls: { put: [createUrl('url-1')] } }),
      second.commit({ urls: { put: [createUrl('url-2')] } }),
    ])

    expect(
      results
        .map(({ revision }) => revision)
        .toSorted((left, right) => left - right),
    ).toEqual([1, 2])
    await expect(first.readRevision()).resolves.toBe(2)
    firstManager.close()
    secondManager.close()
  })

  it('transaction queue callback がexternal Promiseを返すとabortする', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'external-async',
      indexedDb: new IDBFactory(),
    })
    const database = await manager.open()

    await expect(
      queueIndexedDbTransaction(
        {
          database,
          mode: 'readwrite',
          storeNames: [PERSISTENCE_STORE_NAMES.urls],
        },
        async (transaction) => {
          transaction
            .objectStore(PERSISTENCE_STORE_NAMES.urls)
            .put(createUrl('url-1'))
          await Promise.resolve()
        },
      ),
    ).rejects.toBeInstanceOf(IndexedDbExternalAsyncTransactionError)

    const snapshot = await new IndexedDbPersistenceSnapshotReader(
      manager,
      operationGate,
    ).readConsistentSnapshot()
    expect(snapshot.savedTabs.urls).toEqual([])
    manager.close()
  })

  it('critical writeだけstrict durabilityを明示できる', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'strict-durability',
      indexedDb: new IDBFactory(),
    })
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(
      manager,
      operationGate,
    )

    await expect(
      unitOfWork.commit(
        { urls: { put: [createUrl('url-1')] } },
        { durability: 'strict' },
      ),
    ).resolves.toMatchObject({ revision: 1 })
    manager.close()
  })

  it('context固有mapperを通らないnon JSON-safe valueをtransaction前にrejectする', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'json-safe-boundary',
      indexedDb: new IDBFactory(),
    })
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(
      manager,
      operationGate,
    )
    const openSpy = vi.spyOn(manager, 'open')

    await expect(
      Reflect.apply(unitOfWork.commit, unitOfWork, [
        {
          conversations: {
            put: [
              {
                id: 'conversation-1',
                updatedAt: 1,
                value: { createdAt: new Date() },
              },
            ],
          },
        },
      ]),
    ).rejects.toThrow('JSON-safe')
    await expect(
      Reflect.apply(unitOfWork.commit, unitOfWork, [
        {
          analyticsViews: {
            put: [
              {
                extra: new Date(),
                id: 'view-1',
                updatedAt: Number.NaN,
                value: {},
              },
            ],
          },
        },
      ]),
    ).rejects.toThrow('JSON-safe')
    expect(openSpy).not.toHaveBeenCalled()
    openSpy.mockRestore()
    await expect(unitOfWork.readRevision()).resolves.toBe(0)
    manager.close()
  })

  it('空planとinvalid delete keyをtyped validation errorにする', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'invalid-write-plan',
      indexedDb: new IDBFactory(),
    })
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(
      manager,
      operationGate,
    )

    await expect(unitOfWork.commit({})).rejects.toBeInstanceOf(
      PersistenceEmptyWritePlanError,
    )
    await expect(
      Reflect.apply(unitOfWork.commit, unitOfWork, [
        { urls: { delete: [{ invalid: 'key' }] } },
      ]),
    ).rejects.toThrow('not a valid IndexedDB key')
    await expect(unitOfWork.readRevision()).resolves.toBe(0)
    manager.close()
  })

  it('metadata storeのinvalid revisionをtyped decode errorにする', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'invalid-revision',
      indexedDb: new IDBFactory(),
    })
    const database = await manager.open()
    await queueIndexedDbTransaction(
      {
        database,
        mode: 'readwrite',
        storeNames: [PERSISTENCE_STORE_NAMES.metadata],
      },
      (transaction) => {
        transaction
          .objectStore(PERSISTENCE_STORE_NAMES.metadata)
          .put({ key: 'revision', value: 'invalid' })
      },
    )

    await expect(
      new IndexedDbPersistenceUnitOfWork(manager, operationGate).readRevision(),
    ).rejects.toThrow('invalid persistence revision')
    manager.close()
  })

  it('metadata revision request failure を IndexedDB error として返す', async () => {
    const requestError = new Error('request failed')
    const request = {
      addEventListener: (type: string, listener: () => void) => {
        if (type === 'error') {
          queueMicrotask(listener)
        }
      },
      error: requestError,
    }
    const manager = {
      open: async () => ({
        transaction: () => ({
          objectStore: () => ({ get: () => request }),
        }),
      }),
    }
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(
      manager as unknown as IndexedDbConnectionManager,
      operationGate,
    )

    const error = await unitOfWork
      .readRevision()
      .catch((error: unknown) => error)

    expect(error).toBe(requestError)
  })

  it('transaction complete までに revision request が成功しない場合は fail closed にする', async () => {
    const revisionRequest = {
      addEventListener: vi.fn(),
    }
    const transaction = {
      abort: vi.fn(),
      addEventListener: (type: string, listener: () => void) => {
        if (type === 'complete') {
          queueMicrotask(listener)
        }
      },
      objectStore: (storeName: string) =>
        storeName === PERSISTENCE_STORE_NAMES.metadata
          ? {
              get: () => revisionRequest,
              put: vi.fn(),
            }
          : { put: vi.fn() },
    }
    const manager = {
      open: async () => ({ transaction: () => transaction }),
    }
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(
      manager as unknown as IndexedDbConnectionManager,
      operationGate,
    )

    await expect(
      unitOfWork.commit({ urls: { put: [createUrl('url-1')] } }),
    ).rejects.toThrow('Persistence revision was not committed.')
    expect(revisionRequest.addEventListener).toHaveBeenCalledWith(
      'success',
      expect.any(Function),
    )
  })

  it.each([
    {
      code: 'DUPLICATE_NORMALIZED_URL',
      plan: { urls: { put: [{ ...createUrl('saved'), id: 'duplicate' }] } },
    },
    {
      code: 'URL_MISSING',
      plan: { urls: { delete: ['saved'] } },
    },
    {
      code: 'INVALID_TIMESTAMP_RELATION',
      plan: { urls: { put: [{ ...createUrl('saved'), lastSavedAt: 0 }] } },
    },
    {
      code: 'GROUP_MISSING',
      plan: {
        collections: {
          put: [{ ...createDomainCollection('collection'), groupId: 'none' }],
        },
      },
    },
  ])(
    '$code になる書き込みは、全storeとrevisionを戻して拒否する (#1268)',
    async ({ code, plan }) => {
      const manager = new IndexedDbConnectionManager({
        databaseName: `integrity-${code}`,
        indexedDb: new IDBFactory(),
      })
      const unit = new IndexedDbPersistenceUnitOfWork(manager, operationGate)
      const reader = new IndexedDbPersistenceSnapshotReader(
        manager,
        operationGate,
      )
      try {
        await unit.commit({
          collections: { put: [createDomainCollection('collection')] },
          memberships: {
            put: [
              {
                addedAt: 1,
                collectionId: 'collection',
                sortOrder: 0,
                updatedAt: 1,
                urlId: 'saved',
              },
            ],
          },
          urls: { put: [createUrl('saved')] },
        })
        const before = await reader.readConsistentSnapshot()

        const error = await unit
          .commit({
            ...plan,
            conversations: {
              put: [{ id: 'conversation', updatedAt: 1, value: {} }],
            },
          })
          .catch((error: unknown) => error)

        expect(error).toBeInstanceOf(PersistenceCommitIntegrityError)
        // 保存済みのデータは無傷なので、復旧画面を出すエラーにはしない。
        expect(error).not.toBeInstanceOf(PersistenceUnavailableError)
        expect(error).toMatchObject({
          report: {
            issues: expect.arrayContaining([expect.objectContaining({ code })]),
          },
        })
        await expect(reader.readConsistentSnapshot()).resolves.toEqual(before)
      } finally {
        manager.close()
      }
    },
  )

  it('読み込めない形の記録も、書き込む前の状態へ戻して拒否する', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'integrity-invalid-record',
      indexedDb: new IDBFactory(),
    })
    const unit = new IndexedDbPersistenceUnitOfWork(manager, operationGate)
    try {
      await expect(
        Reflect.apply(unit.commit, unit, [
          { urls: { put: [{ ...createUrl('invalid'), title: 1 }] } },
        ]),
      ).rejects.toMatchObject({
        cause: { name: 'PersistenceRecordDecodeError' },
        name: 'PersistenceCommitIntegrityError',
      })
      await expect(unit.readRevision()).resolves.toBe(0)
    } finally {
      manager.close()
    }
  })

  it('保存一覧が壊れていても、AI の会話だけの書き込みは妨げない', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'integrity-unrelated-store',
      indexedDb: new IDBFactory(),
    })
    const unit = new IndexedDbPersistenceUnitOfWork(manager, operationGate)
    try {
      await writeUncheckedPersistenceRecords(manager, {
        urls: [createUrl('saved'), { ...createUrl('saved'), id: 'duplicate' }],
      })
      await expect(
        unit.commit({
          conversations: {
            put: [{ id: 'conversation', updatedAt: 1, value: {} }],
          },
        }),
      ).resolves.toEqual({ changedScopes: ['conversations'], revision: 1 })
    } finally {
      manager.close()
    }
  })
})
