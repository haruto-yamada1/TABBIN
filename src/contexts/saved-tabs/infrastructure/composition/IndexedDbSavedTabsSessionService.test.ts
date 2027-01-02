import { describe, expect, it, vi } from 'vitest'

import type { PersistenceV2SnapshotReaderPort } from '@/contexts/saved-tabs/application/ports/PersistenceV2SnapshotReaderPort'
import { PersistenceRevisionConflictError } from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import type { PersistenceV2UnitOfWorkPort } from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import {
  isSavedTabsQuery,
  savedTabsOperationPolicy,
} from '@/contexts/saved-tabs/application/SavedTabsOperationPolicy'

import { IndexedDbSavedTabsSessionService } from './IndexedDbSavedTabsSessionService'

const url = {
  firstSavedAt: 1,
  id: 'url-1',
  lastSavedAt: 2,
  normalizedUrl: 'https://example.com/',
  title: 'Example',
  updatedAt: 2,
  url: 'https://example.com/',
}

const collection = {
  createdAt: 1,
  definition: { domain: 'example.com', type: 'domain' as const },
  groupId: 'group-1',
  id: 'collection-1',
  name: 'example.com',
  sortOrder: 0,
  updatedAt: 2,
}

const category = {
  collectionId: collection.id,
  createdAt: 1,
  id: 'category-1',
  keywords: ['docs'],
  name: 'Docs',
  sortOrder: 0,
  updatedAt: 2,
}

const membership = {
  addedAt: 1,
  categoryId: category.id,
  collectionId: collection.id,
  sortOrder: 0,
  updatedAt: 2,
  urlId: url.id,
}

const group = {
  createdAt: 1,
  id: 'group-1',
  name: 'Research',
  sortOrder: 0,
  updatedAt: 2,
}

const createSnapshotReaderPort = (): PersistenceV2SnapshotReaderPort => ({
  readConsistentSnapshot: vi.fn(),
  readVerifiedSavedTabsSnapshot: vi.fn(async () => ({
    revision: 7,
    savedTabs: {
      categories: [category],
      collections: [collection],
      groups: [group],
      memberships: [membership],
      urls: [url],
    },
  })),
})

const createUnitOfWork = () => {
  const commit = vi.fn<PersistenceV2UnitOfWorkPort['commit']>(
    async (_plan, options) => {
      options?.assertCanCommit?.()
      return { changedScopes: ['memberships', 'urls'], revision: 8 }
    },
  )
  const unitOfWork: PersistenceV2UnitOfWorkPort = {
    commit,
    readRevision: vi.fn(async () => 7),
  }
  return { commit, unitOfWork }
}

