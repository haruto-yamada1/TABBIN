import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SemanticIndexEntry } from '@/contexts/saved-tabs/application/ports/SemanticIndexRepositoryPort'

import { IndexedDbConnectionManager } from './IndexedDbConnectionManager'
import { IndexedDbSemanticIndexRepository } from './IndexedDbSemanticIndexRepository'
import { waitForIndexedDbTransaction } from './IndexedDbTransaction'

const gemma = 'embeddinggemma:300m'
const qwen = 'qwen3-embedding:0.6b'
const identity = 'embeddinggemma:300m:revision-a'
const dimensions = 2

const entry = (id: string, hash = id): SemanticIndexEntry => ({
  id,
  hash,
  vector: new Float32Array([1, 0]),
})

const hashes = (
  ...entries: SemanticIndexEntry[]
): ReadonlyMap<string, string> =>
  new Map(entries.map(({ id, hash }) => [id, hash]))

const currentGeneration = async (
  repository: IndexedDbSemanticIndexRepository,
) => (await repository.readState()).generation

const begin = async (
  repository: IndexedDbSemanticIndexRepository,
  sources: readonly SemanticIndexEntry[],
) => {
  const build = await repository.begin(
    await currentGeneration(repository),
    { model: gemma, identity, dimensions },
    hashes(...sources),
  )
  if (!build) {
    throw new Error('Expected an enabled semantic index build.')
  }
  return build
}

