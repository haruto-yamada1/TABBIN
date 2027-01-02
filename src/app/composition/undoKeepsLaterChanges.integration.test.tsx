import { act, cleanup, renderHook } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, assert, describe, expect, it, vi } from 'vitest'

import { savedTabsDefaultUserSettings } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDefaultsDto'
import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import { createSavedTabsPresentationPortsStub } from '@/contexts/saved-tabs/application/testing/SavedTabsPresentationStubs'
import { checkPersistenceIntegrity } from '@/contexts/saved-tabs/domain/services/PersistenceIntegrityChecker'
import {
  createIndexedDbSavedTabsUseCases,
  createNativeIndexedDbSavedTabsRuntime,
} from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import { useSelectedSavedTabsDeletion } from '@/contexts/saved-tabs/presentation/app/handlers/useSelectedSavedTabsDeletion'
import { useTabGroupDeletionHandlers } from '@/contexts/saved-tabs/presentation/app/handlers/useTabGroupDeletionHandlers'
import { useTabOpeningHandlers } from '@/contexts/saved-tabs/presentation/app/handlers/useTabOpeningHandlers'
import { showCustomProjectDeleteUndoToast } from '@/contexts/saved-tabs/presentation/services/savedTabsUndoNotificationService'

import { createBackgroundSavedTabsIndexedDbDataPlane } from './backgroundSavedTabsIndexedDbDataPlane'

type UndoToastOptions = {
  readonly action: { readonly onClick: () => Promise<void> }
}
const notifications = vi.hoisted(() => ({
  error: vi.fn(),
  info: vi.fn<(message: string, options: UndoToastOptions) => string>(),
  success: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: notifications }))

const SITE = 'site.example'
const first = { title: 'First', url: `https://${SITE}/first` }
const second = { title: 'Second', url: `https://${SITE}/second` }
const later = { title: 'Later', url: `https://${SITE}/later` }
const other = { title: 'Other', url: 'https://other.example/' }

const managers: IndexedDbConnectionManager[] = []

afterEach(() => {
  cleanup()
  for (const manager of managers.splice(0)) {
    manager.close()
  }
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

/** 画面のハンドラーを、実際の use case と IndexedDB 実装につなぐ。 */
const createFixture = async () => {
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: vi.fn(async () => ({})), remove: vi.fn(), set: vi.fn() },
    },
    tabs: { create: vi.fn(async ({ url }: { url: string }) => ({ url })) },
  })
  const options = {
    connectionManager: new IndexedDbConnectionManager({
      databaseName: 'undo-keeps-later-changes',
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
    idGenerator: () => `id-${String(++id)}`,
    now: () => ++now,
    readExpiredUrls: async () => reader.readExpiredUrls(),
    readSnapshot: async () => reader.readVerifiedSavedTabsSnapshot(),
    session: createNativeIndexedDbSavedTabsRuntime(options).session,
  })
  const useCases = createIndexedDbSavedTabsUseCases(options)
  const common = {
    categories: [],
    refreshTabGroupsWithUrls: vi.fn(async () => []),
    savedTabsUseCases: useCases,
    setCategories: vi.fn(),
    setCustomProjects: vi.fn(),
    t: (key: string) => key,
  }
  const { result } = renderHook(() => ({
    deletion: useTabGroupDeletionHandlers({
      ...common,
      isUncategorizedReorderMode: false,
      setTempUncategorizedOrder: vi.fn(),
    }),
    opening: useTabOpeningHandlers({
      ...common,
      deps: createSavedTabsPresentationPortsStub(),
      settings: { ...savedTabsDefaultUserSettings, removeTabAfterOpen: true },
    }),
    selection: useSelectedSavedTabsDeletion(common),
  }))
  const read = async () =>
    (await reader.readVerifiedSavedTabsSnapshot()).savedTabs
  const listed = async () => {
    const { parentCategories, tabGroups } =
      await useCases.getSavedTabsPageData()
    return {
      categories: parentCategories.map(({ collections, name }) => ({
        domains: collections.map(({ domain }) => domain),
        name,
      })),
      sites: Object.fromEntries(
        tabGroups.map(({ collection, resolvedUrls }) => [
          collection.definition.domain,
          (resolvedUrls ?? []).map(({ title }) => title).toSorted(),
        ]),
      ),
    }
  }
  const siteId = async (domain = SITE) => {
    const site = (await read()).collections.find(
      ({ definition }) =>
        definition.type === 'domain' && definition.domain === domain,
    )
    assert.isDefined(site)
    return site.id
  }
  /** 取り込んだ記録のように、`url` の表記だけを `normalizedUrl` と違うものにする。 */
  const spellStoredUrl = async (normalizedUrl: string, url: string) => {
    const record = (await read()).urls.find(
      (candidate) => candidate.normalizedUrl === normalizedUrl,
    )
    assert.isDefined(record)
    await new IndexedDbPersistenceUnitOfWork(
      options.connectionManager,
      options.operationGate,
    ).commit({ urls: { put: [{ ...record, url }] } })
    return record.id
  }
  return {
    background,
    common,
    handlers: result.current,
    spellStoredUrl,
    listed,
    read,
    siteId,
    /** `index` 番目の削除通知の「元に戻す」を押す。 */
    undo: async (index = 0) => {
      const notification = notifications.info.mock.calls[index]
      assert.isDefined(notification)
      await act(async () => notification[1].action.onClick())
      expect(notifications.error).not.toHaveBeenCalled()
      expect(notifications.success).toHaveBeenCalled()
      expect(checkPersistenceIntegrity(await read()).issues).toEqual([])
    },
    useCases,
  }
}

