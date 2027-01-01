import { IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import {
  createIndexedDbSavedTabsUseCases,
  createNativeIndexedDbSavedTabsRuntime,
} from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'

import { createBackgroundSavedTabsIndexedDbDataPlane } from './backgroundSavedTabsIndexedDbDataPlane'

const deleted = { title: 'Deleted', url: 'https://example.com/deleted' }
const kept = { title: 'Kept', url: 'https://example.com/kept' }
const managers: IndexedDbConnectionManager[] = []

const createFixture = async () => {
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: vi.fn(async () => ({})), remove: vi.fn(), set: vi.fn() },
    },
  })
  const options = {
    connectionManager: new IndexedDbConnectionManager({
      databaseName: 'undo-resaved-url',
      indexedDb: new IDBFactory(),
    }),
    operationGate: createReadyPersistenceOperationGateStub(),
  }
  managers.push(options.connectionManager)
  const reader = new IndexedDbPersistenceSnapshotReader(
    options.connectionManager,
    options.operationGate,
  )
  let id = 0
  let now = 0
  const background = createBackgroundSavedTabsIndexedDbDataPlane({
    idGenerator: () => `id-${++id}`,
    now: () => ++now,
    readExpiredUrls: async () => reader.readExpiredUrls(),
    readSnapshot: async () => reader.readVerifiedSavedTabsSnapshot(),
    session: createNativeIndexedDbSavedTabsRuntime(options).session,
  })
  const useCases = createIndexedDbSavedTabsUseCases(options)
  return {
    background,
    /** 画面の「URL を削除」と同じく、削除前の全体を控えてから削除する。 */
    deleteFromList: async () => {
      const snapshot = await useCases.buildSavedTabsSnapshot({})
      const [group] = snapshot.savedTabs ?? []
      if (!group) {
        throw new Error('The saved domain should be listed.')
      }
      await useCases.deleteSavedUrl({ tabGroupId: group.id, url: deleted.url })
      return snapshot
    },
    listedUrls: async () =>
      (await useCases.getSavedTabsPageData()).tabGroups.map((group) =>
        group.resolvedUrls?.map(({ url }) => url),
      ),
    read: async () => (await reader.readVerifiedSavedTabsSnapshot()).savedTabs,
    useCases,
  }
}

describe('再保存した URL の削除を元に戻す (#1268)', () => {
  afterEach(() => {
    for (const manager of managers.splice(0)) {
      manager.close()
    }
    vi.unstubAllGlobals()
  })

  it.each([
    'restoreOpenedUrlsSnapshot',
    'restoreOpenedUrlsSnapshotView',
  ] as const)('%s のあとも一覧を読め、URL は1件だけになる', async (restore) => {
    const { background, deleteFromList, listedUrls, read, useCases } =
      await createFixture()
    await background.saveTabs([deleted, kept])
    const snapshot = await deleteFromList()
    await background.saveTabs([{ ...deleted, title: 'Saved again' }])
    const resaved = (await read()).urls.find(({ url }) => url === deleted.url)

    await useCases[restore]({ snapshot })

    const after = await read()
    expect(after.urls.filter(({ url }) => url === deleted.url)).toEqual([
      resaved,
    ])
    expect(await listedUrls()).toEqual([[deleted.url, kept.url]])
    // ドメインとカスタムの両方の所属が、いまの記録を指す。
    expect(
      after.memberships.filter(({ urlId }) => urlId === resaved?.id),
    ).toHaveLength(2)
    expect(after.memberships).toHaveLength(4)
  })

  it('画面へ返す内容も、いま保存されている URL の ID を指す', async () => {
    const { background, deleteFromList, read, useCases } = await createFixture()
    await background.saveTabs([deleted, kept])
    const snapshot = await deleteFromList()
    await background.saveTabs([deleted])

    const view = await useCases.restoreOpenedUrlsSnapshotView({ snapshot })

    const storedIds = new Set((await read()).urls.map(({ id }) => id))
    const viewIds = [...view.savedTabs, ...(view.customProjects ?? [])].flatMap(
      ({ memberships }) => memberships.map(({ urlId }) => String(urlId)),
    )
    expect(viewIds).toHaveLength(4)
    expect(viewIds.filter((id) => !storedIds.has(id))).toEqual([])
  })

  it('再保存していなければ、削除前と同じ状態に戻る', async () => {
    const { background, deleteFromList, read, useCases } = await createFixture()
    await background.saveTabs([deleted, kept])
    const before = await read()
    const snapshot = await deleteFromList()

    await useCases.restoreOpenedUrlsSnapshotView({ snapshot })

    const after = await read()
    expect(after.urls).toEqual(before.urls)
    expect(after.memberships).toEqual(before.memberships)
  })
})
