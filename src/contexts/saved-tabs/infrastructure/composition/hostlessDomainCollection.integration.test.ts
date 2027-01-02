import { IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PersistenceOperationGatePort } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import type { PersistenceV2Collection } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { HOSTLESS_DOMAIN_NAME } from '@/contexts/saved-tabs/domain/value-objects/DomainName'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import {
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import { createIndexedDbSavedTabsUseCases } from './createIndexedDbSavedTabsUseCases'

const gate: PersistenceOperationGatePort = {
  runIndexedDbRead: async (operation) => operation(),
  runIndexedDbWrite: async (operation) => operation(),
}

const domainCollection = (
  id: string,
  domain: string,
  sortOrder: number,
): PersistenceV2Collection => ({
  createdAt: 1,
  definition: { domain, type: 'domain' },
  groupId: 'group',
  id,
  name: domain,
  sortOrder,
  updatedAt: 1,
})

const managers: IndexedDbConnectionManager[] = []

/** #1269 の修正前に file:// を保存した利用者と同じ保存内容を作る。 */
const createFixture = async (
  hostless: PersistenceV2Collection = domainCollection('hostless', '', 1),
) => {
  const manager = new IndexedDbConnectionManager({
    databaseName: 'hostless-domain-collection',
    indexedDb: new IDBFactory(),
  })
  managers.push(manager)
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: vi.fn(async () => ({})), set: vi.fn(), remove: vi.fn() },
    },
  })
  await new IndexedDbPersistenceUnitOfWork(manager, gate).commit({
    collections: {
      put: [domainCollection('web', 'example.com', 0), hostless],
    },
    groups: {
      put: [
        { createdAt: 1, id: 'group', name: 'Work', sortOrder: 0, updatedAt: 1 },
      ],
    },
    memberships: {
      put: [
        createMembershipFixture('web', 'web-1', 1),
        createMembershipFixture('web', 'web-2', 1, 1),
        createMembershipFixture('hostless', 'file-1', 1),
        createMembershipFixture('hostless', 'file-2', 1, 1),
      ],
    },
    urls: {
      put: [
        createUrlFixture('web-1', 'https://example.com/1', 'Web 1', 1),
        createUrlFixture('web-2', 'https://example.com/2', 'Web 2', 1),
        createUrlFixture('file-1', 'file:///tmp/1.txt', 'File 1', 1),
        createUrlFixture('file-2', 'file:///tmp/2.txt', 'File 2', 1),
      ],
    },
  })
  const reader = new IndexedDbPersistenceSnapshotReader(manager, gate)
  const useCases = createIndexedDbSavedTabsUseCases({
    connectionManager: manager,
    operationGate: gate,
  })
  const read = async () =>
    (await reader.readVerifiedSavedTabsSnapshot()).savedTabs
  const listed = async () =>
    (await useCases.getSavedTabsPageData()).tabGroups.map((group) => ({
      domain: group.collection.definition.domain,
      urls: group.resolvedUrls?.map(({ url }) => url),
    }))
  return { listed, read, useCases }
}

const webGroup = {
  domain: 'example.com',
  urls: ['https://example.com/1', 'https://example.com/2'],
}
const hostlessGroup = {
  domain: HOSTLESS_DOMAIN_NAME,
  urls: ['file:///tmp/1.txt', 'file:///tmp/2.txt'],
}

describe('空ドメインで保存済みのコレクション (#1269)', () => {
  afterEach(() => {
    for (const manager of managers.splice(0)) {
      manager.close()
    }
    vi.unstubAllGlobals()
  })

  it('一覧全体を読み込め、読み込みでは保存内容を書き換えない', async () => {
    const { listed, read, useCases } = await createFixture()
    const before = await read()

    expect(await listed()).toEqual([webGroup, hostlessGroup])
    const { parentCategories } = await useCases.getSavedTabsPageData()
    expect(
      parentCategories.map(({ collections }) =>
        collections.map(({ id }) => id),
      ),
    ).toEqual([['web', 'hostless']])
    expect(await read()).toEqual(before)
  })

  it('別グループの操作で、ドメインのないグループを失わず保存値も変えない', async () => {
    const { listed, read, useCases } = await createFixture()

    await useCases.deleteSavedUrl({
      tabGroupId: 'web',
      url: 'https://example.com/1',
    })

    expect(await listed()).toEqual([
      { ...webGroup, urls: ['https://example.com/2'] },
      hostlessGroup,
    ])
    expect(
      (await read()).collections.find(({ id }) => id === 'hostless'),
    ).toEqual(domainCollection('hostless', '', 1))
  })

  it('項目の並び替えで更新しても、代替名を保存しない', async () => {
    const { listed, read, useCases } = await createFixture()

    const { tabGroups } = await useCases.getSavedTabsPageData()
    await useCases.reorderTabGroups({
      tabGroupIds: tabGroups.toReversed().map(({ id }) => id),
    })

    expect((await listed()).map(({ domain }) => domain)).toEqual([
      HOSTLESS_DOMAIN_NAME,
      'example.com',
    ])
    expect(
      (await read()).collections.find(({ id }) => id === 'hostless'),
    ).toMatchObject({ definition: { domain: '', type: 'domain' }, name: '' })
  })

  it.each([
    ['名前が代替名と同じ', { domain: '', name: HOSTLESS_DOMAIN_NAME }],
    ['ドメインと名前が空白の', { domain: ' ', name: ' ' }],
    [
      'ドメインが代替名と同じ',
      { domain: HOSTLESS_DOMAIN_NAME, name: HOSTLESS_DOMAIN_NAME },
    ],
  ])('%s保存値も、並び替えで書き換えない', async (_label, { domain, name }) => {
    const stored = { ...domainCollection('hostless', domain, 1), name }
    const { read, useCases } = await createFixture(stored)

    const { tabGroups } = await useCases.getSavedTabsPageData()
    await useCases.reorderTabGroups({
      tabGroupIds: tabGroups.toReversed().map(({ id }) => id),
    })

    const saved = (await read()).collections.find(({ id }) => id === 'hostless')
    expect(saved?.sortOrder).not.toBe(stored.sortOrder)
    expect(saved).toMatchObject({ definition: stored.definition, name })
  })

  it('項目ごとにもグループごとにも削除でき、削除を元に戻せる', async () => {
    const { listed, useCases } = await createFixture()

    await useCases.deleteSavedUrl({
      tabGroupId: 'hostless',
      url: 'file:///tmp/1.txt',
    })
    expect(await listed()).toEqual([
      webGroup,
      { ...hostlessGroup, urls: ['file:///tmp/2.txt'] },
    ])

    const { snapshot } = await useCases.deleteTabGroup({
      tabGroupId: 'hostless',
    })
    // 親カテゴリに所属しているため、URL 0件の記録が残る (#1362)。
    expect(await listed()).toEqual([webGroup, { ...hostlessGroup, urls: [] }])

    await useCases.restoreOpenedUrlsSnapshot({ snapshot })
    expect(await listed()).toEqual([
      webGroup,
      { ...hostlessGroup, urls: ['file:///tmp/2.txt'] },
    ])
  })
})