type Fixture = Awaited<ReturnType<typeof createFixture>>

const addSiteSettings = async ({ siteId, useCases }: Fixture) => {
  const id = await siteId()
  await useCases.setCategoryKeywords({
    categoryName: 'Docs',
    keywords: ['first'],
    tabGroupId: id,
  })
  await useCases.createParentCategory({ name: 'Work' })
  const [work] = (await useCases.getSavedTabsPageData()).parentCategories
  assert.isDefined(work)
  await useCases.assignDomainToCategory({ categoryId: work.id, domainId: id })
}

/** 分析画面と同じく、削除前の snapshot を控えてから background で削除する。 */
const deleteFromAnalytics = async (
  { background, read }: Fixture,
  urls: readonly string[],
) => {
  const snapshot = await background.readUndoSnapshot()
  await background.removeUrlIds(
    snapshot.savedTabs.urls
      .filter(({ url }) => urls.includes(url))
      .map(({ id }) => id),
  )
  return async () => {
    await background.restoreDeletedUrls(snapshot, urls)
    expect(checkPersistenceIntegrity(await read()).issues).toEqual([])
  }
}

describe('削除後の変更を残して元に戻す (#1273)', () => {
  it('URL を削除したあと同じサイトに保存した URL が、元に戻しても残る', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second])
    await fixture.handlers.deletion.handleDeleteUrl(
      await fixture.siteId(),
      first.url,
    )
    await fixture.background.saveTabs([later])

    await fixture.undo()

    expect((await fixture.listed()).sites).toEqual({
      [SITE]: ['First', 'Later', 'Second'],
    })
  })

  it('URL を削除したあとに作った親カテゴリと所属が、元に戻しても残る', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second])
    await fixture.handlers.deletion.handleDeleteUrl(
      await fixture.siteId(),
      first.url,
    )
    await fixture.useCases.createParentCategory({ name: 'Work' })
    const [work] = (await fixture.useCases.getSavedTabsPageData())
      .parentCategories
    assert.isDefined(work)
    await fixture.useCases.assignDomainToCategory({
      categoryId: work.id,
      domainId: await fixture.siteId(),
    })

    await fixture.undo()

    expect(await fixture.listed()).toEqual({
      categories: [{ domains: [SITE], name: 'Work' }],
      sites: { [SITE]: ['First', 'Second'] },
    })
  })

  it('サイトを削除したあと同じサイトに保存しても、元に戻せて両方の URL が残る', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second])
    await fixture.handlers.deletion.handleDeleteGroup(await fixture.siteId())
    await fixture.background.saveTabs([later])

    await fixture.undo()

    expect((await fixture.listed()).sites).toEqual({
      [SITE]: ['First', 'Later', 'Second'],
    })
  })

  it('設定のあるサイトの最後の URL を削除したあとに保存した URL が、元に戻しても残る (#1347)', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first])
    await addSiteSettings(fixture)
    await fixture.handlers.deletion.handleDeleteUrl(
      await fixture.siteId(),
      first.url,
    )
    await fixture.background.saveTabs([later])

    await fixture.undo()

    expect(await fixture.listed()).toEqual({
      categories: [{ domains: [SITE], name: 'Work' }],
      sites: { [SITE]: ['First', 'Later'] },
    })
    const { categories, memberships, urls } = await fixture.read()
    const restored = urls.find(({ url }) => url === first.url)
    expect(
      memberships.find(
        ({ categoryId, urlId }) =>
          urlId === restored?.id && categoryId !== undefined,
      )?.categoryId,
    ).toBe(categories[0]?.id)
  })

  it('設定のあるサイトを削除したあとに保存し直しても、設定と両方の URL が残る', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first])
    await addSiteSettings(fixture)
    await fixture.handlers.deletion.handleDeleteGroup(await fixture.siteId())
    await fixture.background.saveTabs([later])
    const currentId = await fixture.siteId()

    await fixture.undo()

    expect(await fixture.siteId()).toBe(currentId)
    expect(await fixture.listed()).toEqual({
      categories: [{ domains: [SITE], name: 'Work' }],
      sites: { [SITE]: ['First', 'Later'] },
    })
    expect((await fixture.read()).categories).toMatchObject([
      { collectionId: currentId, keywords: ['first'], name: 'Docs' },
    ])
    // 画面にも、削除後の変更を含む全件を渡す。
    expect(fixture.common.setCategories).toHaveBeenLastCalledWith([
      expect.objectContaining({
        collections: [{ domain: SITE, id: currentId }],
        name: 'Work',
      }),
    ])
    expect(fixture.common.refreshTabGroupsWithUrls).toHaveBeenLastCalledWith([
      expect.objectContaining({
        memberships: [expect.anything(), expect.anything()],
      }),
    ])
  })

  it.each(['handleDeleteGroup', 'handleDeleteGroups'] as const)(
    '%s でサイトごと削除しても設定が残り、保存し直した URL を以前の設定で分類する (#1362)',
    async (handler) => {
      const fixture = await createFixture()
      await fixture.background.saveTabs([first, other])
      await addSiteSettings(fixture)
      const id = await fixture.siteId()
      const otherId = await fixture.siteId('other.example')
      const before = await fixture.read()

      const { deletion } = fixture.handlers
      if (handler === 'handleDeleteGroup') {
        await deletion.handleDeleteGroup(id)
        await deletion.handleDeleteGroup(otherId)
      } else {
        await deletion.handleDeleteGroups([id, otherId])
      }

      const deleted = await fixture.read()
      expect(deleted.urls).toEqual([])
      expect(deleted.categories).toEqual(before.categories)
      // 設定のないサイトは、これまでどおり記録ごと消える。
      expect(await fixture.listed()).toEqual({
        categories: [{ domains: [SITE], name: 'Work' }],
        sites: { [SITE]: [] },
      })

      await fixture.background.saveTabs([{ ...later, title: 'first again' }])

      const { categories, memberships } = await fixture.read()
      expect(
        memberships.filter(({ collectionId }) => collectionId === id),
      ).toMatchObject([{ categoryId: categories[0]?.id }])
      expect(await fixture.listed()).toEqual({
        categories: [{ domains: [SITE], name: 'Work' }],
        sites: { [SITE]: ['first again'] },
      })
    },
  )

  it('サイトごと削除して何も変えていなければ、元に戻すと削除前と同じ内容に戻る (#1362)', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second, other])
    await addSiteSettings(fixture)
    const before = await overview(fixture)
    const { memberships } = await fixture.read()
    await fixture.handlers.deletion.handleDeleteGroups([
      await fixture.siteId(),
      await fixture.siteId('other.example'),
    ])

    await fixture.undo()

    expect(await overview(fixture)).toEqual(before)
    expect((await fixture.read()).memberships).toEqual(
      expect.arrayContaining([...memberships]),
    )
  })

  it('サイトごと削除したあとに消した子カテゴリと親カテゴリの所属は、元に戻しても復活しない (#1362)', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first])
    await addSiteSettings(fixture)
    const id = await fixture.siteId()
    const [work] = (await fixture.read()).groups
    assert.isDefined(work)
    await fixture.handlers.deletion.handleDeleteGroup(id)
    await fixture.background.saveTabs([later])
    await fixture.useCases.removeSubCategoryFromTabGroups({
      categoryName: 'Docs',
      groupId: id,
    })
    await fixture.useCases.removeDomainFromParentCategory({
      categoryId: work.id,
      domainId: id,
      domainName: SITE,
    })

    await fixture.undo()

    expect((await fixture.read()).categories).toEqual([])
    expect(await fixture.listed()).toEqual({
      categories: [{ domains: [], name: 'Work' }],
      sites: { [SITE]: ['First', 'Later'] },
    })
  })

  it('続けて2件を削除して1件目だけ元に戻すと、2件目は削除されたまま残る', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second, later])
    const id = await fixture.siteId()
    await fixture.handlers.deletion.handleDeleteUrl(id, first.url)
    await fixture.handlers.deletion.handleDeleteUrls(id, [second.url])

    await fixture.undo(0)
    expect((await fixture.listed()).sites).toEqual({
      [SITE]: ['First', 'Later'],
    })

    await fixture.undo(1)
    expect((await fixture.listed()).sites).toEqual({
      [SITE]: ['First', 'Later', 'Second'],
    })
  })

  it('URL の削除後にサイトごと削除していれば、元に戻した URL だけが戻る', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second])
    await addSiteSettings(fixture)
    const id = await fixture.siteId()
    await fixture.handlers.deletion.handleDeleteUrl(id, first.url)
    await fixture.handlers.deletion.handleDeleteGroups([id])

    await fixture.undo(0)
    expect(await fixture.listed()).toEqual({
      // サイトごと削除しても、親カテゴリへの所属は残る (#1362)。
      categories: [{ domains: [SITE], name: 'Work' }],
      sites: { [SITE]: ['First'] },
    })
  })

  it('削除後に消した親カテゴリとプロジェクトは、元に戻しても復活しない', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first])
    await addSiteSettings(fixture)
    await fixture.useCases.createCustomProject({ name: 'Reading' })
    const reading = (await fixture.read()).collections.find(
      ({ name }) => name === 'Reading',
    )
    const [work] = (await fixture.read()).groups
    assert.isDefined(reading)
    assert.isDefined(work)
    await fixture.useCases.moveUrlBetweenCustomProjects({
      sourceProjectId: 'custom-uncategorized',
      targetProjectId: reading.id,
      url: first.url,
    })
    await fixture.handlers.deletion.handleDeleteGroup(await fixture.siteId())
    await fixture.useCases.deleteParentCategory({ categoryId: work.id })
    await fixture.useCases.deleteCustomProject({ projectId: reading.id })

    await fixture.undo()

    expect(await fixture.listed()).toEqual({
      categories: [],
      sites: { [SITE]: ['First'] },
    })
    const { collections, memberships } = await fixture.read()
    expect(collections.map(({ id }) => id)).not.toContain(reading.id)
    expect(memberships.map(({ collectionId }) => collectionId)).toContain(
      'custom-uncategorized',
    )
  })

  it('削除後に変えた題名・お気に入り・プロジェクトの名前と順序が、元に戻しても残る', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second])
    await fixture.useCases.createCustomProject({ name: 'Reading' })
    await fixture.handlers.deletion.handleDeleteUrl(
      await fixture.siteId(),
      first.url,
    )
    await fixture.background.saveTabs([{ ...second, title: 'Renamed' }])
    await fixture.useCases.setSavedUrlFavorite({
      isFavorite: true,
      url: second.url,
    })
    const order = await fixture.useCases.getCustomProjectOrder()
    await fixture.useCases.saveCustomProjectOrder({
      newOrder: order.toReversed(),
    })
    const before = await fixture.read()

    await fixture.undo()

    const after = await fixture.read()
    expect(after.collections).toEqual(before.collections)
    expect(after.urls).toEqual(expect.arrayContaining([...before.urls]))
    expect(after.memberships).toEqual(
      expect.arrayContaining([...before.memberships]),
    )
    expect(after.urls).toHaveLength(2)
  })

  it('選択削除と、開いたあとの削除でも、削除後に保存した URL が残る', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second, other])
    await fixture.handlers.selection([
      { groupId: await fixture.siteId(), title: '', url: first.url },
    ])
    const secondRecord = (await fixture.read()).urls.find(
      ({ url }) => url === second.url,
    )
    assert.isDefined(secondRecord)
    await act(async () =>
      fixture.handlers.opening.handleOpenSavedTab(secondRecord.id),
    )
    await act(async () => fixture.handlers.opening.handleOpenAllTabs([other]))
    await fixture.background.saveTabs([later])

    await fixture.undo(0)
    expect((await fixture.listed()).sites).toEqual({
      [SITE]: ['First', 'Later'],
    })
    await fixture.undo(1)
    await fixture.undo(2)
    expect((await fixture.listed()).sites).toEqual({
      'other.example': ['Other'],
      [SITE]: ['First', 'Later', 'Second'],
    })
  })

  it('検索中に複数サイトをまとめて削除しても、1回の「元に戻す」で全件が戻り、削除後の変更も残る (#1277)', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second, other])
    await addSiteSettings(fixture)
    await fixture.handlers.deletion.handleDeleteVisibleUrls([
      { domain: SITE, id: await fixture.siteId(), urls: [first, second] },
      {
        domain: 'other.example',
        id: await fixture.siteId('other.example'),
        urls: [other],
      },
    ])
    expect(notifications.info).toHaveBeenCalledOnce()
    expect((await fixture.listed()).sites).toEqual({ [SITE]: [] })
    await fixture.background.saveTabs([later])

    await fixture.undo()

    expect(await fixture.listed()).toEqual({
      categories: [{ domains: [SITE], name: 'Work' }],
      sites: {
        'other.example': ['Other'],
        [SITE]: ['First', 'Later', 'Second'],
      },
    })
  })

  it.each([false, true])(
    'プロジェクト表示からの削除でも、削除後の変更が残る (サイトの設定: %s)',
    async (hasSettings) => {
      const fixture = await createFixture()
      await fixture.background.saveTabs([first])
      if (hasSettings) {
        await addSiteSettings(fixture)
      }
      const target = { projectId: 'custom-uncategorized', url: first.url }
      const { customProjects = [], ...snapshot } =
        await fixture.useCases.getCustomProjectUndoSnapshot({
          includeSavedUrls: true,
          targets: [{ projectId: target.projectId, urls: [first.url] }],
        })
      await fixture.useCases.removeUrlFromCustomProject(target)
      await fixture.background.saveTabs([later])
      await fixture.useCases.createParentCategory({ name: 'Created later' })

      await fixture.useCases.restoreCustomProjectsSnapshot({
        payload: { ...snapshot, customProjects },
      })

      expect(await fixture.listed()).toEqual({
        categories: [
          ...(hasSettings ? [{ domains: [SITE], name: 'Work' }] : []),
          { domains: [], name: 'Created later' },
        ],
        sites: { [SITE]: ['First', 'Later'] },
      })
      expect(checkPersistenceIntegrity(await fixture.read()).issues).toEqual([])
    },
  )

  it('分析画面の Undo でも、削除後に保存した URL と作った親カテゴリが残る', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second])
    const undo = await deleteFromAnalytics(fixture, [first.url])
    await fixture.background.saveTabs([later])
    await fixture.useCases.createParentCategory({ name: 'Work' })
    const before = await fixture.read()

    await undo()

    expect(await fixture.listed()).toEqual({
      categories: [{ domains: [], name: 'Work' }],
      sites: { [SITE]: ['First', 'Later', 'Second'] },
    })
    const after = await fixture.read()
    expect(after.groups).toEqual(before.groups)
    expect(after.collections).toEqual(before.collections)
  })

  it('分析画面でサイトの URL をすべて削除し、同じサイトに保存してから元に戻せる', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second])
    const undo = await deleteFromAnalytics(fixture, [first.url, second.url])
    await fixture.background.saveTabs([later])

    await undo()

    expect((await fixture.listed()).sites).toEqual({
      [SITE]: ['First', 'Later', 'Second'],
    })
  })

  it('分析画面で、設定のあるサイトの最後の URL を削除したあとの保存も残る (#1347)', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first])
    await addSiteSettings(fixture)
    const undo = await deleteFromAnalytics(fixture, [first.url])
    await fixture.background.saveTabs([later])

    await undo()

    expect(await fixture.listed()).toEqual({
      categories: [{ domains: [SITE], name: 'Work' }],
      sites: { [SITE]: ['First', 'Later'] },
    })
  })

  it('何も変えていなければ、分析画面の Undo で削除前と同じ状態に戻る', async () => {
    const fixture = await createFixture()
    await fixture.background.saveTabs([first, second, other])
    await addSiteSettings(fixture)
    const before = await fixture.read()
    const undo = await deleteFromAnalytics(fixture, [first.url, other.url])

    await undo()

    expect(await fixture.read()).toEqual(before)
  })
})

