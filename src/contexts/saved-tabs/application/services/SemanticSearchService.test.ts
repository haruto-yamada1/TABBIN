import { describe, expect, it, vi } from 'vitest'

import type { EmbeddingProvider } from '@/contexts/saved-tabs/application/ports/EmbeddingProviderPort'
import type { PersistenceV2InitialProjection } from '@/contexts/saved-tabs/application/ports/PersistenceV2QueryPort'
import type {
  SemanticIndexEntry,
  SemanticIndexRepository,
  SemanticIndexState,
} from '@/contexts/saved-tabs/application/ports/SemanticIndexRepositoryPort'
import type { SemanticSearchSourcePort } from '@/contexts/saved-tabs/application/ports/SemanticSearchSourcePort'

import { createSemanticSearchService } from './SemanticSearchService'

const vector = Float32Array.of(1, 0)
const revision = 3
const scope = {
  mode: 'domain',
  scopeId: '',
  favoritesOnly: true,
  includeParentCategories: true,
} as const
const state: SemanticIndexState = {
  phase: 'ready',
  generation: 'active',
  settings: { enabled: true, model: 'embeddinggemma:300m' },
  total: 0,
  indexed: 0,
  bytes: 0,
  identity: 'model-digest',
  dimensions: 2,
}

const uuid = 'saved-id'
const savedUrl = 'https://example.com/guide?token=private#anchor'
const projection: PersistenceV2InitialProjection = {
  revision,
  groups: [],
  categories: [],
  collections: [
    {
      collection: {
        id: 'domain',
        name: 'example.com',
        createdAt: 0,
        updatedAt: 0,
        sortOrder: 0,
        definition: { type: 'domain', domain: 'example.com' },
      },
      items: [
        {
          category: undefined,
          url: {
            id: uuid,
            normalizedUrl: savedUrl,
            title: 'Saved guide',
            url: savedUrl,
            isFavorite: true,
            firstSavedAt: 0,
            lastSavedAt: 0,
            updatedAt: 0,
          },
          membership: {
            collectionId: 'domain',
            urlId: uuid,
            addedAt: 0,
            updatedAt: 0,
            sortOrder: 0,
            notes: 'private membership note',
          },
        },
      ],
    },
  ],
}

function setup(initialState = state) {
  const source: SemanticSearchSourcePort = {
    read: vi.fn(async () => projection),
    commitIfCurrent: async (expected, action) =>
      expected === revision ? action() : undefined,
  }
  const repository = {
    subscribe: vi.fn<SemanticIndexRepository['subscribe']>(() => () => {}),
    readState: vi.fn(async () => initialState),
    configure: vi.fn<SemanticIndexRepository['configure']>(),
    begin: vi.fn<SemanticIndexRepository['begin']>(),
    write: vi.fn<SemanticIndexRepository['write']>(),
    finish: vi.fn<SemanticIndexRepository['finish']>(),
    stop: vi.fn<SemanticIndexRepository['stop']>(),
    clear: vi.fn<SemanticIndexRepository['clear']>(),
    reconcile: vi.fn<SemanticIndexRepository['reconcile']>(
      async () => initialState,
    ),
    readEntries: vi.fn<SemanticIndexRepository['readEntries']>(async () => []),
  } satisfies SemanticIndexRepository
  const embedQuery = vi.fn(async () => vector)
  const embedDocuments = vi.fn(async () => [vector])
  const connect = vi.fn<EmbeddingProvider['connect']>(async () => ({
    identity: 'model-digest',
    dimensions: 2,
    embedQuery,
    embedDocuments,
  }))
  return {
    service: createSemanticSearchService(source, repository, { connect }),
    source,
    repository,
    connect,
    embedQuery,
    embedDocuments,
  }
}

const categorizedProjection = () => {
  const [original] = projection.collections
  const [item] = original?.items ?? []
  if (!original || !item) {
    throw new Error('Expected the base URL fixture')
  }
  const group = {
    createdAt: 0,
    updatedAt: 0,
    id: 'parent',
    name: 'Research',
    sortOrder: 0,
  }
  const category = {
    createdAt: 0,
    updatedAt: 0,
    collectionId: original.collection.id,
    id: 'reading',
    name: 'Reading',
    keywords: [],
    sortOrder: 0,
  }
  const main = {
    collection: { ...original.collection, groupId: group.id },
    items: [
      { ...item, category },
      { ...item, url: { ...item.url, id: 'plain', isFavorite: false } },
      {
        ...item,
        url: { ...item.url, id: 'local-file', url: 'file:///private/example' },
      },
    ],
  }
  const custom = {
    collection: {
      ...original.collection,
      id: 'custom',
      name: 'Work',
      definition: {
        type: 'custom' as const,
        projectKeywords: {
          domainKeywords: [],
          titleKeywords: [],
          urlKeywords: [],
        },
      },
    },
    items: [item],
  }
  return {
    ...projection,
    groups: [group],
    categories: [category],
    collections: [main, custom],
  }
}

