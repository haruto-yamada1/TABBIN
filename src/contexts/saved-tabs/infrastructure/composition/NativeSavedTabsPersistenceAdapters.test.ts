import { describe, expect, it, vi } from 'vitest'

import type { CustomProjectsCommandService } from '@/contexts/saved-tabs/application/ports/CustomProjectsCommandService'
import { createGetCustomProjectUndoSnapshotQuery } from '@/contexts/saved-tabs/application/queries/GetCustomProjectUndoSnapshotQuery'
import { createRestoreCustomProjectsSnapshotUseCase } from '@/contexts/saved-tabs/application/use-cases/RestoreCustomProjectsSnapshotUseCase'
import { createSetSavedUrlFavoriteUseCase } from '@/contexts/saved-tabs/application/use-cases/SetSavedUrlFavoriteUseCase'
import { createParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import { createUrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import type { UrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import { createCustomProjectId } from '@/contexts/saved-tabs/domain/value-objects/CustomProjectId'

import type { IndexedDbSavedTabsMutableState } from './IndexedDbSavedTabsSessionService'
import { createNativeSavedTabsPersistenceAdapters } from './NativeSavedTabsPersistenceAdapters'

const createState = (): IndexedDbSavedTabsMutableState => ({
  categories: [],
  collections: [],
  groups: [],
  memberships: [],
  urls: [],
})

const createExternalDeps = () => {
  let nextId = 0
  return {
    browserTabPort: { open: vi.fn() },
    browserWindowPort: { openWithUrls: vi.fn() },
    clock: { now: () => 100 },
    idGenerator: { generate: () => `generated-${nextId++}` },
    messagingPort: { send: vi.fn() },
    storageChangePort: { subscribe: vi.fn() },
    userSettingsRepository: {
      findAll: vi.fn(),
      save: vi.fn(),
    },
  } satisfies Parameters<typeof createNativeSavedTabsPersistenceAdapters>[1]
}

const createCustomCollection = (id: string) => ({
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
  sortOrder: 0,
  updatedAt: 1,
})

describe('createNativeSavedTabsPersistenceAdapters timestamp provenance', () => {
  it.each([
    ['exact', 'exact'],
    ['legacy-fallback', 'legacy-fallback'],
    ['legacy-fallback', 'exact'],
    [undefined, undefined],
  ] as const)(
    'custom deletion Undo preserves URL history (%s/%s) and subsequently saved URLs',
    async (firstProvenance, lastProvenance) => {
      const state = createState()
      state.collections = [createCustomCollection('project')]
      const original = {
        favIconUrl: '',
        firstSavedAt: 10,
        ...(firstProvenance ? { firstSavedAtProvenance: firstProvenance } : {}),
        id: 'selected',
        isFavorite: true,
        lastSavedAt: 20,
        ...(lastProvenance ? { lastSavedAtProvenance: lastProvenance } : {}),
        normalizedUrl: 'https://example.com/path',
        title: 'Original title',
        updatedAt: 30,
        url: 'https://EXAMPLE.com/path',
      }
      state.urls = [original]
      state.memberships = [
        {
          addedAt: 1,
          collectionId: 'project',
          sortOrder: 0,
          updatedAt: 1,
          urlId: 'selected',
        },
      ]
      const adapters = createNativeSavedTabsPersistenceAdapters(
        state,
        createExternalDeps(),
      )
      const snapshot = await createGetCustomProjectUndoSnapshotQuery(adapters)({
        includeSavedUrls: true,
      })
      expect(snapshot.urlRecordsRaw).toEqual([original])
      expect(snapshot.urlRecordsRaw?.[0]).not.toBe(state.urls[0])
      await adapters.customProjectsCommandService.removeUrlFromCustomProject(
        'project',
        original.url,
      )
      expect(state.urls).toEqual([])
      const subsequentlySaved = {
        ...original,
        id: 'new',
        url: 'https://new.example/',
        normalizedUrl: 'https://new.example/',
      }
      state.urls.push(subsequentlySaved)

      await createRestoreCustomProjectsSnapshotUseCase(adapters)({
        payload: { ...snapshot, customProjects: snapshot.customProjects ?? [] },
      })

      expect(state.urls).toEqual([subsequentlySaved, original])
      expect(state.urls[1]).not.toBe(snapshot.urlRecordsRaw?.[0])
    },
  )

  it.each([
    [
      'single-project single URL removal',
      async (service: CustomProjectsCommandService) =>
        service.removeUrlFromCustomProject(
          'project',
          'https://selected.example/',
        ),
    ],
    [
      'single-project multi URL removal',
      async (service: CustomProjectsCommandService) =>
        service.removeUrlsFromCustomProject('project', [
          'https://selected.example/',
        ]),
    ],
    [
      'all-project URL ID removal',
      async (service: CustomProjectsCommandService) =>
        service.removeUrlIdsFromAllCustomProjects(['selected-url']),
    ],
  ])(
    '%s removes only selected URLs and preserves unrelated legacy orphans',
    async (_name, removeSelectedUrl) => {
      const state = createState()
      state.collections = [createCustomCollection('project')]
      state.urls = [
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
      ]
      state.memberships = [
        {
          addedAt: 1,
          collectionId: 'project',
          sortOrder: 0,
          updatedAt: 1,
          urlId: 'selected-url',
        },
      ]
      const adapters = createNativeSavedTabsPersistenceAdapters(
        state,
        createExternalDeps(),
      )

      await removeSelectedUrl(adapters.customProjectsCommandService)

      expect(state.urls.map(({ id }) => id)).toStrictEqual(['legacy-orphan'])
      expect(state.memberships).toStrictEqual([])
    },
  )

  it('preserves exact URL markers and materializes missing legacy markers conservatively', async () => {
    const state = createState()
    state.urls = [
      {
        firstSavedAt: 1,
        firstSavedAtProvenance: 'exact',
        id: 'exact',
        lastSavedAt: 2,
        lastSavedAtProvenance: 'exact',
        normalizedUrl: 'https://exact.example/',
        title: 'exact',
        updatedAt: 2,
        url: 'https://exact.example/',
      },
      {
        firstSavedAt: 3,
        id: 'legacy',
        lastSavedAt: 4,
        normalizedUrl: 'https://legacy.example/',
        title: 'legacy',
        updatedAt: 4,
        url: 'https://legacy.example/',
      },
    ]
    const adapters = createNativeSavedTabsPersistenceAdapters(
      state,
      createExternalDeps(),
    )

    await adapters.urlRecordRepository.saveAll(
      await adapters.urlRecordRepository.findAll(),
    )

    expect(state.urls).toEqual([
      expect.objectContaining({
        firstSavedAtProvenance: 'exact',
        id: 'exact',
        lastSavedAtProvenance: 'exact',
      }),
      expect.objectContaining({
        firstSavedAtProvenance: 'legacy-fallback',
        id: 'legacy',
        lastSavedAtProvenance: 'legacy-fallback',
      }),
    ])
  })

  it('marks new and genuinely updated URL timestamps as exact', async () => {
    const state = createState()
    state.urls = [
      {
        firstSavedAt: 1,
        id: 'legacy',
        lastSavedAt: 2,
        normalizedUrl: 'https://legacy.example/',
        title: 'legacy',
        updatedAt: 2,
        url: 'https://legacy.example/',
      },
    ]
    const adapters = createNativeSavedTabsPersistenceAdapters(
      state,
      createExternalDeps(),
    )

    await adapters.urlRecordRepository.saveAll([
      createUrlRecord({
        id: 'legacy',
        savedAt: 5,
        title: 'updated',
        url: 'https://legacy.example/',
      }),
      createUrlRecord({
        id: 'new',
        savedAt: 6,
        title: 'new',
        url: 'https://new.example/',
      }),
    ])

    expect(state.urls).toEqual([
      expect.objectContaining({
        firstSavedAt: 1,
        firstSavedAtProvenance: 'legacy-fallback',
        id: 'legacy',
        lastSavedAt: 5,
        lastSavedAtProvenance: 'exact',
      }),
      expect.objectContaining({
        firstSavedAt: 6,
        firstSavedAtProvenance: 'exact',
        id: 'new',
        lastSavedAt: 6,
        lastSavedAtProvenance: 'exact',
      }),
    ])
  })

  it('marks URLs and memberships created by custom-project commands as exact', async () => {
    const state = createState()
    state.collections = [
      createCustomCollection('source'),
      createCustomCollection('target'),
    ]
    const adapters = createNativeSavedTabsPersistenceAdapters(
      state,
      createExternalDeps(),
    )

    await adapters.customProjectsCommandService.addUrlToCustomProject(
      'source',
      'https://example.com/',
      'example',
    )

    expect(state.urls[0]).toEqual(
      expect.objectContaining({
        firstSavedAtProvenance: 'exact',
        lastSavedAtProvenance: 'exact',
      }),
    )
    expect(state.memberships[0]).toEqual(
      expect.objectContaining({ addedAtProvenance: 'exact' }),
    )

    await adapters.customProjectsCommandService.moveUrlBetweenCustomProjects(
      'source',
      'target',
      'https://example.com/',
    )

    expect(state.memberships).toEqual([
      expect.objectContaining({
        addedAt: 100,
        addedAtProvenance: 'exact',
        collectionId: 'target',
        updatedAt: 100,
      }),
    ])
  })
})

describe('favorite mutation metadata scope', () => {
  it('changes only the target favorite and updatedAt, preserving empty icons and absent provenance', async () => {
    const state = createState()
    state.urls = ['a', 'b'].map((id) => ({
      id,
      url: `https://example.com/${id}`,
      normalizedUrl: `https://example.com/${id}`,
      title: id,
      firstSavedAt: 1,
      lastSavedAt: 2,
      updatedAt: 3,
      favIconUrl: '',
    }))
    const before = structuredClone(state.urls)
    const adapters = createNativeSavedTabsPersistenceAdapters(
      state,
      createExternalDeps(),
    )
    await createSetSavedUrlFavoriteUseCase(adapters)({
      url: 'https://example.com/a',
      isFavorite: true,
    })
    expect(state.urls).toEqual([
      { ...before[0], isFavorite: true, updatedAt: 100 },
      before[1],
    ])
  })
})

describe('aggregate invariants at repository boundaries (#1202)', () => {
  it('urlRecordRepository.saveAll never persists firstSavedAt > lastSavedAt', async () => {
    const state = createState()
    const adapters = createNativeSavedTabsPersistenceAdapters(
      state,
      createExternalDeps(),
    )
    await adapters.urlRecordRepository.saveAll([
      createUrlRecord({
        id: 'a',
        savedAt: 100,
        title: 'title',
        url: 'https://example.com/',
      }),
    ])
    await adapters.urlRecordRepository.saveAll([
      createUrlRecord({
        id: 'a',
        savedAt: 50,
        title: 'title',
        url: 'https://example.com/',
      }),
    ])
    expect(state.urls[0]?.firstSavedAt).toBe(100)
    expect(state.urls[0]?.lastSavedAt).toBe(100)
    // 保存した状態はそのまま復元（restoreAllRaw）の検証を通る。
    const raw = await adapters.urlRecordRepository.findAllRaw?.()
    if (!raw) {
      throw new Error('findAllRaw is required for the round-trip')
    }
    await expect(
      adapters.urlRecordRepository.restoreAllRaw?.(raw),
    ).resolves.not.toThrow()
  })

  it('urlRecordRepository.saveAll rejects duplicate IDs and leaves state unchanged', async () => {
    const state = createState()
    const adapters = createNativeSavedTabsPersistenceAdapters(
      state,
      createExternalDeps(),
    )
    const record = createUrlRecord({
      id: 'dup',
      savedAt: 10,
      title: 'title',
      url: 'https://example.com/',
    })
    await expect(
      adapters.urlRecordRepository.saveAll([record, record]),
    ).rejects.toThrow(SavedTabsDomainError)
    expect(state.urls).toEqual([])
  })

  it('urlRecordRepository.saveAll rejects records that bypassed the factory via a cast', async () => {
    const state = createState()
    const adapters = createNativeSavedTabsPersistenceAdapters(
      state,
      createExternalDeps(),
    )
    const invalid = {
      id: 'bad',
      savedAt: -1,
      title: 'title',
      url: 'https://example.com/',
    } as unknown as UrlRecord
    await expect(
      adapters.urlRecordRepository.saveAll([invalid]),
    ).rejects.toThrow(SavedTabsDomainError)
    expect(state.urls).toEqual([])
  })

  it('urlRecordRepository.restoreAllRaw rejects duplicate IDs, inverted timestamps and invalid provenance', async () => {
    const state = createState()
    const adapters = createNativeSavedTabsPersistenceAdapters(
      state,
      createExternalDeps(),
    )
    const raw = {
      firstSavedAt: 10,
      firstSavedAtProvenance: 'exact' as const,
      id: 'raw-1',
      lastSavedAt: 20,
      lastSavedAtProvenance: 'exact' as const,
      normalizedUrl: 'https://example.com/',
      title: 'title',
      updatedAt: 20,
      url: 'https://example.com/',
    }
    await expect(
      adapters.urlRecordRepository.restoreAllRaw?.([raw, raw]),
    ).rejects.toThrow(SavedTabsDomainError)
    await expect(
      adapters.urlRecordRepository.restoreAllRaw?.([
        { ...raw, firstSavedAt: 21 },
      ]),
    ).rejects.toThrow(SavedTabsDomainError)
    await expect(
      adapters.urlRecordRepository.restoreAllRaw?.([
        { ...raw, lastSavedAtProvenance: 'unknown' as never },
      ]),
    ).rejects.toThrow(SavedTabsDomainError)
    expect(state.urls).toEqual([])
  })

  it('backup round-trip preserves URL provenance and metadata through restore and re-save', async () => {
    const source = createState()
    source.urls = [
      {
        favIconUrl: '',
        firstSavedAt: 10,
        firstSavedAtProvenance: 'legacy-fallback',
        id: 'legacy',
        isFavorite: true,
        lastSavedAt: 20,
        lastSavedAtProvenance: 'legacy-fallback',
        normalizedUrl: 'https://example.com/path',
        title: 'Original',
        updatedAt: 30,
        url: 'https://EXAMPLE.com/path',
      },
    ]
    const sourceAdapters = createNativeSavedTabsPersistenceAdapters(
      source,
      createExternalDeps(),
    )
    const backup = await sourceAdapters.urlRecordRepository.findAllRaw?.()
    if (!backup) {
      throw new Error('findAllRaw is required for the round-trip')
    }

    const restored = createState()
    const restoredAdapters = createNativeSavedTabsPersistenceAdapters(
      restored,
      createExternalDeps(),
    )
    await restoredAdapters.urlRecordRepository.restoreAllRaw?.(backup)
    expect(restored.urls).toEqual(source.urls)
    expect(restored.urls[0]).not.toBe(source.urls[0])

    await restoredAdapters.urlRecordRepository.saveAll(
      await restoredAdapters.urlRecordRepository.findAll(),
    )
    // Re-save goes through the pre-existing saveAll mapping, whose truthy
    // favIconUrl check drops the empty-string icon; timestamps, provenance,
    // identity and favorite survive unchanged.
    expect(restored.urls).toEqual([
      {
        firstSavedAt: 10,
        firstSavedAtProvenance: 'legacy-fallback',
        id: 'legacy',
        isFavorite: true,
        lastSavedAt: 20,
        lastSavedAtProvenance: 'legacy-fallback',
        normalizedUrl: 'https://example.com/path',
        title: 'Original',
        updatedAt: 20,
        url: 'https://EXAMPLE.com/path',
      },
    ])
  })

  it('parentCategoryRepository.saveAll rejects duplicate category IDs and cross-category collection ownership', async () => {
    const state = createState()
    const adapters = createNativeSavedTabsPersistenceAdapters(
      state,
      createExternalDeps(),
    )
    const category = createParentCategory({
      collections: [{ domain: 'example.com', id: 'group-1' }],
      id: 'cat-1',
      name: 'Docs',
    })
    await expect(
      adapters.parentCategoryRepository.saveAll([category, category]),
    ).rejects.toThrow(SavedTabsDomainError)
    const conflicting = createParentCategory({
      collections: [{ domain: 'example.com', id: 'group-1' }],
      id: 'cat-2',
      name: 'Other',
    })
    await expect(
      adapters.parentCategoryRepository.saveAll([category, conflicting]),
    ).rejects.toThrow(SavedTabsDomainError)
    expect(state.groups).toEqual([])
  })

  it('group timestamps keep provenance: createdAt comes from the existing group, updatedAt from save time', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(5_000)
    try {
      const state = createState()
      state.groups = [
        {
          createdAt: 10,
          id: 'cat-existing',
          name: 'Docs',
          sortOrder: 0,
          updatedAt: 20,
        },
      ]
      state.collections = [
        {
          createdAt: 1,
          definition: { domain: 'example.com', type: 'domain' as const },
          groupId: 'cat-existing',
          id: 'group-1',
          name: 'example.com',
          sortOrder: 0,
          updatedAt: 1,
        },
      ]
      const adapters = createNativeSavedTabsPersistenceAdapters(
        state,
        createExternalDeps(),
      )
      await adapters.parentCategoryRepository.saveAll([
        createParentCategory({
          collections: [{ domain: 'example.com', id: 'group-1' }],
          id: 'cat-existing',
          name: 'Docs',
        }),
        createParentCategory({
          collections: [],
          id: 'cat-new',
          name: 'New',
        }),
      ])
      expect(state.groups).toEqual([
        {
          createdAt: 10,
          id: 'cat-existing',
          name: 'Docs',
          sortOrder: 0,
          updatedAt: 5_000,
        },
        {
          createdAt: 5_000,
          id: 'cat-new',
          name: 'New',
          sortOrder: 1,
          updatedAt: 5_000,
        },
      ])
    } finally {
      nowSpy.mockRestore()
    }
  })

  it('parent category backup round-trip preserves identity, name and collections', async () => {
    const state = createState()
    state.groups = [
      { createdAt: 10, id: 'cat-1', name: 'Docs', sortOrder: 0, updatedAt: 20 },
    ]
    state.collections = [
      {
        createdAt: 1,
        definition: { domain: 'example.com', type: 'domain' as const },
        groupId: 'cat-1',
        id: 'group-1',
        name: 'example.com',
        sortOrder: 0,
        updatedAt: 1,
      },
    ]
    const adapters = createNativeSavedTabsPersistenceAdapters(
      state,
      createExternalDeps(),
    )
    const before = await adapters.parentCategoryRepository.findAll()
    await adapters.parentCategoryRepository.saveAll(before)
    const after = await adapters.parentCategoryRepository.findAll()
    expect(after).toStrictEqual(before)
  })
})

describe('createNativeSavedTabsPersistenceAdapters custom order (#1316)', () => {
  const collection = (id: string, sortOrder: number) => ({
    ...createCustomCollection(id),
    sortOrder,
  })
  const membership = (
    collectionId: string,
    urlId: string,
    sortOrder: number,
  ) => ({ addedAt: 1, collectionId, sortOrder, updatedAt: 1, urlId })

  it.each([
    {
      expected: { a: 3, b: 1, c: 2, d: 0 },
      name: '渡されなかったプロジェクトは元の位置に残る',
      order: ['d', 'a'],
      sortOrders: [0, 1, 2, 3],
    },
    {
      expected: { a: 1, b: 0, c: 2, d: 3 },
      name: '存在しない ID は無視する',
      order: ['b', 'deleted', 'a'],
      sortOrders: [0, 1, 2, 3],
    },
    {
      expected: { a: 0, b: 3, c: 2, d: 1 },
      name: '重複した番号が残っていても、全件の番号を重ならないように振り直す',
      order: ['d', 'b'],
      sortOrders: [0, 0, 1, 1],
    },
  ])('saveOrder: $name', async ({ expected, order, sortOrders }) => {
    const state = createState()
    const domain = {
      ...collection('domain', 7),
      definition: { domain: 'example.com', type: 'domain' as const },
    }
    state.collections = [
      domain,
      ...['a', 'b', 'c', 'd'].map((id, index) =>
        collection(id, sortOrders[index] ?? 0),
      ),
    ]
    const { customProjectRepository } =
      createNativeSavedTabsPersistenceAdapters(state, createExternalDeps())

    await customProjectRepository.saveOrder(order.map(createCustomProjectId))

    expect(
      Object.fromEntries(
        state.collections.map(({ id, sortOrder }) => [id, sortOrder]),
      ),
    ).toEqual({ ...expected, domain: 7 })
  })

  it('reorderProjectUrls: 渡されなかった URL は内容も位置も残り、他のプロジェクトは変わらない', async () => {
    const state = createState()
    state.collections = [collection('project', 0), collection('other', 1)]
    const hidden = [
      membership('project', 'b', 1),
      membership('project', 'd', 3),
    ]
    const others = [membership('other', 'c', 0), membership('other', 'a', 1)]
    state.memberships = [
      membership('project', 'a', 0),
      ...hidden,
      membership('project', 'c', 2),
      ...others,
    ]
    const { customProjectsCommandService } =
      createNativeSavedTabsPersistenceAdapters(state, createExternalDeps())

    await customProjectsCommandService.reorderProjectUrls(
      'project',
      ['c', 'deleted', 'a'].map((id) => ({
        id,
        savedAt: 1,
        title: id,
        url: `https://${id}.example/`,
      })),
    )

    expect(state.memberships).toEqual([
      { ...membership('project', 'a', 2), updatedAt: 100 },
      ...hidden,
      { ...membership('project', 'c', 0), updatedAt: 100 },
      ...others,
    ])
  })
})