const UNCATEGORIZED = 'custom-uncategorized'

const projectId = async ({ read }: Fixture, name: string) => {
  const project = (await read()).collections.find(
    ({ definition, name: current }) =>
      definition.type === 'custom' && current === name,
  )
  assert.isDefined(project)
  return project.id
}

/** 削除する URL を Reading へ、残す URL を Archive へ入れる。空の Temp も作る。 */
const createProjects = async (fixture: Fixture) => {
  const { background, useCases } = fixture
  await background.saveTabs([first, second])
  for (const name of ['Reading', 'Archive', 'Temp']) {
    // 作成順を固定するため直列に実行する。
    // eslint-disable-next-line eslint/no-await-in-loop
    await useCases.createCustomProject({ name })
  }
  const readingId = await projectId(fixture, 'Reading')
  await useCases.addCategoryToCustomProject({
    categoryName: 'Later reading',
    projectId: readingId,
  })
  await useCases.moveUrlBetweenCustomProjects({
    sourceProjectId: UNCATEGORIZED,
    targetProjectId: readingId,
    url: first.url,
  })
  await useCases.setCustomProjectUrlCategory({
    category: 'Later reading',
    projectId: readingId,
    url: first.url,
  })
  await useCases.moveUrlBetweenCustomProjects({
    sourceProjectId: UNCATEGORIZED,
    targetProjectId: await projectId(fixture, 'Archive'),
    url: second.url,
  })
}