describe('IndexedDbSavedTabsSessionService', () => {
  it('maps only native commit rejection with the already computed result', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const { commit, unitOfWork } = createUnitOfWork()
    const commitError = new Error('native commit failed')
    commit.mockRejectedValueOnce(commitError)
    const mappedError = new Error('confirmed operation failed to commit')
    const onCommitFailure = vi.fn((_error: unknown, _result: string): never => {
      throw mappedError
    })
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })

    await expect(
      service.run(async (state) => {
        state.memberships = []
        state.urls = []
        return 'confirmed-result'
      }, onCommitFailure),
    ).rejects.toBe(mappedError)
    expect(onCommitFailure).toHaveBeenCalledExactlyOnceWith(
      commitError,
      'confirmed-result',
    )
  })

  it('does not map failure before the operation returns', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const { commit, unitOfWork } = createUnitOfWork()
    const operationError = new Error(
      'operation failed before producing a result',
    )
    const onCommitFailure = vi.fn((): never => {
      throw new Error('must not run')
    })
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })

    await expect(
      service.run(async () => {
        throw operationError
      }, onCommitFailure),
    ).rejects.toBe(operationError)
    expect(onCommitFailure).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
  })

  it('commits one normalized multi-store plan with expectedRevision CAS', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })

    const result = await service.run(async (state) => {
      state.memberships = []
      state.urls = []
      return 'removed'
    })

    expect(result).toBe('removed')
    expect(commit).toHaveBeenCalledExactlyOnceWith(
      {
        memberships: { delete: [[collection.id, url.id]] },
        urls: { delete: [url.id] },
      },
      { expectedRevision: 7 },
    )
  })

  // 既存レコードの変更は categories / collections でも put として計画する。
  it('passes the commit guard to the unit of work and propagates its rejection', async () => {
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort: createSnapshotReaderPort(),
      unitOfWorkPort: unitOfWork,
    })
    const withdrawn = new Error('withdrawn before commit')
    const guard = vi.fn((): void => {
      throw withdrawn
    })
    const removeAll = (state: { memberships: unknown[]; urls: unknown[] }) => {
      state.memberships = []
      state.urls = []
      return 1
    }

    await expect(service.runGuarded(removeAll, guard)).rejects.toBe(withdrawn)
    expect(commit).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      assertCanCommit: guard,
      expectedRevision: 7,
    })
    guard.mockImplementation(() => {})
    await expect(service.runGuarded(removeAll, guard)).resolves.toBe(1)
  })

  it('commits changed categories and collections as puts', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })
    const renamedCategory = { ...category, name: 'Guides' }
    const renamedCollection = { ...collection, name: 'renamed.example.com' }

    await service.run(async (state) => {
      state.categories = [renamedCategory]
      state.collections = [renamedCollection]
      return 'renamed'
    })

    expect(commit).toHaveBeenCalledExactlyOnceWith(
      {
        categories: { put: [renamedCategory] },
        collections: { put: [renamedCollection] },
      },
      { expectedRevision: 7 },
    )
  })

  // groups の変更も put として計画し、読み取りでは materialize した groups を返す。
  it('commits changed groups as puts and exposes materialized groups', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })
    const renamedGroup = { ...group, name: 'Archive' }

    await expect(
      service.run(async (state) => state.groups.map(({ id }) => id)),
    ).resolves.toStrictEqual(['group-1'])
    await service.run(async (state) => {
      state.groups = [renamedGroup]
      return 'renamed'
    })

    expect(commit).toHaveBeenCalledExactlyOnceWith(
      { groups: { put: [renamedGroup] } },
      { expectedRevision: 7 },
    )
  })

  // expired URLs reader 未設定で期限付き経路を使うと明示的に失敗する。
  it('rejects expired-url operations when the reader is not configured', async () => {
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort: createSnapshotReaderPort(),
      unitOfWorkPort: createUnitOfWork().unitOfWork,
    })

    await expect(
      service.runWithExpiredUrls(async () => 'unused'),
    ).rejects.toThrow('The expiration recovery reader has not been configured.')
  })

  it('does not create an empty commit for a read-only operation', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })

    await expect(
      service.run(async (state) => state.collections[0]?.id),
    ).resolves.toBe(collection.id)

    expect(commit).not.toHaveBeenCalled()
  })

  it('rejects a query mutation without committing', async () => {
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort: createSnapshotReaderPort(),
      unitOfWorkPort: unitOfWork,
    })
    await expect(
      service.runQuery((state) => {
        state.urls = []
      }),
    ).rejects.toThrow('Read-only Saved Tabs query attempted to mutate state.')
    expect(commit).not.toHaveBeenCalled()
    await expect(service.runQuery((state) => state.urls)).resolves.toEqual([
      url,
    ])
    expect(commit).not.toHaveBeenCalled()
  })

  it('propagates a query failure without committing or notifying', async () => {
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort: createSnapshotReaderPort(),
      unitOfWorkPort: unitOfWork,
    })
    const failure = new Error('query failed')
    await expect(
      service.runQuery(() => {
        throw failure
      }),
    ).rejects.toBe(failure)
    // commit は commit 後通知も担うため、query では一切呼ばれない。
    expect(commit).not.toHaveBeenCalled()
  })

  it('does not retry an external-effect operation when its commit conflicts', async () => {
    const error = new PersistenceRevisionConflictError(7, 9)
    const unitOfWork: PersistenceV2UnitOfWorkPort = {
      commit: vi.fn(async () => {
        throw error
      }),
      readRevision: vi.fn(async () => 7),
    }
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort: createSnapshotReaderPort(),
      unitOfWorkPort: unitOfWork,
    })
    // ブラウザタブ生成のような rollback 不能な副作用を模す。
    const externalEffect = vi.fn()
    await expect(
      service.run((state) => {
        externalEffect()
        state.urls = []
      }),
    ).rejects.toBe(error)
    // 副作用済み operation を自動再試行すると二重生成になるため 1 回だけ。
    expect(externalEffect).toHaveBeenCalledOnce()
    expect(unitOfWork.commit).toHaveBeenCalledOnce()
  })

  it('undoes only the committed changes against the committed revision', async () => {
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort: createSnapshotReaderPort(),
      unitOfWorkPort: unitOfWork,
    })
    const destination = { ...membership, notes: 'Moved' }
    const { result, undo } = await service.runUndoable((state) => {
      state.memberships = [destination]
      return 'moved'
    })

    expect(result).toBe('moved')
    expect(undo).toBeTypeOf('function')
    await undo?.()
    expect(commit).toHaveBeenNthCalledWith(
      2,
      { memberships: { put: [membership] } },
      { expectedRevision: 8 },
    )
  })

  it('rejects Undo when another writer changes the revision', async () => {
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort: createSnapshotReaderPort(),
      unitOfWorkPort: unitOfWork,
    })
    const { undo } = await service.runUndoable((state) => {
      state.memberships = []
    })

    const conflict = new PersistenceRevisionConflictError(8, 9)
    commit.mockRejectedValueOnce(conflict)
    expect(undo).toBeTypeOf('function')
    await expect(undo?.()).rejects.toBe(conflict)
    expect(commit).toHaveBeenCalledTimes(2)
  })

  it('does not re-archive purged or newly overdue rows when undoing a restore', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const { commit, unitOfWork } = createUnitOfWork()
    const archived = {
      expiredAt: 1,
      id: 'archived',
      memberships: [],
      recoverUntil: 10,
      url,
    }
    let now = 3
    const clock = vi.fn(() => now)
    const service = new IndexedDbSavedTabsSessionService({
      readWithExpiredUrls: async () => ({
        ...(await snapshotReaderPort.readVerifiedSavedTabsSnapshot()),
        expiredUrls: [
          archived,
          { ...archived, id: 'expired', recoverUntil: 2 },
        ],
      }),
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })

    const { undo } = await service.runUndoableWithExpiredUrls(
      (state, cutoff) => {
        expect(cutoff).toBe(3)
        now = 4
        state.expiredUrls = []
      },
      clock,
    )
    expect(clock).toHaveBeenCalledOnce()
    expect(undo).toBeTypeOf('function')
    await undo?.()
    expect(commit).toHaveBeenNthCalledWith(
      2,
      { expiredUrls: { put: [archived] } },
      {
        assertCanCommit: expect.any(Function),
        durability: 'strict',
        expectedRevision: 8,
      },
    )

    now = 10
    await expect(undo?.()).rejects.toThrow('original recovery deadline')
    expect(commit).toHaveBeenCalledTimes(3)
  })

  // 境界値: recoverUntil が cutoff と一致する行は purge 済みとして Undo で戻さない。
  it('does not restore rows expiring exactly at the cutoff when undoing', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const { commit, unitOfWork } = createUnitOfWork()
    const archived = {
      expiredAt: 1,
      id: 'archived',
      memberships: [],
      recoverUntil: 10,
      url,
    }
    const service = new IndexedDbSavedTabsSessionService({
      readWithExpiredUrls: async () => ({
        ...(await snapshotReaderPort.readVerifiedSavedTabsSnapshot()),
        expiredUrls: [
          archived,
          { ...archived, id: 'at-cutoff', recoverUntil: 3 },
        ],
      }),
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })

    const { undo } = await service.runUndoableWithExpiredUrls(
      (state) => {
        state.expiredUrls = []
      },
      () => 3,
    )

    expect(undo).toBeTypeOf('function')
    await undo?.()
    expect(commit).toHaveBeenNthCalledWith(
      2,
      { expiredUrls: { put: [archived] } },
      {
        assertCanCommit: expect.any(Function),
        durability: 'strict',
        expectedRevision: 8,
      },
    )
  })

  // 複数の復元行のうち1件でも期限切れなら Undo 全体を拒否する（some 判定）。
  it('rejects Undo when any restored row passes its deadline', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const { commit, unitOfWork } = createUnitOfWork()
    const archived = {
      expiredAt: 1,
      id: 'archived',
      memberships: [],
      recoverUntil: 10,
      url,
    }
    let now = 3
    const service = new IndexedDbSavedTabsSessionService({
      readWithExpiredUrls: async () => ({
        ...(await snapshotReaderPort.readVerifiedSavedTabsSnapshot()),
        expiredUrls: [archived, { ...archived, id: 'later', recoverUntil: 20 }],
      }),
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })

    const { undo } = await service.runUndoableWithExpiredUrls(
      (state) => {
        state.expiredUrls = []
      },
      () => now,
    )

    now = 15
    await expect(undo?.()).rejects.toThrow('original recovery deadline')
    expect(commit).toHaveBeenCalledTimes(2)
  })

  it('returns no Undo for an unchanged operation', async () => {
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort: createSnapshotReaderPort(),
      unitOfWorkPort: unitOfWork,
    })

    await expect(service.runUndoable(() => 0)).resolves.toEqual({ result: 0 })
    expect(commit).not.toHaveBeenCalled()
  })

  it('keeps categories that have no membership in the native session state', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const emptyCategory = { ...category, id: 'category-empty', name: 'Empty' }
    vi.mocked(
      snapshotReaderPort.readVerifiedSavedTabsSnapshot,
    ).mockResolvedValueOnce({
      revision: 7,
      savedTabs: {
        categories: [category, emptyCategory],
        collections: [collection],
        groups: [group],
        memberships: [membership],
        urls: [url],
      },
    })
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })

    await expect(
      service.run(async (state) =>
        state.categories.map(({ id }) => id).toSorted(),
      ),
    ).resolves.toStrictEqual(['category-1', 'category-empty'])

    expect(commit).not.toHaveBeenCalled()
  })

  it('keeps warning-only orphan URLs in the mutation source state', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const orphanUrl = {
      ...url,
      id: 'url-orphan',
      normalizedUrl: 'https://orphan.example/',
      title: 'Orphan',
      url: 'https://orphan.example/',
    }
    vi.mocked(
      snapshotReaderPort.readVerifiedSavedTabsSnapshot,
    ).mockResolvedValueOnce({
      revision: 7,
      savedTabs: {
        categories: [category],
        collections: [collection],
        groups: [group],
        memberships: [membership],
        urls: [url, orphanUrl],
      },
    })
    const { commit, unitOfWork } = createUnitOfWork()
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })

    await expect(
      service.run(async (state) => state.urls.map(({ id }) => id).toSorted()),
    ).resolves.toStrictEqual(['url-1', 'url-orphan'])

    expect(commit).not.toHaveBeenCalled()
  })

  it('propagates a rejected CAS commit without retry or fallback', async () => {
    const snapshotReaderPort = createSnapshotReaderPort()
    const error = new Error('revision conflict')
    const unitOfWork: PersistenceV2UnitOfWorkPort = {
      commit: vi.fn(async () => {
        throw error
      }),
      readRevision: vi.fn(async () => 7),
    }
    const service = new IndexedDbSavedTabsSessionService({
      snapshotReaderPort,
      unitOfWorkPort: unitOfWork,
    })

    await expect(
      service.run(async (state) => {
        state.collections = []
      }),
    ).rejects.toBe(error)
    expect(
      snapshotReaderPort.readVerifiedSavedTabsSnapshot,
    ).toHaveBeenCalledOnce()
    expect(unitOfWork.commit).toHaveBeenCalledOnce()
  })
})

