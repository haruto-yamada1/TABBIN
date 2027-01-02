import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { useState } from 'react'
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PersistenceOperationGatePort } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/SavedTabsUseCases'
import { checkPersistenceIntegrity } from '@/contexts/saved-tabs/domain/services/PersistenceIntegrityChecker'
import {
  createIndexedDbSavedTabsUseCases,
  createNativeIndexedDbSavedTabsRuntime,
} from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { useTabGroupDeletionHandlers } from '@/contexts/saved-tabs/presentation/app/handlers/useTabGroupDeletionHandlers'
import { useTabData } from '@/contexts/saved-tabs/presentation/hooks/useTabData'
import type {
  SavedTabsCustomProjectDto,
  SavedTabsParentCategoryDto,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

import { createBackgroundSavedTabsIndexedDbDataPlane } from './backgroundSavedTabsIndexedDbDataPlane'

type UndoToastOptions = {
  readonly action: { readonly onClick: () => Promise<void> }
}
const notifications = vi.hoisted(() => ({
  error: vi.fn<(message: string) => string>(),
  info: vi.fn<(message: string, options: UndoToastOptions) => string>(),
  success: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: notifications }))

const mine = { title: 'Mine', url: 'https://mine.example/a' }
const mineToo = { title: 'Mine too', url: 'https://mine.example/b' }
const theirs = { title: 'Theirs', url: 'https://theirs.example/a' }
const untouched = { title: 'Untouched', url: 'https://untouched.example/a' }

const managers: IndexedDbConnectionManager[] = []

beforeEach(() => {
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: vi.fn(async () => ({})), remove: vi.fn(), set: vi.fn() },
    },
  })
})