/** それぞれの画面と同じ手順で First を削除し、「元に戻す」の通知を出す。 */
const deleteFirst = {
  ドメイン表示: async ({ handlers, siteId }: Fixture) =>
    handlers.deletion.handleDeleteUrl(await siteId(), first.url),
  プロジェクト表示: async (fixture: Fixture) => {
    const { common, useCases } = fixture
    const target = {
      projectId: await projectId(fixture, 'Reading'),
      urls: [first.url],
    }
    const snapshot = await useCases.getCustomProjectUndoSnapshot({
      includeSavedUrls: true,
      targets: [target],
    })
    await useCases.removeUrlsFromCustomProject(target)
    showCustomProjectDeleteUndoToast({
      count: 1,
      getCustomProjectRawsQuery: useCases.getCustomProjectRaws,
      restoreCustomProjectsSnapshotUseCase:
        useCases.restoreCustomProjectsSnapshot,
      setCustomProjects: common.setCustomProjects,
      snapshot,
      t: common.t,
    })
  },
}

/** 利用者に見える内容を、ID を使わずにまとめる。並びは保存順のまま。 */
const overview = async ({ listed, read }: Fixture) => {
  const { categories, collections, memberships, urls } = await read()
  const titleOf = new Map(urls.map(({ id, title }) => [id, title]))
  return {
    ...(await listed()),
    projects: collections
      .filter(({ definition }) => definition.type === 'custom')
      .toSorted((left, right) => left.sortOrder - right.sortOrder)
      .map(({ id, name }) => ({
        categories: categories
          .filter(({ collectionId }) => collectionId === id)
          .map((category) => category.name),
        name,
        urls: memberships
          .filter(({ collectionId }) => collectionId === id)
          .toSorted((left, right) => left.sortOrder - right.sortOrder)
          .map(({ categoryId, urlId }) => ({
            category: categories.find((category) => category.id === categoryId)
              ?.name,
            title: titleOf.get(urlId),
          })),
      })),
  }
}

