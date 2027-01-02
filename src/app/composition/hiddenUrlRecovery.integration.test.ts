import { IDBFactory } from 'fake-indexeddb'
import { afterEach, assert, describe, expect, it, vi } from 'vitest'

import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import type { PersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { checkPersistenceIntegrity } from '@/contexts/saved-tabs/domain/services/PersistenceIntegrityChecker'
import {
  createIndexedDbSavedTabsUseCases,
  createNativeIndexedDbSavedTabsRuntime,
} from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'

import { createBackgroundSavedTabsIndexedDbDataPlane } from './backgroundSavedTabsIndexedDbDataPlane'

const SITE = 'site.example'
const first = { title: 'First', url: `https://${SITE}/first` }
const later = { title: 'Later', url: `https://${SITE}/later` }
const other = { title: 'Other', url: 'https://other.example/' }

const managers: IndexedDbConnectionManager[] = []

afterEach(() => {
  for (const manager of managers.splice(0)) {
    manager.close()
  }
  vi.unstubAllGlobals()
})

const createFixture = async () => {
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: vi.fn(async () => ({})), remove: vi.fn(), set: vi.fn() },
    },
  })
  const options = {
    connectionManager: new IndexedDbConnectionManager({
      databaseName: 'hidden-url-recovery',
      indexedDb: new IDBFactory(),
    }),
    operationGate: createReadyPersistenceOperationGateStub(),
  }
  managers.push(options.connectionManager)
  const reader = new IndexedDbPersistenceSnapshotReader(
    options.connectionManager,
    options.operationGate,
  )
  const clock = { now: 0 }
  let id = 0
  const readSnapshot = vi.fn(async () => reader.readVerifiedSavedTabsSnapshot())
  const background = createBackgroundSavedTabsIndexedDbDataPlane({
    hasHiddenUrl: async () => reader.hasUrlWithoutMembership(),
    idGenerator: () => `id-${String(++id)}`,
    now: () => ++clock.now,
    readExpiredUrls: async () => reader.readExpiredUrls(),
    readSnapshot,
    session: createNativeIndexedDbSavedTabsRuntime(options).session,
    waitForHiddenUrls: async () => reader.waitForOrphanUrls(),
  })
  const useCases = createIndexedDbSavedTabsUseCases(options)
  const read = async () => reader.readVerifiedSavedTabsSnapshot()
  const edit = async (
    change: (savedTabs: PersistenceV2Snapshot) => PersistenceV2Snapshot,
  ) => {
    const { revision, savedTabs } = await read()
    await background.restoreUndoSnapshot({
      revision,
      savedTabs: change(savedTabs),
    })
  }
  return {
    background,
    clock,
    connectionManager: options.connectionManager,
    edit,
    /**
     * #1273 の修正前の「元に戻す」が残した状態を作る。修正前のコードでは、
     * 削除後に保存した URL のサイトとプロジェクトへの所属がどちらも消え、
     * URL の記録だけが残る。
     */
    hide: async (...urls: readonly string[]) =>
      edit((savedTabs) => {
        const ids = new Set(
          savedTabs.urls
            .filter(({ url }) => urls.includes(url))
            .map(({ id: urlId }) => urlId),
        )
        return {
          ...savedTabs,
          memberships: savedTabs.memberships.filter(
            ({ urlId }) => !ids.has(urlId),
          ),
        }
      }),
    listed: async () => {
      const { tabGroups } = await useCases.getSavedTabsPageData()
      return Object.fromEntries(
        tabGroups.map(({ collection, resolvedUrls }) => [
          collection.definition.domain,
          (resolvedUrls ?? []).map(({ title }) => title),
        ]),
      )
    },
    read,
    readSnapshot,
    relistAll: async () =>
      background.relistHiddenUrls(
        (await background.listHiddenUrls()).map(({ id: urlId }) => urlId),
      ),
    useCases,
  }
}

