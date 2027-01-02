import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PersistenceOperationGatePort } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import { createBackgroundSavedTabsIndexedDbDataPlane } from '@/contexts/saved-tabs/application/services/BackgroundSavedTabsService'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'

import {
  createIndexedDbSavedTabsUseCases,
  createNativeIndexedDbSavedTabsRuntime,
} from './createIndexedDbSavedTabsUseCases'

const SITE_URL = 'https://site.example/docs'
const PLAIN_URL = 'https://plain.example/page'

const gate: PersistenceOperationGatePort = {
  runIndexedDbRead: async (operation) => operation(),
  runIndexedDbWrite: async (operation) => operation(),
}

/**
 * URL を1件ずつ持つ2サイトを用意する。`site` には子カテゴリ・キーワード・
 * 親カテゴリへの所属があり、`plain` には何も設定がない。
 */
const createFixture = async () => {
  const manager = new IndexedDbConnectionManager({
    databaseName: 'last-url-removal',
    indexedDb: new IDBFactory(),
  })
  const urls = [
    { id: 'site-url', url: SITE_URL },
    { id: 'plain-url', url: PLAIN_URL },
  ].map(({ id, url }) => ({
    firstSavedAt: 1,
    firstSavedAtProvenance: 'exact' as const,
    id,
    lastSavedAt: 1,
    lastSavedAtProvenance: 'exact' as const,
    normalizedUrl: url,
    title: 'Docs top',
    updatedAt: 1,
    url,
  }))
  await new IndexedDbPersistenceUnitOfWork(manager, gate).commit({
    categories: {
      put: [
        {
          collectionId: 'site',
          createdAt: 1,
          id: 'site:docs',
          keywords: ['docs'],
          name: 'Docs',
          sortOrder: 0,
          updatedAt: 1,
        },
      ],
    },
    collections: {
      put: [
        {
          createdAt: 1,
          definition: { domain: 'site.example', type: 'domain' },
          groupId: 'work',
          id: 'site',
          name: 'site.example',
          sortOrder: 0,
          updatedAt: 1,
        },
        {
          createdAt: 1,
          definition: { domain: 'plain.example', type: 'domain' },
          id: 'plain',
          name: 'plain.example',
          sortOrder: 1024,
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
          id: 'project',
          name: 'Project',
          sortOrder: 0,
          updatedAt: 1,
        },
      ],
    },
    groups: {
      put: [
        { createdAt: 1, id: 'work', name: 'Work', sortOrder: 0, updatedAt: 1 },
      ],
    },
    memberships: {
      put: urls.flatMap(({ id }, index) => [
        {
          addedAt: 1,
          ...(id === 'site-url' ? { categoryId: 'site:docs' } : {}),
          collectionId: id === 'site-url' ? 'site' : 'plain',
          sortOrder: 0,
          updatedAt: 1,
          urlId: id,
        },
        {
          addedAt: 1,
          collectionId: 'project',
          sortOrder: index,
          updatedAt: 1,
          urlId: id,
        },
      ]),
    },
    urls: { put: urls },
  })
  const reader = new IndexedDbPersistenceSnapshotReader(manager, gate)
  const options = { connectionManager: manager, operationGate: gate }
  let nextId = 0
  const background = createBackgroundSavedTabsIndexedDbDataPlane({
    idGenerator: () => `generated-${String(++nextId)}`,
    now: () => 2,
    readExpiredUrls: async () => reader.readExpiredUrls(),
    readSnapshot: async () => reader.readVerifiedSavedTabsSnapshot(),
    session: createNativeIndexedDbSavedTabsRuntime(options).session,
  })
  return {
    background,
    manager,
    readSavedTabs: async () =>
      (await reader.readVerifiedSavedTabsSnapshot()).savedTabs,
    useCases: createIndexedDbSavedTabsUseCases(options),
  }
}

type Fixture = Awaited<ReturnType<typeof createFixture>>

const openSettings = {
  removeTabAfterExternalDrop: false,
  removeTabAfterOpen: true,
}

/** 画面のサイト削除と同じく、プロジェクトからも URL を外す。 */
const removeFromProjects = async ({
  removeUrlsFromCustomProject,
}: Fixture['useCases']) =>
  removeUrlsFromCustomProject({
    projectId: 'project',
    urls: [SITE_URL, PLAIN_URL],
  })