describe('saved tabs operation policy', () => {
  it('classifies all read operations and nonrollbackable browser effects', () => {
    expect(
      Object.entries(savedTabsOperationPolicy)
        .filter(([, policy]) => policy === 'query')
        .map(([name]) => name)
        .toSorted(),
    ).toStrictEqual([
      'buildSavedTabsSnapshot',
      'findUrlRecordByUrl',
      'getCustomProjectOrder',
      'getCustomProjectRaws',
      'getCustomProjectUndoSnapshot',
      'getCustomProjects',
      'getProjectSearchUrls',
      'getProjectUrls',
      'getSavedTabs',
      'getSavedTabsPageData',
      'loadTabGroupUrls',
      'loadTabGroupsWithUrls',
    ])
    expect(isSavedTabsQuery('openSavedUrl')).toBe(false)
    expect(isSavedTabsQuery('getSavedTabs')).toBe(true)
    expect(isSavedTabsQuery('unsupported')).toBe(false)
    expect(savedTabsOperationPolicy.openSavedUrl).toBe('external-effect')
    expect(savedTabsOperationPolicy.openAllSavedUrls).toBe('external-effect')
    expect(savedTabsOperationPolicy.moveUrlBetweenCustomProjects).toBe(
      'undoable-command',
    )
    expect(savedTabsOperationPolicy.deleteCustomProject).toBe(
      'undoable-command',
    )
  })
})