describe('一覧から見えなくなった URL を復旧する (#1361)', () => {
  it('隠れた URL を見つけ、利用者の操作でサイトとプロジェクトの両方へ戻す', async () => {
    const { background, hide, listed, read } = await createFixture()
    await background.saveTabs([first, later])
    await hide(later.url)
    const before = (await read()).savedTabs
    expect(await listed()).toEqual({ [SITE]: ['First'] })

    const hidden = await background.listHiddenUrls()

    expect(hidden).toEqual([{ id: expect.any(String), ...later }])
    // 調べるだけでは、何も書き換えない。
    expect((await read()).savedTabs).toEqual(before)

    await expect(
      background.relistHiddenUrls(hidden.map(({ id }) => id)),
    ).resolves.toBe(1)

    expect(await listed()).toEqual({ [SITE]: ['First', 'Later'] })
    await expect(background.listHiddenUrls()).resolves.toEqual([])
    const after = (await read()).savedTabs
    expect(checkPersistenceIntegrity(after).issues).toEqual([])
    expect(after.urls).toHaveLength(2)
    expect(
      after.memberships
        .filter(({ urlId }) => urlId === hidden[0]?.id)
        .map(({ collectionId }) => collectionId),
    ).toContain('custom-uncategorized')
    // 見えていた URL の記録と所属は変えない。
    expect(after.memberships).toEqual(
      expect.arrayContaining([...before.memberships]),
    )
    expect(after.urls).toContainEqual(
      before.urls.find(({ url }) => url === first.url),
    )
  })

  it('正常なデータでは何も見つけず、復旧を呼んでも書き込まない', async () => {
    const { background, read, readSnapshot, useCases } = await createFixture()
    await background.saveTabs([first, later, other])
    await useCases.createCustomProject({ name: 'Empty project' })
    await background.removeUrlIds(
      (await read()).savedTabs.urls
        .filter(({ url }) => url === other.url)
        .map(({ id }) => id),
    )
    const before = await read()

    await expect(background.listHiddenUrls()).resolves.toEqual([])
    // 隠れた URL がなければ、保存一覧全体は読まない。
    expect(readSnapshot).not.toHaveBeenCalled()
    await expect(
      background.relistHiddenUrls(before.savedTabs.urls.map(({ id }) => id)),
    ).resolves.toBe(0)

    expect(await read()).toEqual(before)
  })

  it('一覧の画面では、画面の読み取りだけで調べ、読み取りを増やさない', async () => {
    const { background, connectionManager, hide, useCases } =
      await createFixture()
    await background.saveTabs([first, later])
    await hide(later.url)
    const transaction = vi.spyOn(await connectionManager.open(), 'transaction')
    await useCases.getSavedTabsPageData()
    const pageReads = transaction.mock.calls.length

    const hidden = await background.listHiddenUrls({ waitForPageRead: true })

    expect(hidden).toEqual([{ id: expect.any(String), ...later }])
    expect(pageReads).toBeGreaterThan(0)
    expect(transaction).toHaveBeenCalledTimes(pageReads)

    // 戻した後に画面が読み直せば、戻した URL をもう一度知らせない。
    await background.relistHiddenUrls(hidden.map(({ id }) => id))
    await useCases.getSavedTabsPageData()
    await expect(
      background.listHiddenUrls({ waitForPageRead: true }),
    ).resolves.toEqual([])
  })

  it('何も保存していなければ、何も見つけない', async () => {
    const { background } = await createFixture()

    await expect(background.listHiddenUrls()).resolves.toEqual([])
  })

  it('片方の表示に出ている URL は、利用者の整理の結果なので対象にしない', async () => {
    const { background, edit, read } = await createFixture()
    await background.saveTabs([first, later])
    await edit((savedTabs) => ({
      ...savedTabs,
      memberships: savedTabs.memberships.filter(
        ({ collectionId, urlId }) =>
          collectionId === 'custom-uncategorized' ||
          urlId !== savedTabs.urls[1]?.id,
      ),
    }))
    const before = await read()

    await expect(background.listHiddenUrls()).resolves.toEqual([])
    await expect(
      background.relistHiddenUrls(before.savedTabs.urls.map(({ id }) => id)),
    ).resolves.toBe(0)
    expect(await read()).toEqual(before)
  })

  it('利用者に見せていない URL は戻さない', async () => {
    const { background, hide, listed } = await createFixture()
    await background.saveTabs([first, later, other])
    await hide(later.url, other.url)
    const shown = (await background.listHiddenUrls()).find(
      ({ url }) => url === later.url,
    )
    assert.isDefined(shown)

    await expect(background.relistHiddenUrls([shown.id])).resolves.toBe(1)

    expect((await listed())[SITE]).toEqual(['First', 'Later'])
    await expect(background.listHiddenUrls()).resolves.toEqual([
      expect.objectContaining(other),
    ])
  })

  it('サイトが残っていなければ作り直し、残っていれば設定を変えずに戻す', async () => {
    const { background, edit, hide, listed, read, relistAll, useCases } =
      await createFixture()
    await background.saveTabs([first, later, other])
    const site = (await read()).savedTabs.collections.find(
      ({ name }) => name === SITE,
    )
    assert.isDefined(site)
    await useCases.setCategoryKeywords({
      categoryName: 'Docs',
      keywords: ['later'],
      tabGroupId: site.id,
    })
    await useCases.createParentCategory({ name: 'Work' })
    const [work] = (await useCases.getSavedTabsPageData()).parentCategories
    assert.isDefined(work)
    await useCases.assignDomainToCategory({
      categoryId: work.id,
      domainId: site.id,
    })
    await hide(later.url, other.url)
    await edit((savedTabs) => ({
      ...savedTabs,
      collections: savedTabs.collections.filter(
        ({ name }) => name !== 'other.example',
      ),
    }))
    const before = (await read()).savedTabs

    await expect(relistAll()).resolves.toBe(2)

    expect(await listed()).toEqual({
      'other.example': ['Other'],
      [SITE]: ['First', 'Later'],
    })
    const after = (await read()).savedTabs
    expect(checkPersistenceIntegrity(after).issues).toEqual([])
    expect(after.groups).toEqual(before.groups)
    expect(after.categories).toEqual(before.categories)
    expect(after.collections.find(({ id }) => id === site.id)).toEqual(
      before.collections.find(({ id }) => id === site.id),
    )
    // 新しく保存したときと同じく、キーワードに合う子カテゴリへ入る。
    const laterId = after.urls.find(({ url }) => url === later.url)?.id
    expect(
      after.memberships.find(
        ({ collectionId, urlId }) =>
          collectionId === site.id && urlId === laterId,
      )?.categoryId,
    ).toBe(after.categories[0]?.id)
  })

  it('キーワードに合うプロジェクトがあれば、未分類ではなくそこへ戻す', async () => {
    const { background, hide, read, relistAll, useCases } =
      await createFixture()
    await background.saveTabs([first, later])
    await useCases.createCustomProject({ name: 'Reading' })
    const reading = (await read()).savedTabs.collections.find(
      ({ name }) => name === 'Reading',
    )
    assert.isDefined(reading)
    await useCases.updateCustomProjectKeywords({
      projectId: reading.id,
      projectKeywords: {
        domainKeywords: [],
        titleKeywords: ['Later'],
        urlKeywords: [],
      },
    })
    await hide(later.url)
    const [hidden] = await background.listHiddenUrls()

    await relistAll()

    const memberships = (await read()).savedTabs.memberships.filter(
      ({ urlId }) => urlId === hidden?.id,
    )
    expect(memberships).toHaveLength(2)
    expect(memberships.map(({ collectionId }) => collectionId)).toContain(
      reading.id,
    )
  })

  it('古い URL を戻しても、直後の自動削除で消えない', async () => {
    const { background, clock, edit, hide, listed, read, relistAll } =
      await createFixture()
    await background.saveTabs([first, later])
    await edit((savedTabs) => ({
      ...savedTabs,
      urls: savedTabs.urls.map((url) =>
        url.url === later.url ? { ...url, isFavorite: true } : url,
      ),
    }))
    await hide(later.url)
    const before = (await read()).savedTabs.urls.find(
      ({ url }) => url === later.url,
    )
    clock.now = 1000

    await relistAll()
    await background.removeExpiredUrls(500, 1002, {
      protectFavoriteFromAutoRemoval: false,
    })

    expect(await listed()).toEqual({ [SITE]: ['Later'] })
    // 変えるのは最後の保存日時だけで、ID・題名・お気に入り・最初の保存日時は残す。
    expect((await read()).savedTabs.urls).toEqual([
      { ...before, lastSavedAt: 1001, updatedAt: 1001 },
    ])
  })

  it('2回続けて復旧しても、同じ URL が二重に表示されない', async () => {
    const { background, hide, listed } = await createFixture()
    await background.saveTabs([first, later])
    await hide(later.url)
    const ids = (await background.listHiddenUrls()).map(({ id }) => id)

    await background.relistHiddenUrls(ids)
    await expect(background.relistHiddenUrls(ids)).resolves.toBe(0)

    expect(await listed()).toEqual({ [SITE]: ['First', 'Later'] })
  })
})
