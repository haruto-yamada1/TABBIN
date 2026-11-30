import type {
  SemanticSearchScopeDto,
  SemanticSearchScopeOptionDto,
} from '@/contexts/saved-tabs/application/dto/SemanticSearchDto'
import type {
  EmbeddingProvider,
  SemanticEmbeddingDocument,
} from '@/contexts/saved-tabs/application/ports/EmbeddingProviderPort'
import type { PersistenceV2InitialProjection } from '@/contexts/saved-tabs/application/ports/PersistenceV2QueryPort'
import type {
  SemanticIndexRepository,
  SemanticIndexSettings,
  SemanticIndexState,
} from '@/contexts/saved-tabs/application/ports/SemanticIndexRepositoryPort'
import type { SemanticSearchSourcePort } from '@/contexts/saved-tabs/application/ports/SemanticSearchSourcePort'
import {
  normalizeEmbedding,
  rankExactFirst,
  rankLexicalCandidates,
  rankSemanticCandidates,
} from '@/contexts/saved-tabs/domain/services/SavedTabsSemanticRanking'

const inputSchemaVersion = 1
const maxRecords = 10_000
const batchSize = 64
const maxTitleLength = 400
const maxTextLength = 512
const hexadecimalRadix = 16
const encoder = new TextEncoder()

export class SemanticSearchError extends Error {
  readonly reason: 'unavailable' | 'changed'

  constructor(reason: SemanticSearchError['reason']) {
    super('Semantic search could not complete')
    this.name = 'SemanticSearchError'
    this.reason = reason
  }
}

// The URL parser strips ASCII tabs and line breaks from a URL token.
const redactUrls = (input: string) =>
  input.replaceAll(
    /https?:[\t\n\r]*\S+(?:[\t\n\r]+(?!https?:)\S+)*/gi,
    (value) => {
      if (!URL.canParse(value)) {
        return '[URL]'
      }
      const { origin, pathname } = new URL(value)
      return `${origin}${pathname}`
    },
  )

const documentInput = (
  title: string,
  url: string,
): SemanticEmbeddingDocument | undefined => {
  if (!URL.canParse(url)) {
    return undefined
  }
  const { origin, pathname, hostname, protocol } = new URL(url)
  if (protocol !== 'https:' && protocol !== 'http:') {
    return undefined
  }
  return {
    title: redactUrls(title).slice(0, maxTitleLength),
    url: `${origin}${pathname}`.slice(0, maxTextLength),
    domain: hostname,
  }
}

const extractIndexDocuments = async (
  projection: PersistenceV2InitialProjection,
) => {
  const documents = new Map<string, SemanticEmbeddingDocument>()
  for (const { url } of projection.collections.flatMap(({ items }) => items)) {
    if (documents.has(url.id)) {
      continue
    }
    const document = documentInput(url.title, url.url)
    if (!document) {
      continue
    }
    documents.set(url.id, document)
    if (documents.size >= maxRecords) {
      break
    }
  }
  return prepareDocuments(documents)
}

const processBatches = async <Item>(
  items: readonly Item[],
  run: (batch: readonly Item[]) => Promise<void>,
) => {
  const offsets = Array.from(
    { length: Math.ceil(items.length / batchSize) },
    (_, index) => index * batchSize,
  )
  await offsets.reduce(
    async (previous, offset) =>
      previous.then(async () => run(items.slice(offset, offset + batchSize))),
    Promise.resolve(),
  )
}

const prepareDocuments = async (
  documents: Map<string, SemanticEmbeddingDocument>,
) => {
  const hashes = new Map<string, string>()
  await processBatches([...documents], async (batch) => {
    const pairs = await Promise.all(
      batch.map(async ([id, doc]) => {
        const digest = await crypto.subtle.digest(
          'SHA-256',
          encoder.encode(JSON.stringify([inputSchemaVersion, doc])),
        )
        return [
          id,
          Array.from(new Uint8Array(digest), (byte) =>
            byte.toString(hexadecimalRadix).padStart(2, '0'),
          ).join(''),
        ] as const
      }),
    )
    for (const [id, hash] of pairs) {
      hashes.set(id, hash)
    }
  })
  return { documents, hashes }
}

