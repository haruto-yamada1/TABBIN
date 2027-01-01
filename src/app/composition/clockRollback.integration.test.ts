import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import type { PersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import {
  createIndexedDbSavedTabsUseCases,
  createNativeIndexedDbSavedTabsRuntime,
} from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'

import { createBackgroundSavedTabsIndexedDbDataPlane } from './backgroundSavedTabsIndexedDbDataPlane'

const actualTime = Date.UTC(2027, 0, 1)
const YEAR_MS = 365 * 24 * 60 * 60 * 1000
const first = { title: 'First', url: 'https://example.com/first' }
const second = { title: 'Second', url: 'https://example.com/second' }
const managers: IndexedDbConnectionManager[] = []

const createFixture = () => {
  const options = {
    connectionManager: new IndexedDbConnectionManager({
      databaseName: 'clock-rollback',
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
  const background = createBackgroundSavedTabsIndexedDbDataPlane({
    idGenerator: () => `id-${++id}`,
    now: () => Date.now(),
    readExpiredUrls: async () => reader.readExpiredUrls(),
    readSnapshot: async () => reader.readVerifiedSavedTabsSnapshot(),
    session: createNativeIndexedDbSavedTabsRuntime(options).session,
  })
  return {
    background,
    read: async () => (await reader.readVerifiedSavedTabsSnapshot()).savedTabs,
    useCases: createIndexedDbSavedTabsUseCases(options),
  }
}

type Fixture = ReturnType<typeof createFixture>

/** 全種類の記録を、いまの時計で1件以上作る。 */
const seed = async ({ background, read, useCases }: Fixture) => {
  await background.saveTabs([first, second])
  const { project } = await useCases.createCustomProject({ name: 'Project' })
  const { project: other } = await useCases.createCustomProject({
    name: 'Other',
  })
  await useCases.addUrlToCustomProject({ projectId: project.id, ...first })
  await useCases.addUrlToCustomProject({ projectId: project.id, ...second })
  await useCases.setCustomProjectUrlCategory({
    category: 'Docs',
    projectId: project.id,
    url: first.url,
  })
  await useCases.addCategoryToCustomProject({
    categoryName: 'Notes',
    projectId: project.id,
  })
  const domain = (await read()).collections.find(
    ({ definition }) => definition.type === 'domain',
  )
  if (!domain) {
    throw new Error('The saved domain should exist.')
  }
  await useCases.setCategoryKeywords({
    categoryName: 'Reading',
    keywords: ['first'],
    tabGroupId: domain.id,
  })
  const { category: parent } = await useCases.createParentCategory({
    name: 'Work',
  })
  await useCases.assignDomainToCategory({
    categoryId: parent.id,
    domainId: domain.id,
  })
  return {
    domainId: domain.id,
    otherId: other.id,
    parentId: parent.id,
    projectId: project.id,
  }
}

type SeededIds = Awaited<ReturnType<typeof seed>>

const operations: readonly (readonly [
  string,
  (fixture: Fixture, ids: SeededIds) => Promise<unknown>,
])[] = [
  ['同じ URL の再保存', async ({ background }) => background.saveTabs([first])],
  [
    '題名が変わった URL の再保存による分類の変更',
    async ({ background }) =>
      background.saveTabs([{ ...second, title: 'The first edition' }]),
  ],
  [
    '別の URL の保存',
    async ({ background }) =>
      background.saveTabs([{ title: 'New', url: 'https://example.com/new' }]),
  ],
  [
    '親カテゴリの改名',
    async ({ useCases }, { parentId }) =>
      useCases.renameParentCategory({ categoryId: parentId, newName: 'Home' }),
  ],
  [
    '親カテゴリの追加',
    async ({ useCases }) => useCases.createParentCategory({ name: 'Later' }),
  ],
  [
    '親カテゴリの割り当て解除',
    async ({ useCases }, { domainId }) =>
      useCases.assignDomainToCategory({
        categoryId: 'none',
        domainId,
      }),
  ],
  [
    'ドメインの分類キーワードの変更',
    async ({ useCases }, { domainId }) =>
      useCases.setCategoryKeywords({
        categoryName: 'Later',
        keywords: ['second'],
        tabGroupId: domainId,
      }),
  ],
  [
    'ドメインの分類の削除',
    async ({ useCases }, { domainId }) =>
      useCases.removeSubCategoryFromTabGroups({
        categoryName: 'Reading',
        groupId: domainId,
      }),
  ],
  [
    'プロジェクトの改名',
    async ({ useCases }, { projectId }) =>
      useCases.updateCustomProjectName({ newName: 'Renamed', projectId }),
  ],
  [
    'プロジェクトのキーワードの変更',
    async ({ useCases }, { projectId }) =>
      useCases.updateCustomProjectKeywords({
        projectId,
        projectKeywords: {
          domainKeywords: ['example.com'],
          titleKeywords: [],
          urlKeywords: [],
        },
      }),
  ],
  [
    'プロジェクトの分類の追加',
    async ({ useCases }, { projectId }) =>
      useCases.addCategoryToCustomProject({
        categoryName: 'Later',
        projectId,
      }),
  ],
  [
    'プロジェクトの分類の改名',
    async ({ useCases }, { projectId }) =>
      useCases.renameCustomProjectCategory({
        newCategoryName: 'Guides',
        oldCategoryName: 'Docs',
        projectId,
      }),
  ],
  [
    'プロジェクトの分類の並べ替え',
    async ({ useCases }, { projectId }) =>
      useCases.updateCustomProjectCategoryOrder({
        newOrder: ['Notes', 'Docs'],
        projectId,
      }),
  ],
  [
    'プロジェクトの分類の削除',
    async ({ useCases }, { projectId }) =>
      useCases.removeCategoryFromCustomProject({
        categoryName: 'Docs',
        projectId,
      }),
  ],
  [
    'プロジェクト内の URL の分類の変更',
    async ({ useCases }, { projectId }) =>
      useCases.setCustomProjectUrlCategory({ projectId, url: first.url }),
  ],
  [
    'プロジェクト内の URL の並べ替え',
    async ({ read, useCases }, { projectId }) => {
      const { urls } = await read()
      await useCases.reorderCustomProjectUrls({
        projectId,
        urls: urls.toReversed().map(({ id, lastSavedAt, title, url }) => ({
          id,
          savedAt: lastSavedAt,
          title,
          url,
        })),
      })
    },
  ],
  [
    'プロジェクト間の URL の移動',
    async ({ useCases }, { otherId, projectId }) =>
      useCases.moveUrlBetweenCustomProjects({
        sourceProjectId: projectId,
        targetProjectId: otherId,
        url: first.url,
      }),
  ],
  [
    'プロジェクトからの URL の削除',
    async ({ useCases }, { projectId }) =>
      useCases.removeUrlFromCustomProject({ projectId, url: first.url }),
  ],
  [
    'プロジェクトの削除',
    async ({ useCases }, { projectId }) =>
      useCases.deleteCustomProject({ projectId }),
  ],
  [
    'お気に入りの変更',
    async ({ useCases }) =>
      useCases.setSavedUrlFavorite({ isFavorite: true, url: first.url }),
  ],
  [
    '保存日時の一括変更',
    async ({ background }) => background.updateTabTimestamps(Date.now()),
  ],
]

/** 前からある記録の更新時刻が戻らず、最終保存日時が最初の保存より前にならないこと。 */
const expectNoTimeReversal = (
  before: PersistenceV2Snapshot,
  after: PersistenceV2Snapshot,
): void => {
  const updatedTimes = (snapshot: PersistenceV2Snapshot) =>
    new Map(
      [
        ...snapshot.categories,
        ...snapshot.collections,
        ...snapshot.groups,
        ...snapshot.memberships.map(({ collectionId, updatedAt, urlId }) => ({
          id: `${collectionId}:${urlId}`,
          updatedAt,
        })),
      ].map(({ id, updatedAt }) => [id, updatedAt]),
    )
  const previous = updatedTimes(before)
  for (const [id, updatedAt] of updatedTimes(after)) {
    expect(updatedAt).toBeGreaterThanOrEqual(previous.get(id) ?? 0)
  }
  for (const { firstSavedAt, lastSavedAt } of after.urls) {
    expect(lastSavedAt).toBeGreaterThanOrEqual(firstSavedAt)
  }
}

describe('時計が戻ったあとの保存 (#1310)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: actualTime, toFake: ['Date'] })
    vi.stubGlobal('chrome', {
      storage: {
        local: { get: vi.fn(async () => ({})), remove: vi.fn(), set: vi.fn() },
      },
    })
  })

  afterEach(() => {
    for (const manager of managers.splice(0)) {
      manager.close()
    }
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  describe.each([
    ['時計が5秒戻る', actualTime, actualTime - 5000],
    ['時計が大きく戻る', actualTime, Date.UTC(2000, 0, 1)],
    ['進んだ時計が補正される', actualTime + YEAR_MS, actualTime],
  ])('%s', (_name, savedAt, operatedAt) => {
    it.each(operations)('%s のあとも一覧を読める', async (_label, operate) => {
      const fixture = createFixture()
      vi.setSystemTime(savedAt)
      const ids = await seed(fixture)
      const before = await fixture.read()

      vi.setSystemTime(operatedAt)
      await operate(fixture, ids)

      const after = await fixture.read()
      expect(after).not.toEqual(before)
      expectNoTimeReversal(before, after)
      const { tabGroups } = await fixture.useCases.getSavedTabsPageData()
      expect(tabGroups).toHaveLength(1)
    })
  })

  it('再保存の日時は前の保存より戻さず、時計が直ったあとの保存で更新する', async () => {
    const { background, read } = createFixture()
    await background.saveTabs([first])
    const [saved] = (await read()).urls

    vi.setSystemTime(actualTime - 5000)
    await background.saveTabs([{ ...first, title: 'Renamed' }])
    expect((await read()).urls).toEqual([{ ...saved, title: 'Renamed' }])

    vi.setSystemTime(actualTime + 5000)
    await background.saveTabs([first])
    expect((await read()).urls).toEqual([
      {
        ...saved,
        lastSavedAt: actualTime + 5000,
        updatedAt: actualTime + 5000,
      },
    ])
  })

  it('由来の記録がない保存日時を残すときは、正確な日時として扱わない', async () => {
    const { background, read } = createFixture()
    await background.saveTabs([first])
    const { savedTabs, ...rest } = await background.readUndoSnapshot()
    await background.restoreUndoSnapshot({
      ...rest,
      savedTabs: {
        ...savedTabs,
        urls: savedTabs.urls.map(
          ({ lastSavedAtProvenance: _unknown, ...url }) => url,
        ),
      },
    })

    vi.setSystemTime(actualTime - 5000)
    await background.saveTabs([first])

    expect((await read()).urls).toEqual([
      expect.objectContaining({
        lastSavedAt: actualTime,
        lastSavedAtProvenance: 'legacy-fallback',
      }),
    ])
  })

  it('保存日時を過去へ一括変更しても、最初の保存より前にはしない', async () => {
    const { background, read } = createFixture()
    await background.saveTabs([first])
    vi.setSystemTime(actualTime + 60_000)
    await background.saveTabs([second])

    await background.updateTabTimestamps(actualTime + 30_000)

    expect(
      (await read()).urls.map(({ lastSavedAt, url }) => [url, lastSavedAt]),
    ).toEqual([
      [first.url, actualTime + 30_000],
      [second.url, actualTime + 60_000],
    ])
  })
})
