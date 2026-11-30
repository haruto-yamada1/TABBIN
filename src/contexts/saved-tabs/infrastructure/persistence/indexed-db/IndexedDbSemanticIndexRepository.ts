import { z } from 'zod'

import { semanticEmbeddingModels } from '@/contexts/saved-tabs/application/ports/EmbeddingProviderPort'
import type {
  SemanticIndexBuild,
  SemanticIndexEntry,
  SemanticIndexRepository,
  SemanticIndexSettings,
  SemanticIndexState,
} from '@/contexts/saved-tabs/application/ports/SemanticIndexRepositoryPort'
import { measureSerializedBytes } from '@/lib/persistence/capacity'

import { IndexedDbConnectionManager } from './IndexedDbConnectionManager'
import { waitForIndexedDbTransaction } from './IndexedDbTransaction'
import { readIndexedDbRequestResult } from './PersistenceRecordDecoders'

const DATABASE_NAME = 'tabbin-semantic-search'
const SCHEMA_VERSION = 1
const ENTRY_STORE = 'entries'
const STATE_STORE = 'state'
const STATE_KEY = 'index'
const SOURCE_INDEX = 'source'
const CHANGE_CHANNEL = 'tabbin:semantic-index-change:v1'
const MAX_ENTRIES = 10_000
const MEBIBYTE = 1_048_576
const MAX_MEBIBYTES = 48
const MAX_BYTES = MAX_MEBIBYTES * MEBIBYTE
const MAX_IDENTITY_LENGTH = 512

const identitySchema = z.string().min(1).max(MAX_IDENTITY_LENGTH)
const dimensionsSchema = z.int().positive()
const settingsSchema = z.object({
  enabled: z.boolean(),
  model: z.enum(semanticEmbeddingModels),
})
const stateSchema = z.object({
  settings: settingsSchema,
  generation: z.string().min(1),
  identity: identitySchema.nullable(),
  dimensions: dimensionsSchema.nullable(),
  phase: z.enum(['idle', 'building', 'stopped', 'ready']),
  indexed: z.int().nonnegative().max(MAX_ENTRIES),
  total: z.int().nonnegative().max(MAX_ENTRIES),
  bytes: z.int().nonnegative().max(MAX_BYTES),
})
const storedEntrySchema = z.object({
  id: z.string().min(1),
  hash: z.string().min(1),
  vector: z.instanceof(Float32Array),
  updatedAt: z.int().nonnegative(),
  bytes: z.int().positive().max(MAX_BYTES),
})
const sourceIndexSchema = z.tuple([
  z.string().min(1),
  z.int().positive().max(MAX_BYTES),
])

type StoredEntry = z.infer<typeof storedEntrySchema>
type IndexScope = {
  state: SemanticIndexState
  entries: IDBObjectStore
  storeState: (state: SemanticIndexState) => SemanticIndexState
  observe: <Result>(
    request: IDBRequest<Result>,
    onSuccess: (value: Result) => void,
  ) => void
}
type RetainedEntries = {
  existingIds: ReadonlySet<string>
  bytes: number
}

const initialState: SemanticIndexState = {
  settings: { enabled: false, model: semanticEmbeddingModels[0] },
  generation: 'initial',
  identity: null,
  dimensions: null,
  phase: 'idle',
  indexed: 0,
  total: 0,
  bytes: 0,
}

const newGeneration = (): string => crypto.randomUUID()

function closeChangeChannel(channel: BroadcastChannel | undefined): void {
  try {
    channel?.close()
  } catch {
    // An unavailable transport cannot change the committed index state.
  }
}

function publishIndexChange(): void {
  let channel: BroadcastChannel | undefined
  try {
    channel = new BroadcastChannel(CHANGE_CHANNEL)
    const postMessage = channel.postMessage.bind(channel)
    postMessage(null)
  } catch {
    // A missed notification is recovered by reading the index state.
  } finally {
    closeChangeChannel(channel)
  }
}

function checkCapacity(total: number, bytes: number): void {
  if (total > MAX_ENTRIES || bytes > MAX_BYTES) {
    throw new DOMException(
      'Semantic index capacity exceeded.',
      'QuotaExceededError',
    )
  }
}

function resetIndex(
  scope: IndexScope,
  settings: SemanticIndexSettings,
): SemanticIndexState {
  const { entries } = scope
  entries.clear()
  return scope.storeState({
    ...initialState,
    settings,
    generation: newGeneration(),
  })
}

function isCurrentBuild(
  state: SemanticIndexState,
  generation: string,
): boolean {
  return state.phase === 'building' && state.generation === generation
}

function pruneEntries(
  scope: IndexScope,
  hashes: ReadonlyMap<string, string>,
  complete: (found: RetainedEntries) => void,
): void {
  if (scope.state.identity === null) {
    complete({ existingIds: new Set(), bytes: 0 })
    return
  }

  const { entries, observe } = scope
  const existingIds = new Set<string>()
  let bytes = 0
  // Key-only cursors let resume and invalidation verify hashes without
  // loading the Float32Array payloads.
  observe(entries.index(SOURCE_INDEX).openKeyCursor(), (cursor) => {
    if (!cursor) {
      complete({ existingIds, bytes })
      return
    }
    const id = cursor.primaryKey
    const [storedHash, storedBytes] = sourceIndexSchema.parse(cursor.key)
    if (typeof id === 'string' && hashes.get(id) === storedHash) {
      existingIds.add(id)
      bytes += storedBytes
    } else {
      entries.delete(id)
    }
    cursor.continue()
  })
}

