import { IDBFactory } from 'fake-indexeddb'
import { afterEach, assert, describe, expect, it, vi } from 'vitest'

import type { PersistenceOperationGatePort } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import { checkPersistenceIntegrity } from '@/contexts/saved-tabs/domain/services/PersistenceIntegrityChecker'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'

import { createIndexedDbSavedTabsUseCases } from './createIndexedDbSavedTabsUseCases'

const createFixture = async () => {
  const indexedDb = new IDBFactory()
  const databaseName = 'custom-project-deletion'
  const managers: IndexedDbConnectionManager[] = []
  let writeError: Error | undefined
  const gate: PersistenceOperationGatePort = {
    runIndexedDbRead: async (operation) => operation(),
    runIndexedDbWrite: async (operation) => {
      if (writeError) {
        throw writeError
      }
      return operation()
    },
  }
  const connect = () => {
    const manager = new IndexedDbConnectionManager({ databaseName, indexedDb })
    managers.push(manager)
    return {
      manager,
      reader: new IndexedDbPersistenceSnapshotReader(manager, gate),
      useCases: createIndexedDbSavedTabsUseCases({
        connectionManager: manager,
        operationGate: gate,
      }),
    }
  }
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: vi.fn(async () => ({})), set: vi.fn(), remove: vi.fn() },
    },
  })
  const fixture = connect()
  const domainFor = (id: string) => {
    if (id === 'a' || id === 'b') {
      return 'first'
    }
    return id === 'c' ? 'second' : 'unrelated'
  }
  const urls = ['a', 'b', 'c', 'd', 'orphan'].map((id) => ({
    firstSavedAt: 1,
    firstSavedAtProvenance: 'exact' as const,
    id,
    isFavorite: id === 'a',
    lastSavedAt: 2,
    lastSavedAtProvenance: 'exact' as const,
    normalizedUrl: `https://example.com/${id}`,
    title: id,
    updatedAt: 2,
    url: `https://example.com/${id}`,
  }))
  const collections = ['first', 'second', 'unrelated'].map((id, index) => ({
    createdAt: 1,
    definition: { domain: `${id}.example`, type: 'domain' as const },
    groupId: 'work',
    id,
    name: id,
    sortOrder: index * 1024,
    updatedAt: 2,
  }))
  const projects = ['source', 'other'].map((id, index) => ({
    createdAt: 1,
    definition: {
      projectKeywords: {
        domainKeywords: [],
        titleKeywords: [],
        urlKeywords: [],
      },
      type: 'custom' as const,
    },
    id,
    name: id,
    sortOrder: index * 1024,
    updatedAt: 2,
  }))
  const categories = [...collections, ...projects].map(({ id }) => ({
    collectionId: id,
    createdAt: 1,
    id: `${id}:category`,
    keywords: ['docs'],
    name: 'Docs',
    sortOrder: 1024,
    updatedAt: 2,
  }))
  const membership = (collectionId: string, urlId: string, index: number) => ({
    addedAt: 3,
    addedAtProvenance: 'exact' as const,
    categoryId: `${collectionId}:category`,
    collectionId,
    notes: `${collectionId}-${urlId}`,
    sortOrder: index * 1024,
    updatedAt: 3,
    urlId,
  })
  await new IndexedDbPersistenceUnitOfWork(fixture.manager, gate).commit({
    categories: { put: categories },
    collections: { put: [...collections, ...projects] },
    groups: {
      put: [
        { createdAt: 1, id: 'work', name: 'Work', sortOrder: 0, updatedAt: 2 },
      ],
    },
    memberships: {
      put: [
        ...['a', 'b', 'c', 'd'].map((id, index) =>
          membership(domainFor(id), id, index),
        ),
        ...['a', 'b', 'c'].map((id, index) => membership('source', id, index)),
        ...['a', 'd'].map((id, index) => membership('other', id, index)),
      ],
    },
    urls: { put: urls },
  })
  return {
    ...fixture,
    unitOfWork: new IndexedDbPersistenceUnitOfWork(fixture.manager, gate),
    close: () => managers.forEach((manager) => manager.close()),
    failWrites: (error: Error) => {
      writeError = error
    },
    reopen: () => {
      fixture.manager.close()
      return connect()
    },
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('custom and domain deletion consistency', () => {
  it.each(['single', 'bulk'] as const)(
    '%s deletes shared saved URLs from every view and restores both views with Undo after reopening',
    async (mode) => {
      const fixture = await createFixture()
      try {
        const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
        const removedIds = mode === 'single' ? ['a'] : ['a', 'b', 'c']
        const undo = await fixture.useCases.getCustomProjectUndoSnapshot({
          includeSavedUrls: true,
          targets: [
            {
              projectId: 'source',
              urls: removedIds.map((id) => `https://example.com/${id}`),
            },
          ],
        })
        if (mode === 'single') {
          await fixture.useCases.removeUrlFromCustomProject({
            projectId: 'source',
            url: 'https://example.com/a',
          })
        } else {
          await fixture.useCases.removeUrlsFromCustomProject({
            projectId: 'source',
            urls: ['a', 'b', 'c', 'a', 'd', 'missing'].map(
              (id) => `https://example.com/${id}`,
            ),
          })
        }
        const reloaded = fixture.reopen()
        const after = await reloaded.reader.readVerifiedSavedTabsSnapshot()
        expect(after.revision).toBe(before.revision + 1)
        expect(after.savedTabs.memberships).toEqual(
          before.savedTabs.memberships.filter(
            ({ urlId }) => !removedIds.includes(urlId),
          ),
        )
        expect(after.savedTabs.urls).toEqual(
          before.savedTabs.urls.filter(({ id }) => !removedIds.includes(id)),
        )
        // 子カテゴリと親カテゴリのあるサイトは、URL が0件でも残す (#1347)。
        expect(after.savedTabs.collections.map(({ id }) => id)).toEqual([
          'first',
          'other',
          'second',
          'source',
          'unrelated',
        ])
        expect(after.savedTabs.categories).toEqual(before.savedTabs.categories)
        await reloaded.useCases.restoreCustomProjectsSnapshot({
          payload: { ...undo, customProjects: undo.customProjects ?? [] },
        })
        reloaded.manager.close()
        const restored = await fixture
          .reopen()
          .reader.readVerifiedSavedTabsSnapshot()
        expect(restored.savedTabs.urls).toEqual(before.savedTabs.urls)
        expect(restored.savedTabs.categories).toEqual(
          before.savedTabs.categories,
        )
        expect(restored.savedTabs.memberships).toEqual(
          before.savedTabs.memberships,
        )
        const collectionOrder = (snapshot: typeof before) =>
          snapshot.savedTabs.collections
            .toSorted((left, right) => left.sortOrder - right.sortOrder)
            .map(
              ({
                updatedAt: _updatedAt,
                sortOrder: _sortOrder,
                ...collection
              }) => collection,
            )
        expect(collectionOrder(restored)).toEqual(collectionOrder(before))
        expect(
          restored.savedTabs.groups.map(({ id, name }) => ({ id, name })),
        ).toEqual(before.savedTabs.groups.map(({ id, name }) => ({ id, name })))
      } finally {
        fixture.close()
      }
    },
  )

  it.each([
    { ids: [] },
    { ids: ['d'] },
    { ids: ['missing'] },
    { ids: ['orphan'] },
  ])(
    'does not change any persisted data for absent source memberships: $ids',
    async ({ ids }) => {
      const fixture = await createFixture()
      try {
        const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
        await fixture.useCases.removeUrlsFromCustomProject({
          projectId: 'source',
          urls: ids.map((id) => `https://example.com/${id}`),
        })
        await expect(
          fixture.reopen().reader.readVerifiedSavedTabsSnapshot(),
        ).resolves.toEqual(before)
      } finally {
        fixture.close()
      }
    },
  )

  it('rejects an unknown project before mutating saved URLs', async () => {
    const fixture = await createFixture()
    try {
      const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
      await expect(
        fixture.useCases.removeUrlFromCustomProject({
          projectId: 'missing',
          url: 'https://example.com/a',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_CUSTOM_PROJECT' })
      await expect(
        fixture.reopen().reader.readVerifiedSavedTabsSnapshot(),
      ).resolves.toEqual(before)
    } finally {
      fixture.close()
    }
  })

  it('leaves both modes intact after a failed commit and reopening', async () => {
    const fixture = await createFixture()
    try {
      const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
      const failure = new Error('write failed')
      fixture.failWrites(failure)
      await expect(
        fixture.useCases.removeUrlsFromCustomProject({
          projectId: 'source',
          urls: ['https://example.com/a', 'https://example.com/c'],
        }),
      ).rejects.toBe(failure)
      await expect(
        fixture.reopen().reader.readVerifiedSavedTabsSnapshot(),
      ).resolves.toEqual(before)
    } finally {
      fixture.close()
    }
  })

  it.each(['single', 'bulk'] as const)(
    'domain %s deletion also removes all custom references after reopening',
    async (mode) => {
      const fixture = await createFixture()
      try {
        const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
        if (mode === 'single') {
          await fixture.useCases.deleteSavedUrl({
            tabGroupId: 'first',
            url: 'https://example.com/a',
          })
        } else {
          await fixture.useCases.deleteSavedUrls({
            tabGroupId: 'first',
            urls: ['https://example.com/a'],
          })
        }
        const after = await fixture
          .reopen()
          .reader.readVerifiedSavedTabsSnapshot()
        expect(after.savedTabs.memberships).toEqual(
          before.savedTabs.memberships.filter(({ urlId }) => urlId !== 'a'),
        )
        expect(after.savedTabs.urls).toEqual(
          before.savedTabs.urls.filter(({ id }) => id !== 'a'),
        )
      } finally {
        fixture.close()
      }
    },
  )

  it('moving a URL between projects preserves its domain membership and saved record', async () => {
    const fixture = await createFixture()
    try {
      const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
      await fixture.useCases.moveUrlBetweenCustomProjects({
        sourceProjectId: 'source',
        targetProjectId: 'other',
        url: 'https://example.com/b',
      })
      const after = await fixture
        .reopen()
        .reader.readVerifiedSavedTabsSnapshot()
      expect(after.savedTabs.urls).toEqual(before.savedTabs.urls)
      expect(
        after.savedTabs.memberships.filter(
          ({ collectionId }) => collectionId === 'first',
        ),
      ).toEqual(
        before.savedTabs.memberships.filter(
          ({ collectionId }) => collectionId === 'first',
        ),
      )
      expect(after.savedTabs.memberships).toContainEqual(
        expect.objectContaining({ collectionId: 'other', urlId: 'b' }),
      )
      expect(after.savedTabs.memberships).not.toContainEqual(
        expect.objectContaining({ collectionId: 'source', urlId: 'b' }),
      )
    } finally {
      fixture.close()
    }
  })

  it('Undo preserves URLs saved later into the same domain and project, including new categories and projects', async () => {
    const fixture = await createFixture()
    try {
      const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
      const undo = await fixture.useCases.getCustomProjectUndoSnapshot({
        includeSavedUrls: true,
        targets: [{ projectId: 'source', urls: ['https://example.com/a'] }],
      })
      await fixture.useCases.removeUrlFromCustomProject({
        projectId: 'source',
        url: 'https://example.com/a',
      })
      const added = {
        firstSavedAt: 4,
        firstSavedAtProvenance: 'exact' as const,
        id: 'new',
        lastSavedAt: 5,
        lastSavedAtProvenance: 'exact' as const,
        normalizedUrl: 'https://example.com/new',
        title: 'Later saved',
        updatedAt: 6,
        url: 'https://example.com/new',
      }
      const categories = ['first', 'source', 'later', 'new-domain'].map(
        (collectionId) => ({
          collectionId,
          createdAt: 4,
          id: `${collectionId}:later`,
          keywords: ['later'],
          name: 'Later',
          sortOrder: 4096,
          updatedAt: 5,
        }),
      )
      const memberships = ['first', 'source', 'later', 'new-domain'].map(
        (collectionId) => ({
          addedAt: 4,
          addedAtProvenance: 'exact' as const,
          categoryId: `${collectionId}:later`,
          collectionId,
          notes: 'Keep later data',
          sortOrder: 4096,
          updatedAt: 5,
          urlId: 'new',
        }),
      )
      await fixture.unitOfWork.commit({
        groups: {
          put: [
            {
              createdAt: 4,
              id: 'later-group',
              name: 'Later group',
              sortOrder: 4096,
              updatedAt: 5,
            },
          ],
        },
        urls: { put: [added] },
        categories: { put: categories },
        memberships: { put: memberships },
        collections: {
          put: [
            {
              createdAt: 4,
              definition: {
                type: 'custom',
                projectKeywords: {
                  domainKeywords: [],
                  titleKeywords: [],
                  urlKeywords: [],
                },
              },
              id: 'later',
              name: 'Later project',
              sortOrder: 4096,
              updatedAt: 5,
            },
            {
              createdAt: 4,
              definition: { type: 'domain', domain: 'example.com' },
              groupId: 'later-group',
              id: 'new-domain',
              name: 'Later domain',
              sortOrder: 4096,
              updatedAt: 5,
            },
          ],
        },
      })
      await fixture.useCases.restoreCustomProjectsSnapshot({
        payload: { ...undo, customProjects: undo.customProjects ?? [] },
      })
      const restored = await fixture
        .reopen()
        .reader.readVerifiedSavedTabsSnapshot()
      expect(restored.savedTabs.urls).toEqual(
        [...before.savedTabs.urls, added].toSorted((left, right) =>
          left.id.localeCompare(right.id),
        ),
      )
      for (const expected of [
        ...before.savedTabs.memberships,
        ...memberships,
      ]) {
        expect(restored.savedTabs.memberships).toContainEqual(expected)
      }
      expect(restored.savedTabs.memberships).toHaveLength(
        before.savedTabs.memberships.length + memberships.length,
      )
      for (const expected of [...before.savedTabs.categories, ...categories]) {
        expect(restored.savedTabs.categories).toContainEqual(expected)
      }
      expect(restored.savedTabs.collections).toContainEqual(
        expect.objectContaining({ id: 'later', name: 'Later project' }),
      )
      expect(restored.savedTabs.groups).toContainEqual(
        expect.objectContaining({ id: 'later-group', name: 'Later group' }),
      )
      expect(restored.savedTabs.collections).toContainEqual(
        expect.objectContaining({ id: 'new-domain', groupId: 'later-group' }),
      )
    } finally {
      fixture.close()
    }
  })

  it('Undo restores only its selected URLs and preserves later deletions and favorite edits', async () => {
    const fixture = await createFixture()
    try {
      const undo = await fixture.useCases.getCustomProjectUndoSnapshot({
        includeSavedUrls: true,
        targets: [{ projectId: 'source', urls: ['https://example.com/a'] }],
      })
      await fixture.useCases.removeUrlFromCustomProject({
        projectId: 'source',
        url: 'https://example.com/a',
      })
      await fixture.useCases.deleteSavedUrl({
        tabGroupId: 'unrelated',
        url: 'https://example.com/d',
      })
      await fixture.useCases.setSavedUrlFavorite({
        url: 'https://example.com/b',
        isFavorite: true,
      })
      await fixture.useCases.restoreCustomProjectsSnapshot({
        payload: { ...undo, customProjects: undo.customProjects ?? [] },
      })
      const restored = await fixture
        .reopen()
        .reader.readVerifiedSavedTabsSnapshot()
      expect(restored.savedTabs.urls.map(({ id }) => id)).toEqual([
        'a',
        'b',
        'c',
        'orphan',
      ])
      expect(
        restored.savedTabs.urls.find(({ id }) => id === 'b')?.isFavorite,
      ).toBe(true)
      expect(restored.savedTabs.memberships).not.toContainEqual(
        expect.objectContaining({ urlId: 'd' }),
      )
      // 後から削除した URL は戻さず、サイトの設定だけが残る (#1347)。
      expect(restored.savedTabs.collections).toContainEqual(
        expect.objectContaining({ groupId: 'work', id: 'unrelated' }),
      )
      expect(
        restored.savedTabs.memberships
          .filter(({ urlId }) => urlId === 'a')
          .map(({ collectionId }) => collectionId),
      ).toEqual(['first', 'other', 'source'])
    } finally {
      fixture.close()
    }
  })

  it('Undo joins a recreated domain by domain identity when saving after its last URL was deleted', async () => {
    const fixture = await createFixture()
    try {
      const undo = await fixture.useCases.getCustomProjectUndoSnapshot({
        includeSavedUrls: true,
        targets: [{ projectId: 'source', urls: ['https://example.com/c'] }],
      })
      await fixture.useCases.removeUrlFromCustomProject({
        projectId: 'source',
        url: 'https://example.com/c',
      })
      // サイトの記録ごと削除され、同じドメインが別 ID で作り直された状態。
      await fixture.unitOfWork.commit({
        categories: { delete: ['second:category'] },
        collections: {
          delete: ['second'],
          put: [
            {
              createdAt: 4,
              definition: { type: 'domain', domain: 'second.example' },
              groupId: 'work',
              id: 'recreated-second',
              name: 'second.example',
              sortOrder: 4096,
              updatedAt: 4,
            },
          ],
        },
        urls: {
          put: [
            {
              firstSavedAt: 4,
              firstSavedAtProvenance: 'exact',
              id: 'new',
              lastSavedAt: 4,
              lastSavedAtProvenance: 'exact',
              normalizedUrl: 'https://second.example/new',
              title: 'New',
              updatedAt: 4,
              url: 'https://second.example/new',
            },
          ],
        },
        memberships: {
          put: [
            {
              addedAt: 4,
              collectionId: 'recreated-second',
              sortOrder: 0,
              updatedAt: 4,
              urlId: 'new',
            },
          ],
        },
      })
      await fixture.useCases.restoreCustomProjectsSnapshot({
        payload: { ...undo, customProjects: undo.customProjects ?? [] },
      })
      const restored = await fixture
        .reopen()
        .reader.readVerifiedSavedTabsSnapshot()
      expect(
        restored.savedTabs.collections.filter(
          ({ definition }) =>
            definition.type === 'domain' &&
            definition.domain === 'second.example',
        ),
      ).toMatchObject([{ id: 'recreated-second', groupId: 'work' }])
      expect(
        restored.savedTabs.memberships
          .filter(({ collectionId }) => collectionId === 'recreated-second')
          .map(({ urlId }) => urlId)
          .toSorted(),
      ).toEqual(['c', 'new'])
      expect(restored.savedTabs.memberships).toContainEqual(
        expect.objectContaining({ collectionId: 'source', urlId: 'c' }),
      )
      expect(restored.savedTabs.urls.map(({ id }) => id)).toEqual([
        'a',
        'b',
        'c',
        'd',
        'new',
        'orphan',
      ])
    } finally {
      fixture.close()
    }
  })

  it('Undo reuses a URL saved again with a new ID and preserves current record and membership edits', async () => {
    const fixture = await createFixture()
    try {
      const undo = await fixture.useCases.getCustomProjectUndoSnapshot({
        includeSavedUrls: true,
        targets: [{ projectId: 'source', urls: ['https://example.com/a'] }],
      })
      await fixture.useCases.removeUrlFromCustomProject({
        projectId: 'source',
        url: 'https://example.com/a',
      })
      const recaptured = {
        firstSavedAt: 4,
        firstSavedAtProvenance: 'exact' as const,
        id: 'recaptured',
        isFavorite: false,
        lastSavedAt: 5,
        lastSavedAtProvenance: 'exact' as const,
        normalizedUrl: 'https://example.com/a',
        title: 'Saved again',
        updatedAt: 5,
        url: 'https://example.com/a',
      }
      const currentMemberships = [
        {
          addedAt: 4,
          addedAtProvenance: 'exact' as const,
          categoryId: 'first:edited',
          collectionId: 'first',
          notes: 'Edited domain memo',
          sortOrder: 4096,
          updatedAt: 5,
          urlId: 'recaptured',
        },
        {
          addedAt: 6,
          addedAtProvenance: 'legacy-fallback' as const,
          categoryId: 'source:edited',
          collectionId: 'source',
          notes: 'Edited project memo',
          sortOrder: 6144,
          updatedAt: 7,
          urlId: 'recaptured',
        },
      ]
      await fixture.unitOfWork.commit({
        categories: {
          put: ['first', 'source'].map((collectionId) => ({
            collectionId,
            createdAt: 4,
            id: `${collectionId}:edited`,
            keywords: [],
            name: 'Edited',
            sortOrder: 4096,
            updatedAt: 5,
          })),
        },
        urls: { put: [recaptured] },
        memberships: { put: currentMemberships },
      })
      await fixture.useCases.restoreCustomProjectsSnapshot({
        payload: { ...undo, customProjects: undo.customProjects ?? [] },
      })
      const restored = await fixture
        .reopen()
        .reader.readVerifiedSavedTabsSnapshot()
      expect(
        restored.savedTabs.urls.filter(({ url }) => url === recaptured.url),
      ).toEqual([recaptured])
      expect(restored.savedTabs.urls.map(({ id }) => id)).toEqual([
        'b',
        'c',
        'd',
        'orphan',
        'recaptured',
      ])
      expect(restored.savedTabs.memberships).not.toContainEqual(
        expect.objectContaining({ urlId: 'a' }),
      )
      expect(
        restored.savedTabs.memberships
          .filter(({ urlId }) => urlId === 'recaptured')
          .map(({ collectionId }) => collectionId),
      ).toEqual(['first', 'other', 'source'])
      // 並べ替えていなければ、ドメイン表示の Undo と同じく元の位置へ戻す (#1359)。
      expect(
        restored.savedTabs.memberships.filter(
          ({ collectionId, urlId }) =>
            urlId === 'recaptured' && collectionId !== 'other',
        ),
      ).toEqual(
        currentMemberships.map((membership) => ({
          ...membership,
          sortOrder: 0,
        })),
      )
      expect(restored.savedTabs.memberships).toContainEqual({
        addedAt: 3,
        addedAtProvenance: 'exact',
        categoryId: 'other:category',
        collectionId: 'other',
        notes: 'other-a',
        sortOrder: 0,
        updatedAt: 3,
        urlId: 'recaptured',
      })
    } finally {
      fixture.close()
    }
  })
})

describe('custom project deletion (#1314)', () => {
  it.each([
    { name: 'カテゴリに入れた URL がある', withCategory: true },
    { name: 'カテゴリに入れた URL がない', withCategory: false },
  ])(
    '$name プロジェクトを削除すると、URL は未分類に残る',
    async ({ withCategory }) => {
      const fixture = await createFixture()
      try {
        if (!withCategory) {
          await fixture.useCases.removeCategoryFromCustomProject({
            categoryName: 'Docs',
            projectId: 'source',
          })
        }
        const { savedTabs: before } =
          await fixture.reader.readVerifiedSavedTabsSnapshot()
        expect(
          before.memberships
            .filter(({ collectionId }) => collectionId === 'source')
            .map(({ categoryId }) => categoryId !== undefined),
        ).toEqual([withCategory, withCategory, withCategory])

        await fixture.useCases.deleteCustomProject({ projectId: 'source' })

        const { savedTabs: after } = await fixture
          .reopen()
          .reader.readVerifiedSavedTabsSnapshot()
        expect(checkPersistenceIntegrity(after).issues).toEqual(
          checkPersistenceIntegrity(before).issues,
        )
        expect(after.collections.map(({ id }) => id).toSorted()).toEqual([
          'custom-uncategorized',
          'first',
          'other',
          'second',
          'unrelated',
        ])
        expect(after.urls).toEqual(before.urls)
        // 元のプロジェクトのカテゴリだけが消え、ほかのカテゴリは変わらない。
        expect(after.categories).toEqual(
          before.categories.filter(
            ({ collectionId }) => collectionId !== 'source',
          ),
        )
        expect(
          after.memberships.filter(
            ({ collectionId }) => collectionId !== 'custom-uncategorized',
          ),
        ).toEqual(
          before.memberships.filter(
            ({ collectionId }) => collectionId !== 'source',
          ),
        )
        // カテゴリ以外（メモ、追加日時）は、そのまま未分類へ移る。
        expect(
          after.memberships.filter(
            ({ collectionId }) => collectionId === 'custom-uncategorized',
          ),
        ).toEqual(
          ['a', 'b', 'c'].map((urlId, sortOrder) => ({
            addedAt: 3,
            addedAtProvenance: 'exact',
            collectionId: 'custom-uncategorized',
            notes: `source-${urlId}`,
            sortOrder,
            updatedAt: expect.any(Number),
            urlId,
          })),
        )
      } finally {
        fixture.close()
      }
    },
  )

  it.each([
    { hasUncategorized: false, name: '未分類がまだない' },
    { hasUncategorized: true, name: '未分類に同じ URL がある' },
  ])(
    '$name ときも、元に戻すとカテゴリを含めて削除前と同じ記録になる',
    async ({ hasUncategorized }) => {
      const fixture = await createFixture()
      try {
        if (hasUncategorized) {
          // 先に other を消し、URL a と d が入った未分類を作る。
          await fixture.useCases.deleteCustomProject({ projectId: 'other' })
        }
        const before = await fixture.reader.readVerifiedSavedTabsSnapshot()

        const { undo } = await fixture.useCases.deleteCustomProject({
          projectId: 'source',
        })
        assert.isDefined(undo)
        await undo()

        const restored = await fixture
          .reopen()
          .reader.readVerifiedSavedTabsSnapshot()
        expect(restored.savedTabs).toEqual(before.savedTabs)
      } finally {
        fixture.close()
      }
    },
  )

  it('削除後に別の保存や変更があっても、それを残して、削除した分だけを元に戻す', async () => {
    const fixture = await createFixture()
    try {
      const { savedTabs: before } =
        await fixture.reader.readVerifiedSavedTabsSnapshot()
      const { undo } = await fixture.useCases.deleteCustomProject({
        projectId: 'source',
      })
      assert.isDefined(undo)
      const { project: later } = await fixture.useCases.createCustomProject({
        name: 'Later',
      })
      await fixture.useCases.addUrlToCustomProject({
        projectId: later.id,
        title: 'Later page',
        url: 'https://example.com/later',
      })
      await fixture.useCases.setSavedUrlFavorite({
        isFavorite: true,
        url: 'https://example.com/b',
      })
      await fixture.useCases.updateCustomProjectName({
        newName: 'Renamed',
        projectId: 'other',
      })
      const { savedTabs: changed } =
        await fixture.reader.readVerifiedSavedTabsSnapshot()

      await undo()

      const { savedTabs: restored } = await fixture
        .reopen()
        .reader.readVerifiedSavedTabsSnapshot()
      expect(checkPersistenceIntegrity(restored).issues).toEqual(
        checkPersistenceIntegrity(before).issues,
      )
      const ofSource = <Value extends { readonly collectionId: string }>(
        records: readonly Value[],
      ) => records.filter(({ collectionId }) => collectionId === 'source')
      // 削除で失われた分は、削除前の値に戻る。
      expect(restored.collections.find(({ id }) => id === 'source')).toEqual(
        before.collections.find(({ id }) => id === 'source'),
      )
      expect(ofSource(restored.categories)).toEqual(ofSource(before.categories))
      expect(ofSource(restored.memberships)).toEqual(
        ofSource(before.memberships),
      )
      // 削除後の保存と変更は、移動用の未分類を除いて、そのまま残る。
      const isNotUncategorized = (id: string) => id !== 'custom-uncategorized'
      expect(restored.urls).toEqual(changed.urls)
      expect(restored.collections.filter(({ id }) => id !== 'source')).toEqual(
        changed.collections.filter(({ id }) => isNotUncategorized(id)),
      )
      expect(
        restored.memberships.filter(
          ({ collectionId }) => collectionId !== 'source',
        ),
      ).toEqual(
        changed.memberships.filter(({ collectionId }) =>
          isNotUncategorized(collectionId),
        ),
      )
      expect(restored.urls.map(({ url }) => url)).toContain(
        'https://example.com/later',
      )
    } finally {
      fixture.close()
    }
  })

  it('同じ名前で作り直していれば、作り直したプロジェクトへ URL とカテゴリを戻す', async () => {
    const fixture = await createFixture()
    try {
      const { undo } = await fixture.useCases.deleteCustomProject({
        projectId: 'source',
      })
      assert.isDefined(undo)
      const { project: recreated } = await fixture.useCases.createCustomProject(
        { name: 'source' },
      )
      await fixture.useCases.addUrlToCustomProject({
        projectId: recreated.id,
        title: 'Later page',
        url: 'https://example.com/later',
      })
      await fixture.useCases.addUrlToCustomProject({
        projectId: recreated.id,
        title: 'a',
        url: 'https://example.com/a',
      })

      await undo()

      const reopened = fixture.reopen()
      const { savedTabs } =
        await reopened.reader.readVerifiedSavedTabsSnapshot()
      expect(
        savedTabs.collections
          .filter(({ definition }) => definition.type === 'custom')
          .map(({ name }) => name)
          .toSorted(),
      ).toEqual(['other', 'source'])
      const project = (await reopened.useCases.getCustomProjects()).find(
        ({ id }) => id === recreated.id,
      )
      assert.isDefined(project)
      const urlById = new Map(savedTabs.urls.map(({ id, url }) => [id, url]))
      expect(
        project.memberships.map(({ categoryId, notes, urlId }) => [
          urlById.get(urlId),
          project.collectionCategories.find(({ id }) => id === categoryId)
            ?.name,
          notes,
        ]),
      ).toEqual([
        ['https://example.com/later', undefined, undefined],
        ['https://example.com/a', 'Docs', 'source-a'],
        ['https://example.com/b', 'Docs', 'source-b'],
        ['https://example.com/c', 'Docs', 'source-c'],
      ])
      expect(
        new Set(project.memberships.map(({ sortOrder }) => sortOrder)).size,
      ).toBe(4)
    } finally {
      fixture.close()
    }
  })

  it('元に戻す保存に失敗したら、削除後の記録を変えない', async () => {
    const fixture = await createFixture()
    try {
      const { undo } = await fixture.useCases.deleteCustomProject({
        projectId: 'source',
      })
      assert.isDefined(undo)
      await fixture.useCases.createCustomProject({ name: 'Later' })
      const changed = await fixture.reader.readVerifiedSavedTabsSnapshot()
      const failure = new Error('undo write failed')
      fixture.failWrites(failure)

      await expect(undo()).rejects.toBe(failure)

      expect(
        await fixture.reopen().reader.readVerifiedSavedTabsSnapshot(),
      ).toEqual(changed)
    } finally {
      fixture.close()
    }
  })

  it('保存に失敗した削除は、何も変えず、元に戻す操作も返さない', async () => {
    const fixture = await createFixture()
    try {
      const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
      const failure = new Error('commit failed')
      fixture.failWrites(failure)

      await expect(
        fixture.useCases.deleteCustomProject({ projectId: 'source' }),
      ).rejects.toBe(failure)

      expect(await fixture.reader.readVerifiedSavedTabsSnapshot()).toEqual(
        before,
      )
    } finally {
      fixture.close()
    }
  })
})