const project = (
  name: string,
  urls: readonly string[] = [],
  category?: string,
) => ({
  categories: category === undefined ? [] : [category],
  name,
  urls: urls.map((title) => ({ category, title })),
})
const both = { [SITE]: ['First', 'Second'] }
const reading = project('Reading', ['First'], 'Later reading')
const archive = project('Archive', ['Second'])

type Scenario = {
  readonly change: (fixture: Fixture) => Promise<unknown>
  readonly expected: Awaited<ReturnType<typeof overview>>
  readonly name: string
  readonly prepare?: (fixture: Fixture) => Promise<unknown>
}

const scenarios: readonly Scenario[] = [
  {
    change: async () => {},
    expected: {
      categories: [],
      projects: [project('未分類'), reading, archive, project('Temp')],
      sites: both,
    },
    name: '何も変えていなければ、削除前と同じ内容に戻る',
  },
  {
    change: async (fixture) => {
      const { useCases } = fixture
      await useCases.createCustomProject({ name: 'New' })
      await useCases.updateCustomProjectName({
        newName: 'Renamed',
        projectId: await projectId(fixture, 'Archive'),
      })
      await useCases.deleteCustomProject({
        projectId: await projectId(fixture, 'Temp'),
      })
    },
    expected: {
      categories: [],
      projects: [
        project('未分類'),
        reading,
        project('Renamed', ['Second']),
        project('New'),
      ],
      sites: both,
    },
    name: '別のプロジェクトの作成・改名・削除が残る',
  },
  {
    change: async (fixture) =>
      fixture.useCases.deleteCustomProject({
        projectId: await projectId(fixture, 'Reading'),
      }),
    expected: {
      categories: [],
      projects: [project('未分類', ['First']), archive, project('Temp')],
      sites: both,
    },
    name: '元のプロジェクトを消していれば復活させず、URL を未分類へ戻す',
  },
  {
    change: async (fixture) => {
      const { useCases } = fixture
      const id = await projectId(fixture, 'Reading')
      await useCases.updateCustomProjectName({
        newName: 'Renamed',
        projectId: id,
      })
      await useCases.removeCategoryFromCustomProject({
        categoryName: 'Later reading',
        projectId: id,
      })
    },
    expected: {
      categories: [],
      projects: [
        project('未分類'),
        project('Renamed', ['First']),
        archive,
        project('Temp'),
      ],
      sites: both,
    },
    name: '元のプロジェクトの改名が残り、消した分類は復活しない',
  },
  {
    change: async ({ read, useCases }) => {
      const [work] = (await read()).groups
      assert.isDefined(work)
      await useCases.deleteParentCategory({ categoryId: work.id })
      await useCases.createParentCategory({ name: 'Created later' })
    },
    expected: {
      categories: [{ domains: [], name: 'Created later' }],
      projects: [project('未分類'), reading, archive, project('Temp')],
      sites: both,
    },
    name: '消した親カテゴリは復活せず、作った親カテゴリが残る',
    prepare: addSiteSettings,
  },
  {
    change: async ({ useCases }) =>
      useCases.saveCustomProjectOrder({
        newOrder: (await useCases.getCustomProjectOrder()).toReversed(),
      }),
    expected: {
      categories: [],
      projects: [project('Temp'), archive, reading, project('未分類')],
      sites: both,
    },
    name: 'プロジェクトの並べ替えが残る',
  },
  {
    change: async ({ background, siteId, useCases }) => {
      await background.saveTabs([later])
      await useCases.deleteSavedUrl({
        tabGroupId: await siteId(),
        url: second.url,
      })
    },
    expected: {
      categories: [],
      projects: [
        project('未分類', ['Later']),
        reading,
        project('Archive'),
        project('Temp'),
      ],
      sites: { [SITE]: ['First', 'Later'] },
    },
    name: '保存した別の URL が残り、続けて削除した別の URL は復活しない',
  },
  {
    change: async ({ background }) =>
      background.saveTabs([{ ...first, title: 'Saved again' }]),
    expected: {
      categories: [],
      projects: [
        project('未分類'),
        project('Reading', ['Saved again'], 'Later reading'),
        archive,
        project('Temp'),
      ],
      sites: { [SITE]: ['Saved again', 'Second'] },
    },
    name: '保存し直した URL は今の記録を残し、自動で付いた未分類から外す',
  },
]