/** サイトの最後の URL が保存から外れる、利用者から見える全経路。 */
const removalPaths: readonly {
  readonly name: string
  readonly remove: (fixture: Fixture) => Promise<unknown>
}[] = [
  {
    name: '1件開く',
    remove: async ({ useCases }) => {
      for (const urlRecordId of ['site-url', 'plain-url']) {
        // eslint-disable-next-line no-await-in-loop -- 利用者の連続クリックと同じ順に処理する
        await useCases.openSavedUrl({
          origin: 'click',
          settings: openSettings,
          urlRecordId,
        })
      }
    },
  },
  {
    name: 'すべて開く',
    remove: async ({ useCases }) =>
      useCases.openAllSavedUrls({
        mode: 'backgroundTabs',
        removeTabAfterOpen: true,
        urls: [SITE_URL, PLAIN_URL],
      }),
  },
  {
    name: '1件削除',
    remove: async ({ useCases }) => {
      await useCases.deleteSavedUrl({ tabGroupId: 'site', url: SITE_URL })
      await useCases.deleteSavedUrl({ tabGroupId: 'plain', url: PLAIN_URL })
    },
  },
  {
    name: 'サイト内の複数削除',
    remove: async ({ useCases }) => {
      await useCases.deleteSavedUrls({ tabGroupId: 'site', urls: [SITE_URL] })
      await useCases.deleteSavedUrls({ tabGroupId: 'plain', urls: [PLAIN_URL] })
    },
  },
  {
    name: '選択削除',
    remove: async ({ useCases }) =>
      useCases.deleteSelectedSavedUrls({
        targets: [
          { tabGroupId: 'site', urls: [SITE_URL] },
          { tabGroupId: 'plain', urls: [PLAIN_URL] },
        ],
      }),
  },
  {
    name: 'サイトごと削除',
    remove: async ({ useCases }) => {
      await useCases.deleteTabGroup({ tabGroupId: 'site' })
      await useCases.deleteTabGroup({ tabGroupId: 'plain' })
      await removeFromProjects(useCases)
    },
  },
  {
    name: '複数サイトの一括削除',
    remove: async ({ useCases }) => {
      await useCases.deleteTabGroups({ tabGroupIds: ['site', 'plain'] })
      await removeFromProjects(useCases)
    },
  },
  {
    name: '画面からのサイト削除',
    remove: async ({ useCases }) => {
      await useCases.deleteSite({ tabGroupId: 'site' })
      await useCases.deleteSite({ tabGroupId: 'plain' })
    },
  },
  {
    name: '画面からの複数サイトの一括削除',
    remove: async ({ useCases }) =>
      useCases.deleteSites({ tabGroupIds: ['site', 'plain'] }),
  },
  {
    name: 'プロジェクト表示からの削除',
    remove: async ({ useCases }) =>
      useCases.removeUrlsFromCustomProject({
        projectId: 'project',
        urls: [SITE_URL, PLAIN_URL],
      }),
  },
  {
    name: 'background の URL 指定削除',
    remove: async ({ background }) => {
      await background.removeUrl(SITE_URL)
      await background.removeUrl(PLAIN_URL)
    },
  },
  {
    name: 'background の ID 指定削除',
    remove: async ({ background }) =>
      background.removeUrlIds(['site-url', 'plain-url']),
  },
]