describe('saved tabs semantic search', () => {
  it('keeps full URL matching local and sends only a redacted explicit query', async () => {
    const { service, embedQuery } = setup()
    const { signal } = new AbortController()
    await expect(service.search(savedUrl, scope, signal)).resolves.toEqual([
      { id: uuid, title: 'Saved guide', url: savedUrl },
    ])
    expect(embedQuery).toHaveBeenCalledExactlyOnceWith(
      'https://example.com/guide',
      signal,
    )
  })

  it('removes credentials, query, and fragment from noncanonical HTTP(S) URLs in an explicit query', async () => {
    const { service, embedQuery } = setup()
    const { signal } = new AbortController()

    await service.search(
      'Find HTTP:/reader:secret@example.com/guide?token=private#section and https:example.org/read?key=hidden#anchor',
      scope,
      signal,
    )

    expect(embedQuery).toHaveBeenCalledExactlyOnceWith(
      'Find http://example.com/guide and https://example.org/read',
      signal,
    )
  })

  it('uses the ordinary search fallback when consent is off without contacting Ollama', async () => {
    const { service, connect } = setup({
      ...state,
      settings: { ...state.settings, enabled: false },
    })
    await expect(
      service.search('guide', scope, new AbortController().signal),
    ).resolves.toBeNull()
    expect(connect).not.toHaveBeenCalled()
  })

  it('loads only the current mode’s scope options and ranks fresh favorites once', async () => {
    const { service, source, repository } = setup()
    vi.spyOn(source, 'read').mockResolvedValue(categorizedProjection())
    const entries: SemanticIndexEntry[] = []
    repository.reconcile.mockImplementation(async (hashes) => {
      for (const [id, hash] of hashes) {
        entries.push({ id, hash, vector })
      }
      return state
    })
    repository.readEntries.mockResolvedValue(entries)

    await expect(service.load('domain', true)).resolves.toMatchObject({
      options: [
        { id: 'group:parent', label: 'Research' },
        { id: 'category:reading', label: 'example.com / Reading' },
      ],
    })
    expect(entries.map(({ id }) => id)).toEqual([uuid, 'plain'])
    await expect(service.load('custom', false)).resolves.toMatchObject({
      options: [],
    })
    await expect(
      service.search(
        'How do I get started?',
        {
          ...scope,
          scopeId: 'group:parent',
        },
        new AbortController().signal,
      ),
    ).resolves.toEqual([{ id: uuid, title: 'Saved guide', url: savedUrl }])
    await expect(
      service.search(
        'How do I get started?',
        {
          ...scope,
          mode: 'custom',
          scopeId: 'category:reading',
        },
        new AbortController().signal,
      ),
    ).resolves.toEqual([])
    expect(repository.reconcile).toHaveBeenCalledTimes(1)
  })

  it('reuses existing vectors on restart and reports an unavailable model on connection failure', async () => {
    const { service, repository, embedDocuments, connect } = setup()
    repository.begin.mockResolvedValue({
      state: { ...state, phase: 'building' },
      existingIds: new Set([uuid]),
    })
    repository.finish.mockResolvedValue(state)
    const { signal } = new AbortController()

    await expect(service.build(signal, vi.fn())).resolves.toEqual(state)
    expect(embedDocuments).not.toHaveBeenCalled()
    expect(repository.write).not.toHaveBeenCalled()

    connect.mockRejectedValueOnce(new Error('Server stopped'))
    await expect(
      service.search('writing guide', scope, signal),
    ).rejects.toMatchObject({ reason: 'unavailable' })
  })

  it('leaves the current index untouched when a queued build is cancelled before acquiring the source lock', async () => {
    const { service, source, repository } = setup()
    const queued = Promise.withResolvers<undefined>()
    const acquireLock = Promise.withResolvers<undefined>()
    vi.spyOn(source, 'commitIfCurrent').mockImplementationOnce(
      async (_revision, action) => {
        queued.resolve(undefined)
        await acquireLock.promise
        return action()
      },
    )
    repository.begin.mockResolvedValue({
      state: { ...state, phase: 'building' },
      existingIds: new Set([uuid]),
    })
    const controller = new AbortController()
    const build = service.build(controller.signal, vi.fn())

    await queued.promise
    controller.abort()
    acquireLock.resolve(undefined)

    await expect(build).rejects.toMatchObject({ name: 'AbortError' })
    expect(repository.begin).not.toHaveBeenCalled()
    expect(repository.stop).not.toHaveBeenCalled()
  })

  it('rejects a cancelled in-flight build before saving the returned vector', async () => {
    const { service, repository, embedDocuments } = setup()
    const building: SemanticIndexState = { ...state, phase: 'building' }
    repository.begin.mockResolvedValue({
      state: building,
      existingIds: new Set(),
    })
    repository.stop.mockResolvedValue({ ...building, phase: 'stopped' })
    const controller = new AbortController()
    embedDocuments.mockImplementationOnce(async () => {
      controller.abort()
      return [vector]
    })

    await expect(
      service.build(controller.signal, vi.fn()),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(repository.write).not.toHaveBeenCalled()
    expect(repository.stop).toHaveBeenCalledExactlyOnceWith(state.generation)
  })

  it.each([
    ['Saved guide', 'Saved guide'],
    [
      'Open https://example.com/guide?token=private#section',
      'Open https://example.com/guide',
    ],
    [
      'Open https:example.com/guide?token=private#section',
      'Open https://example.com/guide',
    ],
    [
      'Open https:\t//exa\tmple.com/guide?token=private#section',
      'Open https://example.com/guide',
    ],
  ])(
    'indexes sanitized metadata once and reports the committed bytes for %s',
    async (title, embeddingTitle) => {
      const { service, source, repository, embedDocuments } = setup()
      vi.spyOn(source, 'read').mockResolvedValue({
        ...projection,
        collections: projection.collections.map(({ items, ...group }) => ({
          ...group,
          items: items.map(({ url, ...item }) => ({
            ...item,
            url: { ...url, title },
          })),
        })),
      })
      const building: SemanticIndexState = {
        ...state,
        phase: 'building',
        total: 1,
      }
      const updated = { ...building, indexed: 1, bytes: 80 }
      const ready = { ...updated, phase: 'ready' as const }
      repository.begin.mockResolvedValue({
        state: building,
        existingIds: new Set(),
      })
      repository.write.mockResolvedValue(updated)
      repository.finish.mockResolvedValue(ready)
      const progress = vi.fn()
      const { signal } = new AbortController()

      await expect(service.build(signal, progress)).resolves.toEqual(ready)
      expect(embedDocuments).toHaveBeenCalledExactlyOnceWith(
        [
          {
            title: embeddingTitle,
            url: 'https://example.com/guide',
            domain: 'example.com',
          },
        ],
        signal,
      )
      expect(repository.write).toHaveBeenCalledExactlyOnceWith(
        state.generation,
        [{ id: uuid, hash: expect.stringMatching(/^[0-9a-f]{64}$/), vector }],
      )
      expect(progress.mock.calls).toEqual([[building], [updated]])
    },
  )

  it('fences a batch when saved data changes while Ollama is processing', async () => {
    const { service, repository, source, embedDocuments } = setup()
    const building: SemanticIndexState = {
      ...state,
      phase: 'building',
      total: 1,
    }
    repository.begin.mockResolvedValue({
      state: building,
      existingIds: new Set(),
    })
    repository.stop.mockResolvedValue({ ...building, phase: 'stopped' })
    embedDocuments.mockImplementationOnce(async () => {
      vi.spyOn(source, 'commitIfCurrent').mockResolvedValueOnce(undefined)
      return [vector]
    })

    await expect(
      service.build(new AbortController().signal, vi.fn()),
    ).rejects.toMatchObject({ reason: 'changed' })
    expect(repository.write).not.toHaveBeenCalled()
    expect(repository.finish).not.toHaveBeenCalled()
    expect(repository.stop).toHaveBeenCalledExactlyOnceWith(state.generation)
  })

  it('never sends a search query if another window opts out during model verification', async () => {
    const { service, repository, connect, embedQuery } = setup()
    const readySession = await connect(
      state.settings.model,
      new AbortController().signal,
    )
    connect.mockImplementationOnce(async () => {
      repository.readState.mockResolvedValue({
        ...state,
        generation: 'opted-out',
        settings: { ...state.settings, enabled: false },
      })
      return readySession
    })

    await expect(
      service.search(savedUrl, scope, new AbortController().signal),
    ).rejects.toMatchObject({ reason: 'changed' })
    expect(embedQuery).not.toHaveBeenCalled()
  })

  it('rejects results when source changes while query embedding is pending', async () => {
    const { service, source, embedQuery } = setup()
    embedQuery.mockImplementationOnce(async () => {
      vi.spyOn(source, 'commitIfCurrent').mockResolvedValueOnce(undefined)
      return vector
    })
    await expect(
      service.search(savedUrl, scope, new AbortController().signal),
    ).rejects.toMatchObject({ reason: 'changed' })
  })
})