afterEach(() => {
  cleanup()
  for (const manager of managers.splice(0)) {
    manager.close()
  }
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

/** 同じ保存データを開いた2つの画面と、その保存データを用意する。 */
const createFixture = async () => {
  const indexedDb = new IDBFactory()
  const connect = (
    operationGate: PersistenceOperationGatePort = {
      runIndexedDbRead: async (operation) => operation(),
      runIndexedDbWrite: async (operation) => operation(),
    },
  ) => {
    const connectionManager = new IndexedDbConnectionManager({
      databaseName: 'deletion-failure',
      indexedDb,
    })
    managers.push(connectionManager)
    return { connectionManager, operationGate }
  }

  const options = connect()
  const reader = new IndexedDbPersistenceSnapshotReader(
    options.connectionManager,
    options.operationGate,
  )
  let id = 0
  let now = 0
  const background = createBackgroundSavedTabsIndexedDbDataPlane({
    idGenerator: () => `id-${String(++id)}`,
    now: () => ++now,
    readExpiredUrls: async () => reader.readExpiredUrls(),
    readSnapshot: async () => reader.readVerifiedSavedTabsSnapshot(),
    session: createNativeIndexedDbSavedTabsRuntime(options).session,
  })
  await background.saveTabs([mine, mineToo, theirs, untouched])

  const setup = createIndexedDbSavedTabsUseCases(options)
  const readSavedTabs = async () =>
    (await reader.readVerifiedSavedTabsSnapshot()).savedTabs
  const siteId = async (domain: string) => {
    const site = (await readSavedTabs()).collections.find(
      ({ definition }) =>
        definition.type === 'domain' && definition.domain === domain,
    )
    assert.isDefined(site)
    return site.id
  }
  // 親カテゴリに属するサイトは、削除前の準備でも保存内容を書き換える。
  await setup.createParentCategory({ name: 'Work' })
  const [work] = (await setup.getSavedTabsPageData()).parentCategories
  assert.isDefined(work)
  await setup.assignDomainToCategory({
    categoryId: work.id,
    domainId: await siteId('mine.example'),
  })

  /** 実際の画面状態・use case・IndexedDB 実装をつないだ画面を開く。 */
  const openScreen = async (
    override?: (useCases: SavedTabsUseCases) => Partial<SavedTabsUseCases>,
  ) => {
    const writes = {
      count: 0,
      /** `count` 番目の書き込みの直前に、ほかの画面の操作を割り込ませる。 */
      interruptAt: new Map<number, () => Promise<void>>(),
    }
    const native = createIndexedDbSavedTabsUseCases(
      connect({
        runIndexedDbRead: async (operation) => operation(),
        runIndexedDbWrite: async (operation) => {
          writes.count += 1
          await writes.interruptAt.get(writes.count)?.()
          return operation()
        },
      }),
    )
    const useCases = { ...native, ...override?.(native) }
    const { result } = renderHook(() => {
      const [categories, setCategories] = useState<
        SavedTabsParentCategoryDto[]
      >([])
      const [customProjects, setCustomProjects] = useState<
        SavedTabsCustomProjectDto[]
      >([])
      const tabData = useTabData({
        getSavedTabsPageDataQuery: useCases.getSavedTabsPageData,
        getSavedTabsQuery: useCases.getSavedTabs,
        loadTabGroupsWithUrlsUseCase: useCases.loadTabGroupsWithUrls,
        onCategoriesLoaded: setCategories,
        onSettingsLoaded: vi.fn(),
        repairTabGroupParentCategoryIdsUseCase:
          useCases.repairTabGroupParentCategoryIds,
      })
      const handlers = useTabGroupDeletionHandlers({
        categories,
        isUncategorizedReorderMode: false,
        refreshTabGroupsWithUrls: tabData.refreshTabGroupsWithUrls,
        savedTabsUseCases: useCases,
        setCategories,
        setCustomProjects,
        setTempUncategorizedOrder: vi.fn(),
        t: (key: string) => key,
      })
      return { categories, customProjects, handlers, tabData }
    })
    await waitFor(() =>
      expect(result.current.tabData.tabGroupsWithUrls).toHaveLength(3),
    )
    writes.count = 0
    return {
      handlers: () => result.current.handlers,
      shownCategories: () =>
        result.current.categories.map(({ collections, name }) => ({
          domains: collections.map(({ domain }) => domain),
          name,
        })),
      shownProjectUrlIds: () =>
        result.current.customProjects
          .flatMap(({ memberships }) => memberships ?? [])
          .map(({ urlId }) => urlId)
          .toSorted(),
      shownUrls: () =>
        result.current.tabData.tabGroupsWithUrls
          .flatMap(({ urls }) => urls ?? [])
          .map(({ url }) => url)
          .toSorted(),
      writes,
    }
  }

  return {
    openScreen,
    projectUrlIds: async () => {
      const { collections, memberships } = await readSavedTabs()
      const projectIds = new Set(
        collections
          .filter(({ definition }) => definition.type === 'custom')
          .map((project) => project.id),
      )
      return memberships
        .filter(({ collectionId }) => projectIds.has(collectionId))
        .map(({ urlId }) => urlId)
        .toSorted()
    },
    savedUrls: async () => {
      const saved = await readSavedTabs()
      expect(checkPersistenceIntegrity(saved).issues).toEqual([])
      return saved.urls.map(({ url }) => url).toSorted()
    },
    siteId,
  }
}

type Fixture = Awaited<ReturnType<typeof createFixture>>
type Screen = Awaited<ReturnType<Fixture['openScreen']>>

const deletions: readonly {
  readonly name: string
  readonly remove: (screen: Screen, siteId: string) => Promise<void>
  readonly removed: readonly string[]
}[] = [
  {
    name: 'handleDeleteUrl',
    remove: async (screen, siteId) =>
      screen.handlers().handleDeleteUrl(siteId, mine.url),
    removed: [mine.url],
  },
  {
    name: 'handleDeleteUrls',
    remove: async (screen, siteId) =>
      screen.handlers().handleDeleteUrls(siteId, [mine.url, mineToo.url]),
    removed: [mine.url, mineToo.url],
  },
  {
    name: 'handleDeleteVisibleUrls',
    remove: async (screen, siteId) =>
      screen
        .handlers()
        .handleDeleteVisibleUrls([
          { domain: 'mine.example', id: siteId, urls: [mine, mineToo] },
        ]),
    removed: [mine.url, mineToo.url],
  },
  {
    name: 'handleDeleteGroup',
    remove: async (screen, siteId) =>
      screen.handlers().handleDeleteGroup(siteId),
    removed: [mine.url, mineToo.url],
  },
  {
    name: 'handleDeleteGroups',
    remove: async (screen, siteId) =>
      screen.handlers().handleDeleteGroups([siteId]),
    removed: [mine.url, mineToo.url],
  },
]

const allUrls = [mine.url, mineToo.url, theirs.url, untouched.url]
const without = (...removed: readonly string[]) =>
  allUrls.filter((url) => !removed.includes(url)).toSorted()

describe('削除の失敗が、ほかの削除に影響しない (#1274)', () => {
  it.each(deletions)(
    '$name が競合で失敗しても、先に成功した別の削除を維持し、画面は保存データと一致する',
    async ({ remove }) => {
      const fixture = await createFixture()
      const mineId = await fixture.siteId('mine.example')
      const theirsId = await fixture.siteId('theirs.example')
      const loser = await fixture.openScreen()
      const winner = await fixture.openScreen()
      loser.writes.interruptAt.set(1, async () =>
        winner.handlers().handleDeleteUrl(theirsId, theirs.url),
      )

      await act(async () => remove(loser, mineId))

      // 失敗した側は何も消さず、成功した側の削除だけが残る。
      expect(await fixture.savedUrls()).toEqual(without(theirs.url))
      expect(loser.shownUrls()).toEqual(without(theirs.url))
      expect(loser.shownProjectUrlIds()).toEqual(await fixture.projectUrlIds())
      expect(loser.shownCategories()).toEqual([
        { domains: ['mine.example'], name: 'Work' },
      ])
      expect(notifications.error).toHaveBeenCalledExactlyOnceWith(
        'savedTabs.deleteError',
      )
      // 「元に戻す」は、成功した側の1件だけ。
      expect(notifications.info).toHaveBeenCalledOnce()
    },
  )

  it.each(deletions)(
    '$name が競合で失敗しても、同じ URL を先に削除した結果を元に戻さない',
    async ({ remove }) => {
      const fixture = await createFixture()
      const mineId = await fixture.siteId('mine.example')
      const loser = await fixture.openScreen()
      const winner = await fixture.openScreen()
      loser.writes.interruptAt.set(1, async () =>
        winner.handlers().handleDeleteUrl(mineId, mine.url),
      )

      await act(async () => remove(loser, mineId))

      expect(await fixture.savedUrls()).toEqual(without(mine.url))
      expect(loser.shownUrls()).toEqual(without(mine.url))
      expect(loser.shownProjectUrlIds()).toEqual(await fixture.projectUrlIds())
      expect(notifications.error).toHaveBeenCalledExactlyOnceWith(
        'savedTabs.deleteError',
      )
      expect(notifications.info).toHaveBeenCalledOnce()
    },
  )

  it.each(deletions)(
    '$name は1回の書き込みで確定し、途中まで消えた状態を作らない',
    async ({ remove, removed }) => {
      const fixture = await createFixture()
      const screen = await fixture.openScreen()

      await act(async () =>
        remove(screen, await fixture.siteId('mine.example')),
      )

      expect(screen.writes.count).toBe(1)
      expect(await fixture.savedUrls()).toEqual(without(...removed))
      expect(notifications.error).not.toHaveBeenCalled()

      const [notification] = notifications.info.mock.calls
      assert.isDefined(notification)
      await act(async () => notification[1].action.onClick())
      expect(await fixture.savedUrls()).toEqual(without())
    },
  )

  it.each(['handleDeleteGroup', 'handleDeleteGroups'] as const)(
    '%s の後に画面の読み直しだけが失敗しても、削除を維持して「元に戻す」を残す',
    async (handler) => {
      const fixture = await createFixture()
      const failure = { enabled: false }
      const screen = await fixture.openScreen((native) => ({
        getSavedTabs: async () => {
          if (failure.enabled) {
            throw new Error('read failed')
          }
          return native.getSavedTabs()
        },
      }))
      const siteId = await fixture.siteId('mine.example')
      failure.enabled = true

      await act(async () =>
        handler === 'handleDeleteGroup'
          ? screen.handlers().handleDeleteGroup(siteId)
          : screen.handlers().handleDeleteGroups([siteId]),
      )

      expect(await fixture.savedUrls()).toEqual(without(mine.url, mineToo.url))
      expect(notifications.error).toHaveBeenCalledExactlyOnceWith(
        'savedTabs.selection.refreshFailed',
      )
      const [notification] = notifications.info.mock.calls
      assert.isDefined(notification)
      await act(async () => notification[1].action.onClick())
      expect(await fixture.savedUrls()).toEqual(without())
    },
  )
})

describe('検索中の「すべて削除」は、複数サイトを1回で削除する (#1277)', () => {
  /** 検索に一致した URL。mine.example の `mineToo` は一致せず、表示されていない。 */
  const visibleSites = async (fixture: Fixture) => [
    {
      domain: 'mine.example',
      id: await fixture.siteId('mine.example'),
      urls: [mine],
    },
    {
      domain: 'theirs.example',
      id: await fixture.siteId('theirs.example'),
      urls: [theirs],
    },
    {
      domain: 'untouched.example',
      id: await fixture.siteId('untouched.example'),
      urls: [untouched],
    },
  ]

  it('1回の書き込みで表示中の URL だけを消し、1回の「元に戻す」で全件が戻る', async () => {
    const fixture = await createFixture()
    const screen = await fixture.openScreen()
    const projectUrlIds = await fixture.projectUrlIds()
    const sites = await visibleSites(fixture)

    await act(async () => screen.handlers().handleDeleteVisibleUrls(sites))

    expect(screen.writes.count).toBe(1)
    expect(await fixture.savedUrls()).toEqual([mineToo.url])
    expect(screen.shownUrls()).toEqual([mineToo.url])
    expect(notifications.error).not.toHaveBeenCalled()
    expect(notifications.info).toHaveBeenCalledOnce()

    const [notification] = notifications.info.mock.calls
    assert.isDefined(notification)
    await act(async () => notification[1].action.onClick())

    expect(await fixture.savedUrls()).toEqual(without())
    expect(screen.shownUrls()).toEqual(without())
    expect(await fixture.projectUrlIds()).toEqual(projectUrlIds)
    expect(screen.shownCategories()).toEqual([
      { domains: ['mine.example'], name: 'Work' },
    ])
    expect(notifications.error).not.toHaveBeenCalled()
    expect(notifications.success).toHaveBeenCalledOnce()
  })

  it('URL を表示していないサイトは削除しない', async () => {
    const fixture = await createFixture()
    const screen = await fixture.openScreen()
    const [mineSite, theirsSite] = await visibleSites(fixture)
    assert.isDefined(mineSite)
    assert.isDefined(theirsSite)
    const { urls: _urls, ...withoutUrls } = theirsSite

    await act(async () =>
      screen.handlers().handleDeleteVisibleUrls([withoutUrls]),
    )
    expect(screen.writes.count).toBe(0)
    expect(notifications.info).not.toHaveBeenCalled()

    await act(async () =>
      screen.handlers().handleDeleteVisibleUrls([withoutUrls, mineSite]),
    )
    expect(await fixture.savedUrls()).toEqual(without(mine.url))
    expect(notifications.info).toHaveBeenCalledOnce()
    expect(notifications.error).not.toHaveBeenCalled()
  })

  it('処理中にもう一度押しても、削除と通知は1回だけになる', async () => {
    const fixture = await createFixture()
    const screen = await fixture.openScreen()
    const sites = await visibleSites(fixture)

    await act(async () => {
      const { handleDeleteVisibleUrls } = screen.handlers()
      await Promise.all([
        handleDeleteVisibleUrls(sites),
        handleDeleteVisibleUrls(sites),
      ])
    })

    expect(screen.writes.count).toBe(1)
    expect(await fixture.savedUrls()).toEqual([mineToo.url])
    expect(notifications.info).toHaveBeenCalledOnce()
    expect(notifications.error).not.toHaveBeenCalled()
  })

  it('途中で競合したら1件も消さずに1回だけ通知し、やり直せる', async () => {
    const fixture = await createFixture()
    const screen = await fixture.openScreen()
    const other = await fixture.openScreen()
    const sites = await visibleSites(fixture)
    const mineId = await fixture.siteId('mine.example')
    screen.writes.interruptAt.set(1, async () =>
      other.handlers().handleDeleteUrl(mineId, mineToo.url),
    )

    await act(async () => screen.handlers().handleDeleteVisibleUrls(sites))

    expect(await fixture.savedUrls()).toEqual(without(mineToo.url))
    expect(screen.shownUrls()).toEqual(without(mineToo.url))
    expect(notifications.error).toHaveBeenCalledExactlyOnceWith(
      'savedTabs.deleteError',
    )
    // 「元に戻す」は、ほかの画面で成功した1件だけ。
    expect(notifications.info).toHaveBeenCalledOnce()

    await act(async () => screen.handlers().handleDeleteVisibleUrls(sites))

    expect(await fixture.savedUrls()).toEqual([])
    expect(notifications.info).toHaveBeenCalledTimes(2)
  })
})