const setup = async () => {
  const indexedDb = new IDBFactory()
  const repository = new IndexedDbSemanticIndexRepository(indexedDb)
  await repository.configure({ enabled: true, model: gemma })
  return { indexedDb, repository }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('IndexedDbSemanticIndexRepository', () => {
  it('defaults to disabled and does not accept a build before opt-in', async () => {
    const repository = new IndexedDbSemanticIndexRepository(new IDBFactory())

    expect(await repository.readState()).toMatchObject({
      settings: { enabled: false, model: gemma },
      phase: 'idle',
      indexed: 0,
      total: 0,
      bytes: 0,
    })
    expect(
      await repository.begin(
        await currentGeneration(repository),
        { model: gemma, identity, dimensions },
        hashes(entry('saved')),
      ),
    ).toBeNull()
  })

  it('persists typed vectors, identity, progress and byte usage across reopening', async () => {
    const { indexedDb, repository } = await setup()
    const a = entry('保存')
    const { state } = await begin(repository, [a])
    const written = await repository.write(state.generation, [a])
    expect(written).toMatchObject({ phase: 'building', indexed: 1, total: 1 })
    expect(written?.bytes).toBeGreaterThan(a.vector.byteLength)

    expect(await repository.finish(state.generation)).toMatchObject({
      phase: 'ready',
      identity,
      dimensions,
    })
    repository.close()

    const reopened = new IndexedDbSemanticIndexRepository(indexedDb)
    expect(await reopened.readState()).toMatchObject({
      phase: 'ready',
      bytes: written?.bytes,
      settings: { enabled: true, model: gemma },
    })
    expect(await reopened.readEntries(state.generation)).toEqual([a])
  })

  it('prunes changed/deleted entries and resumes with unchanged entries', async () => {
    const { repository } = await setup()
    const a = entry('a')
    const b = entry('b')
    const c = entry('c')
    const { state } = await begin(repository, [a, b, c])
    await repository.write(state.generation, [a, b, c])
    await repository.finish(state.generation)

    const edit = entry('a', 'a-edited')
    const restored = entry('d')
    const reconciled = await repository.reconcile(hashes(edit, b, restored))
    expect(reconciled).toMatchObject({ phase: 'stopped', indexed: 1, total: 3 })
    expect(reconciled.generation).not.toBe(state.generation)
    expect(await repository.readEntries(state.generation)).toBeNull()
    expect(await repository.readEntries(reconciled.generation)).toEqual([b])
    const resumed = await begin(repository, [edit, b, restored])
    expect(resumed.existingIds).toEqual(new Set(['b']))
    await repository.write(resumed.state.generation, [edit, restored])
    await repository.finish(resumed.state.generation)
    expect(await repository.readEntries(resumed.state.generation)).toEqual([
      edit,
      b,
      restored,
    ])
  })

  it('keeps the index opt-in when damaged metadata is encountered after restart', async () => {
    const { indexedDb, repository } = await setup()
    const a = entry('a')
    const { state } = await begin(repository, [a])
    await repository.write(state.generation, [a])
    repository.close()

    const manager = new IndexedDbConnectionManager({
      databaseName: 'tabbin-semantic-search',
      databaseVersion: 1,
      indexedDb,
    })
    const database = await manager.open()
    const transaction = database.transaction('state', 'readwrite')
    transaction
      .objectStore('state')
      .put({ settings: { enabled: true } }, 'index')
    await waitForIndexedDbTransaction(transaction)
    manager.close()

    expect(await repository.readState()).toMatchObject({
      settings: { enabled: false, model: gemma },
      phase: 'idle',
    })
    expect(await repository.readEntries(state.generation)).toBeNull()
    await repository.configure({ enabled: true, model: gemma })
    expect((await begin(repository, [a])).existingIds).toEqual(new Set())
  })

  it('replaces repeated URL IDs without inflating progress or payload bytes', async () => {
    const { repository } = await setup()
    const a = entry('a')
    const updated = entry('a', 'more metadata')
    const { state } = await begin(repository, [a])
    const first = await repository.write(state.generation, [a])
    const retried = await repository.write(state.generation, [a])
    expect(retried).toEqual(first)

    const replaced = await repository.write(state.generation, [a, updated])
    expect(replaced).toMatchObject({ indexed: 1, total: 1 })
    expect(replaced?.bytes).toBeGreaterThan(first?.bytes ?? 0)
    expect(await repository.readEntries(state.generation)).toEqual([updated])
  })

  it('fences old work across windows after stop, takeover, source change and clear', async () => {
    const { indexedDb, repository } = await setup()
    const otherWindow = new IndexedDbSemanticIndexRepository(indexedDb)
    const first = await begin(repository, [entry('a'), entry('b')])
    await repository.write(first.state.generation, [entry('a')])

    const takeover = await begin(otherWindow, [entry('a'), entry('b')])
    expect(takeover.existingIds).toEqual(new Set(['a']))
    expect(
      await repository.write(first.state.generation, [entry('b')]),
    ).toBeNull()
    expect(await repository.finish(first.state.generation)).toBeNull()
    expect(await repository.stop(first.state.generation)).toEqual(
      takeover.state,
    )

    const stopped = await otherWindow.stop()
    expect(stopped).toMatchObject({ phase: 'stopped', indexed: 1, total: 2 })
    expect(
      await repository.write(takeover.state.generation, [entry('b')]),
    ).toBeNull()

    const resumed = await begin(repository, [entry('a'), entry('b')])
    const reconciled = await otherWindow.reconcile(hashes(entry('a', 'edited')))
    expect(reconciled).toMatchObject({ phase: 'stopped', indexed: 0, total: 1 })
    expect(
      await repository.write(resumed.state.generation, [entry('b')]),
    ).toBeNull()

    const cleared = await otherWindow.clear()
    expect(cleared).toMatchObject({
      phase: 'idle',
      indexed: 0,
      total: 0,
      bytes: 0,
    })
    expect(cleared.settings).toEqual({ enabled: true, model: gemma })
    expect(await repository.readEntries(resumed.state.generation)).toBeNull()
  })

  it('does not recreate a build whose consent generation was captured before clear', async () => {
    const { indexedDb, repository } = await setup()
    const a = entry('a')
    const otherWindow = new IndexedDbSemanticIndexRepository(indexedDb)
    const captured = await currentGeneration(repository)
    const cleared = await otherWindow.clear()

    const attempted = await repository.begin(
      captured,
      { model: gemma, identity, dimensions },
      hashes(a),
    )
    expect(attempted).toBeNull()
    expect(await repository.readState()).toEqual(cleared)
  })

  it.each(['idle', 'ready'] as const)(
    'rejects a deferred begin after an explicit stop while the index is %s',
    async (phase) => {
      const { indexedDb, repository } = await setup()
      const otherWindow = new IndexedDbSemanticIndexRepository(indexedDb)
      const saved = entry('a')
      if (phase === 'ready') {
        const { state } = await begin(repository, [saved])
        await repository.write(state.generation, [saved])
        await repository.finish(state.generation)
      }
      const previous = await repository.readState()
      expect(previous.phase).toBe(phase)
      expect(await otherWindow.stop(previous.generation)).toEqual(previous)

      const stopped = await otherWindow.stop()
      expect(
        await repository.begin(
          previous.generation,
          { model: gemma, identity, dimensions },
          hashes(saved),
        ),
      ).toBeNull()
      expect(stopped.generation).not.toBe(previous.generation)
      expect(stopped).toEqual({ ...previous, generation: stopped.generation })
      expect(await repository.readEntries(stopped.generation)).toEqual(
        phase === 'ready' ? [saved] : null,
      )
    },
  )

  it('accepts one concurrent start per observed consent generation', async () => {
    const { indexedDb, repository } = await setup()
    const otherWindow = new IndexedDbSemanticIndexRepository(indexedDb)
    const captured = await currentGeneration(repository)
    const source = hashes(entry('a'))

    const attempts = await Promise.all(
      [repository, otherWindow].map(async (windowRepository) =>
        windowRepository.begin(
          captured,
          { model: gemma, identity, dimensions },
          source,
        ),
      ),
    )
    expect(attempts.filter((attempt) => attempt !== null)).toHaveLength(1)
  })

  it('notifies another window after a committed change without exposing metadata', async () => {
    const { indexedDb, repository } = await setup()
    const otherWindow = new IndexedDbSemanticIndexRepository(indexedDb)
    const listener = vi.fn()
    const unsubscribe = otherWindow.subscribe(listener)
    try {
      const post = vi.spyOn(BroadcastChannel.prototype, 'postMessage')
      const cleared = await repository.clear()
      expect(post).toHaveBeenCalledExactlyOnceWith(null)
      await expect.poll(() => listener.mock.calls.length).toBeGreaterThan(0)
      expect(await otherWindow.readState()).toEqual(cleared)
      await repository.reconcile(new Map())
      expect(post).toHaveBeenCalledTimes(1)
      await repository.reconcile(hashes(entry('added')))
      expect(post).toHaveBeenCalledTimes(2)
    } finally {
      unsubscribe()
    }
  })

  it('removes prior vectors on model, identity or dimension changes and opt-out', async () => {
    const { repository } = await setup()
    const saved = entry('a')
    const first = await begin(repository, [saved])
    await repository.write(first.state.generation, [saved])

    const revised = await repository.begin(
      await currentGeneration(repository),
      { model: gemma, identity: 'embeddinggemma:300m:revision-b', dimensions },
      hashes(saved),
    )
    expect(revised?.existingIds).toEqual(new Set())
    expect(await repository.write(first.state.generation, [saved])).toBeNull()

    if (!revised) {
      throw new Error('Expected the revised model build.')
    }
    await repository.write(revised.state.generation, [saved])
    const resized = await repository.begin(
      await currentGeneration(repository),
      {
        model: gemma,
        identity: 'embeddinggemma:300m:revision-b',
        dimensions: 3,
      },
      hashes(saved),
    )
    expect(resized?.existingIds).toEqual(new Set())
    expect(await repository.readEntries(revised.state.generation)).toBeNull()

    const switched = await repository.configure({ enabled: true, model: qwen })
    expect(switched).toMatchObject({ phase: 'idle', indexed: 0, bytes: 0 })
    expect(
      await repository.begin(
        await currentGeneration(repository),
        { model: gemma, identity, dimensions },
        hashes(saved),
      ),
    ).toBeNull()
    const qwenBuild = await repository.begin(
      await currentGeneration(repository),
      { model: qwen, identity: 'qwen:rev', dimensions },
      hashes(saved),
    )
    if (!qwenBuild) {
      throw new Error('Expected the selected model build.')
    }
    await repository.write(qwenBuild.state.generation, [saved])
    expect(
      await repository.configure({ enabled: false, model: qwen }),
    ).toMatchObject({
      phase: 'idle',
      indexed: 0,
      bytes: 0,
    })
    expect(await repository.readEntries(qwenBuild.state.generation)).toBeNull()
  })

  it('rolls back the whole batch when a vector dimension or norm is invalid', async () => {
    const { repository } = await setup()
    const a = entry('a')
    const b = entry('b')
    const { state } = await begin(repository, [a, b])

    await expect(
      repository.write(state.generation, [
        a,
        { ...b, vector: new Float32Array([1]) },
      ]),
    ).rejects.toThrow('Invalid semantic index entry.')
    await expect(
      repository.write(state.generation, [
        a,
        { ...b, vector: new Float32Array([0, Number.NaN]) },
      ]),
    ).rejects.toThrow('Invalid semantic index entry.')
    expect(await repository.readState()).toEqual(state)
    expect(await repository.readEntries(state.generation)).toEqual([])
  })

  it('holds the previous progress and data on a quota error', async () => {
    const { repository } = await setup()
    const a = entry('a')
    const b = entry('b')
    const { state } = await begin(repository, [a, b])
    const previous = await repository.write(state.generation, [a])
    const originalPut = IDBObjectStore.prototype.put
    const queued: string[] = []
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(
      function putWithQuotaLimit(
        this: IDBObjectStore,
        ...args: Parameters<typeof originalPut>
      ) {
        queued.push(this.name)
        if (this.name === 'state') {
          throw new DOMException('Test quota reached', 'QuotaExceededError')
        }
        return originalPut.apply(this, args)
      },
    )

    await expect(repository.write(state.generation, [b])).rejects.toMatchObject(
      {
        name: 'QuotaExceededError',
      },
    )
    expect(queued).toEqual(['entries', 'state'])
    expect(await repository.readState()).toEqual(previous)
    expect(await repository.readEntries(state.generation)).toEqual([a])
  })

  it('rolls back a successful row request when the later metadata request fails', async () => {
    const { repository } = await setup()
    const a = entry('a')
    const b = entry('b')
    const { state } = await begin(repository, [a, b])
    const previous = await repository.write(state.generation, [a])
    const originalPut = IDBObjectStore.prototype.put
    const completed: string[] = []
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(
      function putWithDuplicateMetadataKey(
        this: IDBObjectStore,
        ...args: Parameters<typeof originalPut>
      ) {
        const store = this.name
        // Adding the existing metadata key fails asynchronously in the IDB transaction.
        const request =
          store === 'state' ? this.add(...args) : originalPut.apply(this, args)
        request.addEventListener(
          store === 'state' ? 'error' : 'success',
          () => {
            completed.push(store)
          },
        )
        return request
      },
    )

    await expect(repository.write(state.generation, [b])).rejects.toMatchObject(
      { name: 'ConstraintError' },
    )
    expect(completed).toEqual(['entries', 'state'])
    expect(await repository.readState()).toEqual(previous)
    expect(await repository.readEntries(state.generation)).toEqual([a])
  })

  it('caps the source count, projected capacity and persisted item count', async () => {
    const { repository } = await setup()
    const maximumSource = new Map(
      Array.from({ length: 10_000 }, (_, index) => [String(index), 'hash']),
    )
    const tooMany = new Map(maximumSource).set('over-limit', 'hash')
    await expect(
      repository.begin(
        await currentGeneration(repository),
        { model: gemma, identity, dimensions },
        tooMany,
      ),
    ).rejects.toMatchObject({ name: 'QuotaExceededError' })
    await expect(
      repository.begin(
        await currentGeneration(repository),
        { model: gemma, identity, dimensions: 2048 },
        maximumSource,
      ),
    ).rejects.toMatchObject({ name: 'QuotaExceededError' })

    const { state } = await begin(repository, [entry('a')])
    await expect(
      repository.write(state.generation, [entry('a'), entry('b')]),
    ).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(await repository.readState()).toEqual(state)
  })

  it('does not persist unused bytes of a shared typed-array backing buffer', async () => {
    const { repository } = await setup()
    const vector = new Float32Array(1024)
    vector[32] = 1
    const row = { ...entry('a'), vector: vector.subarray(32, 34) }
    const { state } = await begin(repository, [row])
    await repository.write(state.generation, [row])
    const read = await repository.readEntries(state.generation)
    expect(read?.[0]?.vector).toEqual(new Float32Array([1, 0]))
    expect(read?.[0]?.vector.buffer.byteLength).toBe(row.vector.byteLength)
  })
})