const listScopes = (
  projection: PersistenceV2InitialProjection,
  mode: SemanticSearchScopeDto['mode'],
  includeParents: boolean,
): SemanticSearchScopeOptionDto[] => {
  const options = new Map<string, string>()
  const groups = new Map(projection.groups.map(({ id, name }) => [id, name]))
  for (const { collection, items } of projection.collections) {
    if (collection.definition.type !== mode) {
      continue
    }
    if (includeParents && collection.groupId !== undefined) {
      const name = groups.get(collection.groupId)
      if (name !== undefined) {
        options.set(`group:${collection.groupId}`, name)
      }
    }
    for (const { category } of items) {
      if (category) {
        options.set(
          `category:${category.id}`,
          `${collection.name} / ${category.name}`,
        )
      }
    }
  }
  return [...options].map(([id, label]) => ({ id, label }))
}

const findInScope = (
  projection: PersistenceV2InitialProjection,
  scope: SemanticSearchScopeDto,
) => {
  const groups = new Map(projection.groups.map(({ id, name }) => [id, name]))
  return projection.collections.flatMap(({ collection, items }) => {
    if (collection.definition.type !== scope.mode) {
      return []
    }
    const groupLabel =
      scope.includeParentCategories && collection.groupId !== undefined
        ? groups.get(collection.groupId)
        : undefined
    return items.flatMap(({ url, category }) => {
      const inCategory =
        !scope.scopeId ||
        (category !== undefined &&
          scope.scopeId === `category:${category.id}`) ||
        (groupLabel !== undefined &&
          scope.scopeId === `group:${collection.groupId ?? ''}`)
      if (!inCategory || (scope.favoritesOnly && url.isFavorite !== true)) {
        return []
      }
      return [
        {
          id: url.id,
          title: url.title,
          url: url.url,
          domain: URL.canParse(url.url) ? new URL(url.url).hostname : '',
          memberships: [
            collection.name,
            ...(groupLabel !== undefined ? [groupLabel] : []),
            ...(category ? [category.name] : []),
          ],
        },
      ]
    })
  })
}