describe('ドメイン表示とプロジェクト表示で「元に戻す」の規則が同じ (#1359)', () => {
  describe.each(Object.entries(deleteFirst))('%s', (_view, deleteUrl) => {
    it.each(scenarios)('$name', async ({ change, expected, prepare }) => {
      const fixture = await createFixture()
      await createProjects(fixture)
      await prepare?.(fixture)
      await deleteUrl(fixture)
      await change(fixture)

      await fixture.undo()

      expect(await overview(fixture)).toEqual(expected)
    })
  })
})

const imported = `https://${SITE.toUpperCase()}/first`

/** それぞれの画面と同じ手順で、`url` の URL を削除する。 */
const deleteByView = {
  ドメイン表示: async ({ handlers, siteId }: Fixture, url: string) =>
    handlers.deletion.handleDeleteUrl(await siteId(), url),
  プロジェクト表示: async (
    { common, useCases }: Fixture,
    url: string,
  ): Promise<void> => {
    const target = { projectId: UNCATEGORIZED, urls: [url] }
    const snapshot = await useCases.getCustomProjectUndoSnapshot({
      includeSavedUrls: true,
      targets: [target],
    })
    await useCases.removeUrlsFromCustomProject(target)
    showCustomProjectDeleteUndoToast({
      count: 1,
      getCustomProjectRawsQuery: useCases.getCustomProjectRaws,
      restoreCustomProjectsSnapshotUseCase:
        useCases.restoreCustomProjectsSnapshot,
      setCustomProjects: common.setCustomProjects,
      snapshot,
      t: common.t,
    })
  },
}

describe('url と normalizedUrl が違う記録を取り込み直してから元に戻す (#1268)', () => {
  describe.each(Object.entries(deleteByView))('%s', (_view, deleteUrl) => {
    it.each([
      { after: imported, before: imported, name: '同じ表記で取り込み直す' },
      { after: imported, before: first.url, name: '違う表記で取り込む' },
    ])('$name と、URL を増やさず今の記録へ戻す', async ({ after, before }) => {
      const fixture = await createFixture()
      await fixture.background.saveTabs([first, second])
      await fixture.spellStoredUrl(first.url, before)
      await deleteUrl(fixture, before)
      await fixture.background.saveTabs([first])
      const currentId = await fixture.spellStoredUrl(first.url, after)

      await fixture.undo()

      const { urls } = await fixture.read()
      expect(
        urls.filter(({ normalizedUrl }) => normalizedUrl === first.url),
      ).toMatchObject([{ id: currentId, url: after }])
      expect(urls).toHaveLength(2)
    })
  })
})