describe('サイトの最後の保存 URL を外したときの設定 (#1347, #1362)', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      storage: {
        local: { get: vi.fn(async () => ({})), remove: vi.fn(), set: vi.fn() },
      },
      tabs: {
        create: vi.fn(async ({ url }: { readonly url: string }) => ({ url })),
      },
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(removalPaths)(
    '$name: 設定のあるサイトだけ記録を残し、保存し直すと以前の設定で分類する',
    async ({ remove }) => {
      const fixture = await createFixture()
      try {
        const before = await fixture.readSavedTabs()

        await remove(fixture)

        const emptied = await fixture.readSavedTabs()
        expect(emptied.urls).toEqual([])
        expect(emptied.memberships).toEqual([])
        expect(emptied.categories).toEqual(before.categories)
        expect(
          emptied.collections
            .filter(({ definition }) => definition.type === 'domain')
            .map(({ groupId, id }) => ({ groupId, id })),
        ).toEqual([{ groupId: 'work', id: 'site' }])

        await fixture.background.saveTabs([
          { title: 'Docs again', url: 'https://site.example/again' },
        ])

        const resaved = await fixture.readSavedTabs()
        const savedUrlId = resaved.urls[0]?.id
        expect(
          resaved.memberships.filter(
            ({ collectionId }) => collectionId === 'site',
          ),
        ).toMatchObject([{ categoryId: 'site:docs', urlId: savedUrlId }])
        const page = await fixture.useCases.getSavedTabsPageData()
        expect(page.parentCategories).toMatchObject([
          { collections: [{ domain: 'site.example', id: 'site' }], id: 'work' },
        ])
      } finally {
        fixture.manager.close()
      }
    },
  )

  it.each(removalPaths.slice(0, 9))(
    '$name: 直前の状態を Undo で戻せる',
    async ({ remove }) => {
      const fixture = await createFixture()
      try {
        const before = await fixture.readSavedTabs()
        const snapshot = await fixture.useCases.buildSavedTabsSnapshot({})

        await remove(fixture)
        await fixture.useCases.restoreOpenedUrlsSnapshot({ snapshot })

        const restored = await fixture.readSavedTabs()
        expect(restored.categories).toEqual(before.categories)
        expect(restored.memberships).toEqual(before.memberships)
        expect(restored.urls).toEqual(before.urls)
        expect(
          restored.collections.map(({ definition, groupId, id }) => ({
            definition,
            groupId,
            id,
          })),
        ).toEqual(
          before.collections.map(({ definition, groupId, id }) => ({
            definition,
            groupId,
            id,
          })),
        )
      } finally {
        fixture.manager.close()
      }
    },
  )

  it('設定のあるサイトの最後の URL を削除すると、結果はサイトの記録を削除済みと報告しない', async () => {
    const fixture = await createFixture()
    try {
      await expect(
        fixture.useCases.deleteSavedUrl({ tabGroupId: 'site', url: SITE_URL }),
      ).resolves.toMatchObject({
        removedTabGroupId: null,
        removedUrlRecordId: 'site-url',
        snapshot: { savedTabs: [{ id: 'site' }] },
      })
      await expect(
        fixture.useCases.deleteSavedUrls({
          tabGroupId: 'plain',
          urls: [PLAIN_URL],
        }),
      ).resolves.toMatchObject({
        removedTabGroupIds: ['plain'],
        removedUrlRecordIds: ['plain-url'],
        snapshot: { savedTabs: [{ id: 'plain' }] },
      })
    } finally {
      fixture.manager.close()
    }
  })

  it('サイトごと削除した結果は、設定を残したサイトの記録を削除済みと報告しない (#1362)', async () => {
    const fixture = await createFixture()
    try {
      await expect(
        fixture.useCases.deleteTabGroup({ tabGroupId: 'site' }),
      ).resolves.toMatchObject({
        removedTabGroupId: null,
        snapshot: { savedTabs: [{ id: 'site' }] },
      })
      await expect(
        fixture.useCases.deleteTabGroups({ tabGroupIds: ['site', 'plain'] }),
      ).resolves.toMatchObject({
        removedTabGroupIds: ['plain'],
        snapshot: { savedTabs: [{ id: 'site' }, { id: 'plain' }] },
      })
    } finally {
      fixture.manager.close()
    }
  })

  it('画面からのサイト削除は、対象がすでになければ何も変更しない (#1274)', async () => {
    const fixture = await createFixture()
    try {
      const before = await fixture.readSavedTabs()

      await expect(
        fixture.useCases.deleteSite({ tabGroupId: 'missing' }),
      ).resolves.toBeNull()
      await expect(
        fixture.useCases.deleteSites({ tabGroupIds: ['missing'] }),
      ).resolves.toBeNull()

      expect(await fixture.readSavedTabs()).toEqual(before)
    } finally {
      fixture.manager.close()
    }
  })
})
