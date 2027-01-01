import { IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createBackgroundSavedTabsIndexedDbDataPlane } from '@/app/composition/backgroundSavedTabsIndexedDbDataPlane'
import { BrowserOpenError } from '@/contexts/saved-tabs/application/errors/BrowserOpenError'
import { UrlOpeningPostProcessingError } from '@/contexts/saved-tabs/application/errors/UrlOpeningPostProcessingError'
import type { PersistenceOperationGatePort } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import {
  createCustomCollectionFixture,
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import {
  createIndexedDbSavedTabsUseCases,
  createNativeIndexedDbSavedTabsRuntime,
} from './createIndexedDbSavedTabsUseCases'
import { createNativeCategoryAssignmentPort } from './NativeSavedTabsPersistenceAdapters'

const gate: PersistenceOperationGatePort = {
  runIndexedDbRead: async (operation) => operation(),
  runIndexedDbWrite: async (operation) => operation(),
}

describe('createIndexedDbSavedTabsUseCases', () => {
  it('resolves shared search URLs with project-specific metadata without changing the snapshot', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'project-search-urls',
      indexedDb: new IDBFactory(),
    })
    vi.stubGlobal('chrome', {
      storage: {
        local: { get: vi.fn(async () => ({})), set: vi.fn(), remove: vi.fn() },
      },
    })
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(manager, gate)
    const reader = new IndexedDbPersistenceSnapshotReader(manager, gate)
    const useCases = createIndexedDbSavedTabsUseCases({
      connectionManager: manager,
      operationGate: gate,
    })
    const sharedUrl = createUrlFixture(
      'shared',
      'https://example.com/shared',
      'Shared',
      10,
    )
    const otherUrl = createUrlFixture(
      'other',
      'https://example.com/other',
      'Other',
      20,
    )
    try {
      await unitOfWork.commit({
        categories: {
          put: [
            {
              id: 'later',
              name: 'Later',
              collectionId: 'reading',
              createdAt: 1,
              sortOrder: 0,
              updatedAt: 1,
              keywords: [],
            },
          ],
        },
        collections: {
          put: [
            createCustomCollectionFixture('reading', 'Reading List', 1),
            createCustomCollectionFixture('work', 'Work', 1, 1),
          ],
        },
        memberships: {
          put: [
            {
              ...createMembershipFixture('reading', 'shared', 1, 1),
              categoryId: 'later',
              notes: 'Read soon',
            },
            createMembershipFixture('reading', 'other', 1),
            {
              ...createMembershipFixture('work', 'shared', 1),
              notes: 'For work',
            },
          ],
        },
        urls: { put: [sharedUrl, otherUrl] },
      })
      const before = await reader.readVerifiedSavedTabsSnapshot()
      const projects = await useCases.getCustomProjects()
      const matches = await useCases.getProjectSearchUrls(projects)
      expect(matches.get('reading')).toEqual([
        { id: 'other', title: 'Other', url: otherUrl.url, savedAt: 20 },
        {
          id: 'shared',
          title: 'Shared',
          url: sharedUrl.url,
          savedAt: 10,
          category: 'Later',
          notes: 'Read soon',
        },
      ])
      expect(matches.get('work')).toEqual([
        {
          id: 'shared',
          title: 'Shared',
          url: sharedUrl.url,
          savedAt: 10,
          notes: 'For work',
        },
      ])
      expect(await reader.readVerifiedSavedTabsSnapshot()).toEqual(before)
    } finally {
      manager.close()
    }
  })

  it('forwards cancellation and progress through the native persistence session', async () => {
    const manager = new IndexedDbConnectionManager({
      databaseName: 'opening-cancel-session',
      indexedDb: new IDBFactory(),
    })
    const create = vi.fn(async ({ url }: { url: string }) => ({ url }))
    vi.stubGlobal('chrome', {
      tabs: { create },
      storage: {
        local: { get: vi.fn(async () => ({})), set: vi.fn(), remove: vi.fn() },
      },
    })
    const useCases = createIndexedDbSavedTabsUseCases({
      connectionManager: manager,
      operationGate: gate,
    })
    const urls = Array.from(
      { length: 12 },
      (_, i) => `https://example.com/${i}`,
    )
    const controller = new AbortController()
    const progress = vi.fn(
      ({ opened, failed }: { opened: number; failed: number }) => {
        if (opened + failed > 0) {
          controller.abort()
        }
      },
    )
    const result = await useCases.openAllSavedUrls(
      { mode: 'backgroundTabs', removeTabAfterOpen: false, urls },
      { signal: controller.signal, onProgress: progress },
    )
    expect(create).toHaveBeenCalledTimes(5)
    expect(result).toMatchObject({
      openedUrls: urls.slice(0, 5),
      failedUrls: [],
      cancelledUrls: urls.slice(5),
    })
    expect(progress).toHaveBeenLastCalledWith({
      total: 12,
      opened: 5,
      failed: 0,
    })
    manager.close()
  })

  describe.each(['single', 'bulk', 'cancelledBulk'] as const)(
    '%s URL opening',
    (mode) => {
      it.each(['quota', 'revisionConflict'] as const)(
        'preserves confirmed opening outcomes after native %s commit failure and reload',
        async (failure) => {
          const indexedDb = new IDBFactory()
          const databaseName = `opening-commit-failure-${mode}-${failure}`
          const manager = new IndexedDbConnectionManager({
            databaseName,
            indexedDb,
          })
          const unitOfWork = new IndexedDbPersistenceUnitOfWork(manager, gate)
          const collection = {
            createdAt: 1,
            definition: { domain: 'example.com', type: 'domain' as const },
            id: 'domain-example',
            name: 'example.com',
            sortOrder: 0,
            updatedAt: 1,
          }
          const urls =
            mode === 'cancelledBulk'
              ? Array.from({ length: 12 }, (_, i) => `https://example.com/${i}`)
              : ['https://example.com/a', 'https://example.com/b']
          await unitOfWork.commit({
            collections: { put: [collection] },
            memberships: {
              put: urls.map((_url, index) => ({
                addedAt: 1,
                collectionId: collection.id,
                sortOrder: index,
                updatedAt: 1,
                urlId: `url-${index}`,
              })),
            },
            urls: {
              put: urls.map((url, index) => ({
                firstSavedAt: 1,
                id: `url-${index}`,
                lastSavedAt: 1,
                normalizedUrl: url,
                title: url,
                updatedAt: 1,
                url,
              })),
            },
          })
          const reader = new IndexedDbPersistenceSnapshotReader(manager, gate)
          let expectedSnapshot = await reader.readConsistentSnapshot()
          const tabsCreate = vi.fn(async ({ url }: { url: string }) => {
            if (url === urls[1]) {
              throw new BrowserOpenError('tabLimit')
            }
            if (failure === 'revisionConflict' && url === urls[0]) {
              await unitOfWork.commit({
                collections: {
                  put: [
                    { ...collection, name: 'Concurrent change', updatedAt: 2 },
                  ],
                },
              })
              expectedSnapshot = await reader.readConsistentSnapshot()
            }
            return { url }
          })
          vi.stubGlobal('chrome', {
            tabs: { create: tabsCreate },
            storage: {
              local: {
                get: vi.fn(async () => ({})),
                remove: vi.fn(),
                set: vi.fn(),
              },
            },
          })
          const operationGate: PersistenceOperationGatePort = {
            runIndexedDbRead: gate.runIndexedDbRead,
            runIndexedDbWrite: async (operation) => {
              if (failure === 'quota') {
                throw new DOMException(
                  'private quota diagnostics',
                  'QuotaExceededError',
                )
              }
              return operation()
            },
          }
          const useCases = createIndexedDbSavedTabsUseCases({
            connectionManager: manager,
            operationGate,
          })
          const controller = new AbortController()
          const result =
            mode === 'single'
              ? useCases.openSavedUrl({
                  origin: 'click',
                  settings: {
                    removeTabAfterExternalDrop: false,
                    removeTabAfterOpen: true,
                  },
                  urlRecordId: 'url-0',
                })
              : useCases.openAllSavedUrls(
                  {
                    mode: 'backgroundTabs',
                    removeTabAfterOpen: true,
                    urls,
                  },
                  mode === 'cancelledBulk'
                    ? {
                        signal: controller.signal,
                        onProgress: ({ opened, failed }) => {
                          if (opened + failed > 0) {
                            controller.abort()
                          }
                        },
                      }
                    : undefined,
                )

          await expect(result).rejects.toBeInstanceOf(
            UrlOpeningPostProcessingError,
          )
          await expect(result).rejects.toMatchObject({
            openedUrls:
              mode === 'cancelledBulk'
                ? urls.slice(0, 5).filter((_, i) => i !== 1)
                : [urls[0]],
            failedUrls:
              mode !== 'single' ? [{ url: urls[1], reason: 'tabLimit' }] : [],
            cancelledUrls: mode === 'cancelledBulk' ? urls.slice(5) : [],
            message: 'URL opening succeeded, but updating saved URLs failed.',
          })
          await expect(result).rejects.not.toHaveProperty('cause')
          const expectedCalls = { single: 1, bulk: 2, cancelledBulk: 5 }
          expect(tabsCreate).toHaveBeenCalledTimes(expectedCalls[mode])
          manager.close()
          const reopened = new IndexedDbConnectionManager({
            databaseName,
            indexedDb,
          })
          await expect(
            new IndexedDbPersistenceSnapshotReader(
              reopened,
              gate,
            ).readConsistentSnapshot(),
          ).resolves.toStrictEqual(expectedSnapshot)
          expect(expectedSnapshot.revision).toBe(failure === 'quota' ? 1 : 2)
          expect(expectedSnapshot.savedTabs.urls).toHaveLength(urls.length)
          expect(expectedSnapshot.savedTabs.memberships).toHaveLength(
            urls.length,
          )
          reopened.close()
        },
      )
    },
  )

  it.each([false, true])(
    'persists domain array order through reorder and presentation saves (categorized=%s)',
    async (categorized) => {
      vi.stubGlobal('chrome', {
        storage: {
          local: {
            get: vi.fn(async () => ({})),
            remove: vi.fn(),
            set: vi.fn(),
          },
        },
      })
      const indexedDb = new IDBFactory()
      const databaseName = `domain-array-order-${String(categorized)}`
      const manager = new IndexedDbConnectionManager({
        databaseName,
        indexedDb,
      })
      const groupId = categorized ? 'group-docs' : undefined
      const collections = [
        {
          createdAt: 1,
          definition: { domain: 'first.example', type: 'domain' as const },
          ...(groupId ? { groupId } : {}),
          id: 'domain-first',
          name: 'first.example',
          sortOrder: 100,
          updatedAt: 1,
        },
        {
          createdAt: 1,
          definition: { domain: 'second.example', type: 'domain' as const },
          ...(groupId ? { groupId } : {}),
          id: 'domain-second',
          name: 'second.example',
          sortOrder: 200,
          updatedAt: 1,
        },
        {
          createdAt: 1,
          definition: {
            type: 'custom' as const,
            projectKeywords: {
              domainKeywords: [],
              titleKeywords: [],
              urlKeywords: [],
            },
          },
          id: 'custom-project',
          name: 'Custom',
          sortOrder: 777,
          updatedAt: 1,
        },
      ]
      const unitOfWork = new IndexedDbPersistenceUnitOfWork(manager, gate)
      await unitOfWork.commit({
        collections: { put: collections },
        groups: {
          put: groupId
            ? [
                {
                  createdAt: 1,
                  id: groupId,
                  name: 'Docs',
                  sortOrder: 0,
                  updatedAt: 1,
                },
              ]
            : [],
        },
      })
      const native = createNativeIndexedDbSavedTabsRuntime({
        connectionManager: manager,
        operationGate: gate,
      })
      const useCases = createIndexedDbSavedTabsUseCases({
        connectionManager: manager,
        operationGate: gate,
      })
      const page = await useCases.getSavedTabsPageData()
      const reversed = page.tabGroups.toReversed()
      if (groupId) {
        await useCases.reorderDomainsInCategory({
          categoryId: groupId,
          updatedDomains: reversed,
        })
      } else {
        await useCases.reorderTabGroups({
          tabGroupIds: reversed.map(({ id }) => id),
        })
      }
      const confirmed = await useCases.getSavedTabsPageData()
      expect(confirmed.tabGroups.map(({ id }) => id)).toEqual([
        'domain-second',
        'domain-first',
      ])
      // Category keyword/order saves use presentation DTOs. They must preserve the
      // confirmed domain order even though that projection carries no rank.
      const presentationGroups = page.tabGroups.map((group) => ({
        ...group,
        collection: { ...group.collection, sortOrder: 0 },
      }))
      await native.session.run(async (state) => {
        await createNativeCategoryAssignmentPort(
          state,
          native.deps,
        ).saveTabGroups(presentationGroups)
      })
      manager.close()
      const restarted = new IndexedDbConnectionManager({
        databaseName,
        indexedDb,
      })
      const reader = new IndexedDbPersistenceSnapshotReader(restarted, gate)
      const after = await createIndexedDbSavedTabsUseCases({
        connectionManager: restarted,
        operationGate: gate,
      }).getSavedTabsPageData()
      expect(after.tabGroups.map(({ id }) => id)).toEqual([
        'domain-second',
        'domain-first',
      ])
      expect(
        after.parentCategories.flatMap(({ collections }) =>
          collections.map(({ id }) => id),
        ),
      ).toEqual(categorized ? ['domain-second', 'domain-first'] : [])
      const snapshot = await reader.readConsistentSnapshot()
      expect(
        snapshot.savedTabs.collections.find(
          ({ id }) => id === 'custom-project',
        ),
      ).toEqual(collections[2])
      restarted.close()
    },
  )

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads and writes the production bundle through IndexedDB only', async () => {
    const storageGet = vi.fn(async (key: unknown) =>
      key === 'userSettings' ? {} : {},
    )
    const storageSet = vi.fn()
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: storageGet,
          remove: vi.fn(),
          set: storageSet,
        },
      },
    })
    const manager = new IndexedDbConnectionManager({
      databaseName: 'saved-tabs-production-bundle-test',
      indexedDb: new IDBFactory(),
    })
    await new IndexedDbPersistenceUnitOfWork(manager, gate).commit({
      collections: {
        put: [
          {
            createdAt: 1,
            definition: { domain: 'example.com', type: 'domain' },
            id: 'domain-example',
            name: 'example.com',
            sortOrder: 0,
            updatedAt: 1,
          },
        ],
      },
      memberships: {
        put: [
          {
            addedAt: 1,
            collectionId: 'domain-example',
            sortOrder: 0,
            updatedAt: 1,
            urlId: 'url-1',
          },
        ],
      },
      urls: {
        put: [
          {
            firstSavedAt: 1,
            id: 'url-1',
            lastSavedAt: 1,
            normalizedUrl: 'https://example.com/',
            title: 'Example',
            updatedAt: 1,
            url: 'https://example.com/',
          },
        ],
      },
    })
    const useCases = createIndexedDbSavedTabsUseCases({
      operationGate: gate,
      connectionManager: manager,
    })

    const page = await useCases.getSavedTabsPageData()
    expect(page.tabGroups).toEqual([
      expect.objectContaining({
        collection: expect.objectContaining({
          definition: { domain: 'example.com', type: 'domain' },
        }),
        resolvedUrls: [expect.objectContaining({ id: 'url-1' })],
      }),
    ])
    expect(storageGet).toHaveBeenCalledWith('userSettings')
    expect(storageGet).not.toHaveBeenCalledWith('savedTabs')

    await useCases.createCustomProject({ name: 'Research' })
    const snapshot = await new IndexedDbPersistenceSnapshotReader(
      manager,
      gate,
    ).readVerifiedSavedTabsSnapshot()
    expect(
      snapshot.savedTabs.collections.some(
        ({ definition }) => definition.type === 'custom',
      ),
    ).toBe(true)
    expect(snapshot.revision).toBe(2)
    expect(storageSet).not.toHaveBeenCalled()
  })

  it('ドメインの並び替えを保存後に再読込してもカテゴリ内の順序を維持する', async () => {
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          remove: vi.fn(),
          set: vi.fn(),
        },
      },
    })
    const databaseName = 'saved-tabs-domain-reorder-reload-test'
    const indexedDb = new IDBFactory()
    const manager = new IndexedDbConnectionManager({
      databaseName,
      indexedDb,
    })
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(manager, gate)
    await unitOfWork.commit({
      collections: {
        put: [
          {
            createdAt: 1,
            definition: { domain: 'first.example', type: 'domain' },
            groupId: 'group-docs',
            id: 'domain-first',
            name: 'first.example',
            sortOrder: 0,
            updatedAt: 1,
          },
          {
            createdAt: 1,
            definition: { domain: 'second.example', type: 'domain' },
            groupId: 'group-docs',
            id: 'domain-second',
            name: 'second.example',
            sortOrder: 1,
            updatedAt: 1,
          },
        ],
      },
      groups: {
        put: [
          {
            createdAt: 1,
            id: 'group-docs',
            name: 'Docs',
            sortOrder: 0,
            updatedAt: 1,
          },
        ],
      },
    })

    const useCases = createIndexedDbSavedTabsUseCases({
      operationGate: gate,
      connectionManager: manager,
    })
    const before = await useCases.getSavedTabsPageData()
    expect(before.parentCategories[0]?.collections.map(({ id }) => id)).toEqual(
      ['domain-first', 'domain-second'],
    )

    await useCases.reorderDomainsInCategory({
      categoryId: 'group-docs',
      updatedDomains: before.tabGroups.toReversed(),
    })

    manager.close()
    const reloadedManager = new IndexedDbConnectionManager({
      databaseName,
      indexedDb,
    })
    const reloadedUseCases = createIndexedDbSavedTabsUseCases({
      operationGate: gate,
      connectionManager: reloadedManager,
    })
    const after = await reloadedUseCases.getSavedTabsPageData()

    expect(after.parentCategories[0]?.collections.map(({ id }) => id)).toEqual([
      'domain-second',
      'domain-first',
    ])
  })

  it('カテゴリキーワード保存時に対象collectionの既存membershipをordered categoryへ再分類する', async () => {
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          remove: vi.fn(),
          set: vi.fn(),
        },
      },
    })
    const manager = new IndexedDbConnectionManager({
      databaseName: 'saved-tabs-category-keyword-reclassification-test',
      indexedDb: new IDBFactory(),
    })
    const matchingMembership = {
      addedAt: 1,
      addedAtProvenance: 'exact' as const,
      collectionId: 'domain-example',
      notes: 'matching keep',
      sortOrder: 0,
      updatedAt: 1,
      urlId: 'url-members',
    }
    const unmatchedMembership = {
      addedAt: 3,
      addedAtProvenance: 'exact' as const,
      categoryId: 'category-existing',
      collectionId: 'domain-example',
      notes: 'keep',
      sortOrder: 2,
      updatedAt: 3,
      urlId: 'url-unmatched',
    }
    const alreadyCategorizedMembership = {
      addedAt: 4,
      categoryId: 'category-members',
      collectionId: 'domain-example',
      sortOrder: 3,
      updatedAt: 4,
      urlId: 'url-already-categorized',
    }
    const otherCollectionMembership = {
      addedAt: 5,
      collectionId: 'domain-other',
      notes: 'other',
      sortOrder: 0,
      updatedAt: 5,
      urlId: 'url-other',
    }
    await new IndexedDbPersistenceUnitOfWork(manager, gate).commit({
      categories: {
        put: [
          {
            collectionId: 'domain-example',
            createdAt: 1,
            id: 'category-team',
            keywords: ['team', ''],
            name: 'Team',
            sortOrder: 0,
            updatedAt: 1,
          },
          {
            collectionId: 'domain-example',
            createdAt: 1,
            id: 'category-members',
            keywords: [],
            name: 'Members',
            sortOrder: 1,
            updatedAt: 1,
          },
          {
            collectionId: 'domain-example',
            createdAt: 1,
            id: 'category-existing',
            keywords: [],
            name: 'Existing',
            sortOrder: 2,
            updatedAt: 1,
          },
        ],
      },
      collections: {
        put: [
          {
            createdAt: 1,
            definition: { domain: 'example.com', type: 'domain' },
            id: 'domain-example',
            name: 'example.com',
            sortOrder: 0,
            updatedAt: 1,
          },
          {
            createdAt: 1,
            definition: { domain: 'other.example', type: 'domain' },
            id: 'domain-other',
            name: 'other.example',
            sortOrder: 1,
            updatedAt: 1,
          },
        ],
      },
      memberships: {
        put: [
          matchingMembership,
          {
            addedAt: 2,
            collectionId: 'domain-example',
            sortOrder: 1,
            updatedAt: 2,
            urlId: 'url-overlap',
          },
          unmatchedMembership,
          alreadyCategorizedMembership,
          otherCollectionMembership,
        ],
      },
      urls: {
        put: [
          {
            firstSavedAt: 1,
            id: 'url-members',
            lastSavedAt: 1,
            normalizedUrl: 'https://example.com/members',
            title: 'MEMBER handbook',
            updatedAt: 1,
            url: 'https://example.com/members',
          },
          {
            firstSavedAt: 1,
            id: 'url-overlap',
            lastSavedAt: 1,
            normalizedUrl: 'https://example.com/team-member',
            title: 'Team Member dashboard',
            updatedAt: 1,
            url: 'https://example.com/team-member',
          },
          {
            firstSavedAt: 1,
            id: 'url-unmatched',
            lastSavedAt: 1,
            normalizedUrl: 'https://example.com/unmatched',
            title: 'Unrelated article',
            updatedAt: 1,
            url: 'https://example.com/unmatched',
          },
          {
            firstSavedAt: 1,
            id: 'url-already-categorized',
            lastSavedAt: 1,
            normalizedUrl: 'https://example.com/already-categorized',
            title: 'Existing member profile',
            updatedAt: 1,
            url: 'https://example.com/already-categorized',
          },
          {
            firstSavedAt: 1,
            id: 'url-other',
            lastSavedAt: 1,
            normalizedUrl: 'https://other.example/member',
            title: 'Member in another collection',
            updatedAt: 1,
            url: 'https://other.example/member',
          },
        ],
      },
    })
    const useCases = createIndexedDbSavedTabsUseCases({
      operationGate: gate,
      connectionManager: manager,
    })

    await useCases.setCategoryKeywords({
      categoryName: 'Members',
      keywords: ['member'],
      tabGroupId: 'domain-example',
    })

    const snapshot = await new IndexedDbPersistenceSnapshotReader(
      manager,
      gate,
    ).readVerifiedSavedTabsSnapshot()
    const membershipByUrlId = new Map(
      snapshot.savedTabs.memberships.map((membership) => [
        membership.urlId,
        membership,
      ]),
    )
    expect(
      snapshot.savedTabs.categories.find(({ id }) => id === 'category-members'),
    ).toMatchObject({
      id: 'category-members',
      keywords: ['member'],
    })
    expect(membershipByUrlId.get('url-members')).toMatchObject({
      ...matchingMembership,
      categoryId: 'category-members',
      updatedAt: expect.any(Number),
    })
    expect(membershipByUrlId.get('url-members')?.updatedAt).toBeGreaterThan(1)
    expect(membershipByUrlId.get('url-overlap')).toMatchObject({
      categoryId: 'category-team',
    })
    expect(membershipByUrlId.get('url-unmatched')).toStrictEqual(
      unmatchedMembership,
    )
    expect(membershipByUrlId.get('url-already-categorized')).toStrictEqual(
      alreadyCategorizedMembership,
    )
    expect(membershipByUrlId.get('url-other')).toStrictEqual(
      otherCollectionMembership,
    )
    expect(snapshot.revision).toBe(2)
  })

  it('propagates an IndexedDB open failure without reading or writing legacy saved-tabs storage', async () => {
    const storageGet = vi.fn(async () => ({}))
    const storageSet = vi.fn()
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: storageGet,
          remove: vi.fn(),
          set: storageSet,
        },
      },
    })
    const indexedDb = new IDBFactory()
    const error = new Error('indexeddb unavailable')
    vi.spyOn(indexedDb, 'open').mockImplementation(() => {
      throw error
    })
    const manager = new IndexedDbConnectionManager({
      databaseName: 'saved-tabs-production-bundle-failure-test',
      indexedDb,
    })
    const useCases = createIndexedDbSavedTabsUseCases({
      operationGate: gate,
      connectionManager: manager,
    })

    await expect(useCases.getSavedTabs()).rejects.toMatchObject({
      code: 'OPEN_FAILED',
      message: 'IndexedDB connection open failed.',
    })
    expect(storageGet).not.toHaveBeenCalledWith('savedTabs')
    expect(storageSet).not.toHaveBeenCalled()
  })

  it('unrelated custom-project and expiry removals preserve a pre-existing legacy orphan', async () => {
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          remove: vi.fn(),
          set: vi.fn(),
        },
      },
    })
    const manager = new IndexedDbConnectionManager({
      databaseName: 'saved-tabs-targeted-orphan-cleanup-test',
      indexedDb: new IDBFactory(),
    })
    await new IndexedDbPersistenceUnitOfWork(manager, gate).commit({
      collections: {
        put: [
          {
            createdAt: 1,
            definition: {
              projectKeywords: {
                domainKeywords: [],
                titleKeywords: [],
                urlKeywords: [],
              },
              type: 'custom',
            },
            id: 'project',
            name: 'Project',
            sortOrder: 0,
            updatedAt: 1,
          },
          {
            createdAt: 1,
            definition: { domain: 'expired.example', type: 'domain' },
            id: 'expired-domain',
            name: 'expired.example',
            sortOrder: 1,
            updatedAt: 1,
          },
        ],
      },
      memberships: {
        put: [
          {
            addedAt: 1,
            collectionId: 'project',
            sortOrder: 0,
            updatedAt: 1,
            urlId: 'selected-url',
          },
          {
            addedAt: 1,
            collectionId: 'expired-domain',
            sortOrder: 0,
            updatedAt: 1,
            urlId: 'expired-url',
          },
        ],
      },
      urls: {
        put: [
          {
            firstSavedAt: 1,
            id: 'legacy-orphan',
            lastSavedAt: 1,
            normalizedUrl: 'https://orphan.example/',
            title: 'Legacy orphan',
            updatedAt: 1,
            url: 'https://orphan.example/',
          },
          {
            firstSavedAt: 1,
            id: 'selected-url',
            lastSavedAt: 1,
            normalizedUrl: 'https://selected.example/',
            title: 'Selected URL',
            updatedAt: 1,
            url: 'https://selected.example/',
          },
          {
            firstSavedAt: 1,
            id: 'expired-url',
            lastSavedAt: 1,
            normalizedUrl: 'https://expired.example/',
            title: 'Expired URL',
            updatedAt: 1,
            url: 'https://expired.example/',
          },
        ],
      },
    })
    const snapshotReader = new IndexedDbPersistenceSnapshotReader(manager, gate)
    const useCases = createIndexedDbSavedTabsUseCases({
      operationGate: gate,
      connectionManager: manager,
    })

    await useCases.removeUrlFromCustomProject({
      projectId: 'project',
      url: 'https://selected.example/',
    })

    const afterProjectRemoval =
      await snapshotReader.readVerifiedSavedTabsSnapshot()
    expect(afterProjectRemoval.savedTabs.urls.map(({ id }) => id)).toEqual(
      expect.arrayContaining(['legacy-orphan', 'expired-url']),
    )
    expect(afterProjectRemoval.savedTabs.urls).toHaveLength(2)

    const runtime = createNativeIndexedDbSavedTabsRuntime({
      operationGate: gate,
      connectionManager: manager,
    })
    const dataPlane = createBackgroundSavedTabsIndexedDbDataPlane({
      idGenerator: () => 'unused',
      now: () => 3,
      readExpiredUrls: async () => snapshotReader.readExpiredUrls(),
      readSnapshot: async () => snapshotReader.readVerifiedSavedTabsSnapshot(),
      session: runtime.session,
    })
    await dataPlane.removeExpiredUrls(2, 3, {
      protectFavoriteFromAutoRemoval: true,
    })

    const afterExpiryRemoval =
      await snapshotReader.readVerifiedSavedTabsSnapshot()
    expect(afterExpiryRemoval.savedTabs.urls.map(({ id }) => id)).toStrictEqual(
      ['legacy-orphan'],
    )
    expect(afterExpiryRemoval.savedTabs.memberships).toStrictEqual([])
    await expect(snapshotReader.readExpiredUrls()).resolves.toEqual([
      expect.objectContaining({
        url: expect.objectContaining({ id: 'expired-url' }),
      }),
    ])
  })

  it('legacy 共有 URL を開いて再保存した後も reload 用 snapshot を健全に保つ', async () => {
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          remove: vi.fn(),
          set: vi.fn(),
        },
      },
      tabs: {
        create: vi.fn(async ({ url }: { readonly url: string }) => ({ url })),
      },
    })
    const manager = new IndexedDbConnectionManager({
      databaseName: 'saved-tabs-legacy-open-resave-reload-test',
      indexedDb: new IDBFactory(),
    })
    const unitOfWork = new IndexedDbPersistenceUnitOfWork(manager, gate)
    await unitOfWork.commit({
      collections: {
        put: [
          {
            createdAt: 1,
            definition: { domain: 'example.com', type: 'domain' },
            id: 'legacy-domain',
            name: 'example.com',
            sortOrder: 0,
            updatedAt: 1,
          },
          {
            createdAt: 1,
            definition: {
              projectKeywords: {
                domainKeywords: [],
                titleKeywords: [],
                urlKeywords: [],
              },
              type: 'custom',
            },
            id: 'legacy-project',
            name: 'Legacy project',
            sortOrder: 0,
            updatedAt: 1,
          },
        ],
      },
      memberships: {
        put: [
          {
            addedAt: 1,
            collectionId: 'legacy-domain',
            sortOrder: 0,
            updatedAt: 1,
            urlId: 'legacy-url',
          },
          {
            addedAt: 1,
            collectionId: 'legacy-project',
            sortOrder: 0,
            updatedAt: 1,
            urlId: 'legacy-url',
          },
        ],
      },
      urls: {
        put: [
          {
            firstSavedAt: 1,
            id: 'legacy-url',
            lastSavedAt: 1,
            normalizedUrl: 'https://example.com/',
            title: 'Legacy URL',
            updatedAt: 1,
            url: 'https://example.com/',
          },
        ],
      },
    })
    const useCases = createIndexedDbSavedTabsUseCases({
      operationGate: gate,
      connectionManager: manager,
    })

    await useCases.openSavedUrl({
      origin: 'click',
      settings: {
        removeTabAfterExternalDrop: false,
        removeTabAfterOpen: true,
      },
      urlRecordId: 'legacy-url' as never,
    })

    const runtime = createNativeIndexedDbSavedTabsRuntime({
      operationGate: gate,
      connectionManager: manager,
    })
    const snapshotReader = new IndexedDbPersistenceSnapshotReader(manager, gate)
    const dataPlane = createBackgroundSavedTabsIndexedDbDataPlane({
      idGenerator: () => 'resaved-url',
      now: () => 2,
      readExpiredUrls: async () => snapshotReader.readExpiredUrls(),
      readSnapshot: async () => snapshotReader.readVerifiedSavedTabsSnapshot(),
      session: runtime.session,
    })
    await dataPlane.saveTabs([
      { title: 'Legacy URL resaved', url: 'https://example.com/' },
    ])

    const reloaded = await snapshotReader.readVerifiedSavedTabsSnapshot()
    expect(reloaded.savedTabs.urls).toEqual([
      expect.objectContaining({
        id: 'resaved-url',
        normalizedUrl: 'https://example.com/',
      }),
    ])
    expect(reloaded.savedTabs.memberships).toHaveLength(2)
  })

  it('warning-only orphan URL を再保存すると既存 ID と firstSavedAt を保持する', async () => {
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          remove: vi.fn(),
          set: vi.fn(),
        },
      },
    })
    const manager = new IndexedDbConnectionManager({
      databaseName: 'saved-tabs-orphan-resave-test',
      indexedDb: new IDBFactory(),
    })
    await new IndexedDbPersistenceUnitOfWork(manager, gate).commit({
      urls: {
        put: [
          {
            firstSavedAt: 1,
            id: 'legacy-orphan',
            lastSavedAt: 1,
            normalizedUrl: 'https://orphan.example/',
            title: 'Legacy orphan',
            updatedAt: 1,
            url: 'https://orphan.example/',
          },
        ],
      },
    })
    const snapshotReader = new IndexedDbPersistenceSnapshotReader(manager, gate)
    const runtime = createNativeIndexedDbSavedTabsRuntime({
      operationGate: gate,
      connectionManager: manager,
    })
    const dataPlane = createBackgroundSavedTabsIndexedDbDataPlane({
      idGenerator: () => 'duplicate-url',
      now: () => 2,
      readExpiredUrls: async () => snapshotReader.readExpiredUrls(),
      readSnapshot: async () => snapshotReader.readVerifiedSavedTabsSnapshot(),
      session: runtime.session,
    })

    await dataPlane.saveTabs([
      { title: 'Legacy orphan resaved', url: 'https://orphan.example/' },
    ])

    const reloaded = await snapshotReader.readVerifiedSavedTabsSnapshot()
    expect(reloaded.savedTabs.urls).toEqual([
      expect.objectContaining({
        firstSavedAt: 1,
        id: 'legacy-orphan',
        lastSavedAt: 2,
      }),
    ])
    expect(reloaded.savedTabs.memberships).toHaveLength(2)
  })
})