export const createSemanticSearchService = (
  source: SemanticSearchSourcePort,
  repository: SemanticIndexRepository,
  provider: EmbeddingProvider,
) => {
  let prepared:
    | { revision: number; data: ReturnType<typeof extractIndexDocuments> }
    | undefined
  const prepareIndex = async (projection: PersistenceV2InitialProjection) => {
    if (prepared?.revision !== projection.revision) {
      prepared = {
        revision: projection.revision,
        data: extractIndexDocuments(projection),
      }
    }
    return prepared.data
  }

  const withCurrentSource = async <Value>(
    revision: number,
    action: () => Promise<Value>,
  ) => {
    const result = await source.commitIfCurrent(revision, action)
    if (result === undefined) {
      throw new SemanticSearchError('changed')
    }
    return result
  }

  const connect = async (
    model: SemanticIndexSettings['model'],
    signal: AbortSignal,
  ) => {
    try {
      return await provider.connect(model, signal)
    } catch {
      signal.throwIfAborted()
      throw new SemanticSearchError('unavailable')
    }
  }

  let reconciled: { revision: number; generation: string } | undefined
  const reconcile = async (
    projection: PersistenceV2InitialProjection,
    state: SemanticIndexState,
  ) => {
    if (
      reconciled?.revision === projection.revision &&
      reconciled.generation === state.generation
    ) {
      return state
    }
    const { hashes } = await prepareIndex(projection)
    const refreshed = await withCurrentSource(projection.revision, async () =>
      repository.reconcile(hashes),
    )
    reconciled = {
      revision: projection.revision,
      generation: refreshed.generation,
    }
    return refreshed
  }

  const load = async (
    mode: SemanticSearchScopeDto['mode'],
    includeParents: boolean,
  ) => {
    const state = await repository.readState()
    if (!state.settings.enabled) {
      return { state, options: [] }
    }
    const projection = await source.read()
    const options = listScopes(projection, mode, includeParents)
    if (state.identity === null) {
      return { state, options }
    }
    return { state: await reconcile(projection, state), options }
  }

  const build = async (
    signal: AbortSignal,
    onProgress: (state: SemanticIndexState) => void,
  ) => {
    const initial = await repository.readState()
    if (!initial.settings.enabled) {
      return initial
    }
    const projection = await source.read()
    const { hashes, documents } = await prepareIndex(projection)
    signal.throwIfAborted()
    const session = await connect(initial.settings.model, signal)
    signal.throwIfAborted()
    const withActiveSource = async <Value>(action: () => Promise<Value>) =>
      withCurrentSource(projection.revision, async () => {
        signal.throwIfAborted()
        return action()
      })
    const buildInfo = await withActiveSource(async () =>
      repository.begin(
        initial.generation,
        {
          model: initial.settings.model,
          identity: session.identity,
          dimensions: session.dimensions,
        },
        hashes,
      ),
    )
    if (!buildInfo) {
      throw new SemanticSearchError('changed')
    }
    const { state, existingIds } = buildInfo
    const { generation } = state
    onProgress(state)
    const remaining = [...documents].filter(([id]) => !existingIds.has(id))
    try {
      await processBatches(remaining, async (batch) => {
        signal.throwIfAborted()
        const active = await withActiveSource(async () =>
          repository.readState(),
        )
        if (active.generation !== generation) {
          throw new SemanticSearchError('changed')
        }
        let vectors: Float32Array[]
        try {
          vectors = await session.embedDocuments(
            batch.map(([, doc]) => doc),
            signal,
          )
        } catch {
          signal.throwIfAborted()
          throw new SemanticSearchError('unavailable')
        }
        signal.throwIfAborted()
        const next = batch.map(([id], index) => {
          const hash = hashes.get(id)
          const vector = vectors[index]
          if (hash === undefined || vector?.length !== session.dimensions) {
            throw new SemanticSearchError('unavailable')
          }
          return { id, hash, vector }
        })
        const updated = await withActiveSource(async () =>
          repository.write(generation, next),
        )
        if (!updated) {
          throw new SemanticSearchError('changed')
        }
        onProgress(updated)
      })
      signal.throwIfAborted()
      const finished = await withActiveSource(async () =>
        repository.finish(generation),
      )
      if (!finished) {
        throw new SemanticSearchError('changed')
      }
      reconciled = { revision: projection.revision, generation }
      return finished
    } catch (error) {
      await repository.stop(generation)
      throw error
    }
  }

  const search = async (
    query: string,
    scope: SemanticSearchScopeDto,
    signal: AbortSignal,
  ) => {
    const state = await repository.readState()
    const queryText = query.trim()
    if (!queryText || !state.settings.enabled || state.phase !== 'ready') {
      return null
    }
    const projection = await source.read()
    const scoped = findInScope(projection, scope)
    const [{ hashes }, current] = await Promise.all([
      prepareIndex(projection),
      reconcile(projection, state),
    ])
    if (current.phase !== 'ready' || current.generation !== state.generation) {
      throw new SemanticSearchError('changed')
    }
    if (scoped.length === 0) {
      return []
    }
    const session = await connect(state.settings.model, signal)
    if (
      session.identity !== state.identity ||
      session.dimensions !== state.dimensions
    ) {
      throw new SemanticSearchError('changed')
    }
    await withCurrentSource(projection.revision, async () => {
      const latest = await repository.readState()
      if (
        !latest.settings.enabled ||
        latest.phase !== 'ready' ||
        latest.generation !== state.generation
      ) {
        throw new SemanticSearchError('changed')
      }
      return latest
    })
    signal.throwIfAborted()
    let queryVector: Float32Array | null
    try {
      queryVector = normalizeEmbedding(
        await session.embedQuery(
          redactUrls(queryText).slice(0, maxTextLength),
          signal,
        ),
      )
    } catch {
      signal.throwIfAborted()
      throw new SemanticSearchError('unavailable')
    }
    signal.throwIfAborted()
    if (queryVector?.length !== session.dimensions) {
      throw new SemanticSearchError('unavailable')
    }

    const indexed = await repository.readEntries(state.generation)
    if (!indexed) {
      throw new SemanticSearchError('changed')
    }
    const urls = new Map(
      scoped.map(({ id, title, url }) => [id, { id, title, url }]),
    )
    const valid = indexed.filter(
      ({ id, hash }) => urls.has(id) && hashes.get(id) === hash,
    )
    const { exact } = rankLexicalCandidates(queryText, scoped, scope.mode)
    const ranked = rankExactFirst(
      exact,
      rankSemanticCandidates(queryVector, valid),
    )

    const latest = await withCurrentSource(projection.revision, async () =>
      repository.readState(),
    )
    if (latest.generation !== state.generation || !latest.settings.enabled) {
      throw new SemanticSearchError('changed')
    }

    return ranked.flatMap((id) => {
      const item = urls.get(id)
      return item ? [item] : []
    })
  }

  return {
    subscribe: repository.subscribe.bind(repository),
    readState: repository.readState.bind(repository),
    configure: repository.configure.bind(repository),
    stop: async () => repository.stop(),
    clear: repository.clear.bind(repository),
    load,
    build,
    search,
  }
}

export type SemanticSearchService = ReturnType<
  typeof createSemanticSearchService
>