function validVector(vector: Float32Array, dimensions: number | null): boolean {
  return (
    vector.length === dimensions &&
    vector.every(Number.isFinite) &&
    vector.some((value) => value !== 0)
  )
}

function prepareBatch(
  entries: readonly SemanticIndexEntry[],
  dimensions: number | null,
): StoredEntry[] {
  checkCapacity(entries.length, 0)
  const rows = new Map<string, StoredEntry>()
  const updatedAt = Date.now()
  let bytes = 0
  for (const { id, hash, vector } of entries) {
    if (!id || !hash || !validVector(vector, dimensions)) {
      throw new TypeError('Invalid semantic index entry.')
    }
    const metadata = { id, hash, updatedAt }
    const size = vector.byteLength + measureSerializedBytes(metadata)
    bytes += size - (rows.get(id)?.bytes ?? 0)
    checkCapacity(rows.size, bytes)
    // Structured clone includes the whole typed array buffer, so copy the
    // view to avoid keeping unrelated bytes from a shared backing buffer.
    rows.set(id, { ...metadata, vector: new Float32Array(vector), bytes: size })
  }
  return [...rows.values()]
}

function writeBatch(
  scope: IndexScope,
  batch: readonly StoredEntry[],
  complete: (result: SemanticIndexState) => void,
): void {
  const { entries, observe, state } = scope
  if (batch.length === 0) {
    complete(state)
    return
  }
  let pending = batch.length
  let { bytes, indexed } = state
  const onPrevious = (row: StoredEntry) => (stored: unknown) => {
    if (stored === undefined) {
      indexed++
      bytes += row.bytes
    } else {
      bytes += row.bytes - storedEntrySchema.parse(stored).bytes
    }
    pending--
    if (pending > 0) {
      return
    }
    checkCapacity(indexed, bytes)
    if (indexed > state.total) {
      throw new DOMException(
        'Semantic index capacity exceeded.',
        'QuotaExceededError',
      )
    }
    for (const item of batch) {
      entries.put(item)
    }
    complete(scope.storeState({ ...state, indexed, bytes }))
  }
  for (const row of batch) {
    observe(entries.get(row.id), onPrevious(row))
  }
}

function reconcileIndex(
  scope: IndexScope,
  retained: RetainedEntries,
  total: number,
): SemanticIndexState {
  const { state } = scope
  const indexed = retained.existingIds.size
  if (
    state.indexed === indexed &&
    state.bytes === retained.bytes &&
    state.total === total
  ) {
    return state
  }
  return scope.storeState({
    ...state,
    generation: newGeneration(),
    phase: state.phase === 'idle' ? 'idle' : 'stopped',
    indexed,
    total,
    bytes: retained.bytes,
  })
}

export class IndexedDbSemanticIndexRepository implements SemanticIndexRepository {
  private readonly connection: IndexedDbConnectionManager

  constructor(indexedDb?: IDBFactory) {
    this.connection = new IndexedDbConnectionManager({
      ...(indexedDb && { indexedDb }),
      databaseName: DATABASE_NAME,
      databaseVersion: SCHEMA_VERSION,
      upgrade: (database) => {
        database.createObjectStore(STATE_STORE)
        const entries = database.createObjectStore(ENTRY_STORE, {
          keyPath: 'id',
        })
        entries.createIndex(SOURCE_INDEX, ['hash', 'bytes'])
      },
    })
  }

  subscribe(listener: () => void): () => void {
    let channel: BroadcastChannel | undefined
    try {
      channel = new BroadcastChannel(CHANGE_CHANNEL)
      channel.addEventListener('message', (event: MessageEvent<unknown>) => {
        if (event.data === null) {
          listener()
        }
      })
      return () => {
        closeChangeChannel(channel)
      }
    } catch {
      closeChangeChannel(channel)
      return () => undefined
    }
  }

  close(): void {
    this.connection.close()
  }

  async readState(): Promise<SemanticIndexState> {
    return this.run('readonly', ({ state }, complete) => {
      complete(state)
    })
  }

  async configure(
    settings: SemanticIndexSettings,
  ): Promise<SemanticIndexState> {
    const validated = settingsSchema.parse(settings)
    return this.run('readwrite', (scope, complete) => {
      const current = scope.state.settings
      const unchanged =
        current.enabled === validated.enabled &&
        current.model === validated.model
      complete(unchanged ? scope.state : resetIndex(scope, validated))
    })
  }

  async begin(
    ...[
      expectedGeneration,
      { model, identity, dimensions },
      hashes,
    ]: Parameters<SemanticIndexRepository['begin']>
  ): Promise<SemanticIndexBuild | null> {
    return this.run('readwrite', (scope, complete) => {
      const { entries, state } = scope
      if (
        !state.settings.enabled ||
        state.settings.model !== model ||
        state.generation !== expectedGeneration
      ) {
        complete(null)
        return
      }
      identitySchema.parse(identity)
      dimensionsSchema.parse(dimensions)
      checkCapacity(
        hashes.size,
        dimensions * Float32Array.BYTES_PER_ELEMENT * hashes.size,
      )

      const start = ({ existingIds, bytes }: RetainedEntries): void => {
        complete({
          existingIds,
          state: scope.storeState({
            ...state,
            generation: newGeneration(),
            identity,
            dimensions,
            indexed: existingIds.size,
            total: hashes.size,
            bytes,
            phase: 'building',
          }),
        })
      }
      if (state.identity === identity && state.dimensions === dimensions) {
        pruneEntries(scope, hashes, start)
      } else {
        entries.clear()
        start({ existingIds: new Set(), bytes: 0 })
      }
    })
  }

  async write(
    generation: string,
    entries: readonly SemanticIndexEntry[],
  ): Promise<SemanticIndexState | null> {
    return this.run('readwrite', (scope, complete) => {
      if (isCurrentBuild(scope.state, generation)) {
        writeBatch(
          scope,
          prepareBatch(entries, scope.state.dimensions),
          complete,
        )
      } else {
        complete(null)
      }
    })
  }

  async finish(generation: string): Promise<SemanticIndexState | null> {
    return this.run('readwrite', (scope, complete) => {
      const { state } = scope
      if (!isCurrentBuild(state, generation)) {
        complete(null)
        return
      }
      complete(
        scope.storeState({
          ...state,
          phase: state.indexed === state.total ? 'ready' : 'stopped',
        }),
      )
    })
  }

  async stop(generation?: string): Promise<SemanticIndexState> {
    return this.run('readwrite', (scope, complete) => {
      const { state } = scope
      if (generation !== undefined && !isCurrentBuild(state, generation)) {
        complete(state)
        return
      }
      // An explicit stop also fences builds that are still connecting to Ollama.
      complete(
        scope.storeState({
          ...state,
          generation: newGeneration(),
          phase: state.phase === 'building' ? 'stopped' : state.phase,
        }),
      )
    })
  }

  async clear(): Promise<SemanticIndexState> {
    return this.run('readwrite', (scope, complete) => {
      complete(resetIndex(scope, scope.state.settings))
    })
  }

  async reconcile(
    hashes: ReadonlyMap<string, string>,
  ): Promise<SemanticIndexState> {
    checkCapacity(hashes.size, 0)
    return this.run('readwrite', (scope, complete) => {
      if (!scope.state.settings.enabled) {
        complete(scope.state)
        return
      }
      pruneEntries(scope, hashes, (retained) => {
        complete(reconcileIndex(scope, retained, hashes.size))
      })
    })
  }

  async readEntries(generation: string): Promise<SemanticIndexEntry[] | null> {
    return this.run('readonly', ({ entries, observe, state }, complete) => {
      if (
        state.generation !== generation ||
        state.identity === null ||
        !state.settings.enabled
      ) {
        complete(null)
        return
      }
      const request = entries.getAll()
      observe(request, () => {
        const result = readIndexedDbRequestResult(request)
        complete(
          z
            .array(storedEntrySchema)
            .parse(result)
            .map(({ id, hash, vector }) => ({
              id,
              hash,
              vector,
            })),
        )
      })
    })
  }

  private async run<Result>(
    mode: 'readonly' | 'readwrite',
    operation: (scope: IndexScope, complete: (result: Result) => void) => void,
  ): Promise<Result> {
    const database = await this.connection.open()
    const transaction = database.transaction([STATE_STORE, ENTRY_STORE], mode)
    const stateStore = transaction.objectStore(STATE_STORE)
    const entries = transaction.objectStore(ENTRY_STORE)
    let result: { value: Result } | undefined
    let queuedError: unknown
    const status = { changed: false }
    const done = waitForIndexedDbTransaction(transaction, () => queuedError)
    const observe: IndexScope['observe'] = (request, onSuccess) => {
      request.addEventListener('success', () => {
        try {
          onSuccess(request.result)
        } catch (error) {
          queuedError = error
          transaction.abort()
        }
      })
    }
    const request = stateStore.get(STATE_KEY)
    observe(request, () => {
      const stored = stateSchema.safeParse(readIndexedDbRequestResult(request))
      operation(
        {
          state: stored.success ? stored.data : initialState,
          entries,
          storeState: (state) => {
            stateStore.put(state, STATE_KEY)
            status.changed = true
            return state
          },
          observe,
        },
        (value) => {
          result = { value }
        },
      )
    })

    try {
      await done
    } catch (error) {
      const cause: unknown = error instanceof Error ? error.cause : undefined
      if (
        cause instanceof DOMException &&
        cause.name === 'QuotaExceededError'
      ) {
        throw cause
      }
      throw error
    }
    if (!result) {
      throw new Error('Semantic index transaction finished without a result.')
    }
    if (status.changed) {
      publishIndexChange()
    }
    return result.value
  }
}
