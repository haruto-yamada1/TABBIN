import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { inspectBackupV2 } from '@/contexts/backup/public-api'
import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import { createIndexedDbSavedTabsUseCases } from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceReplacementAdapter } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceReplacementAdapter'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { defaultSettings } from '@/lib/storage/settings'
import {
  createCustomCollectionFixture,
  createDomainCollectionFixture,
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

const LONG_NAME = '長'.repeat(300)
const projectId = 'project'
const docsUrl = 'https://example.com/docs'
const notesUrl = 'https://example.com/notes'
const managers: IndexedDbConnectionManager[] = []

/** プロジェクトに「資料」と「メモ」を持たせ、「資料」の名前だけを差し替える。 */
const createData = (docsName = '資料') => ({
  analyticsViews: [],
  conversations: [],
  messages: [],
  savedTabs: {
    categories: [docsName, 'メモ'].map((name, sortOrder) => ({
      collectionId: projectId,
      createdAt: 1,
      id: sortOrder === 0 ? 'docs' : 'notes',
      keywords: [],
      name,
      sortOrder,
      updatedAt: 1,
    })),
    collections: [
      createDomainCollectionFixture('domain', 'example.com', 1),
      createCustomCollectionFixture(projectId, '調査', 1),
    ],
    groups: [],
    memberships: [
      createMembershipFixture('domain', 'docs-url', 1),
      createMembershipFixture('domain', 'notes-url', 1, 1),
      {
        ...createMembershipFixture(projectId, 'docs-url', 1),
        categoryId: 'docs',
      },
      {
        ...createMembershipFixture(projectId, 'notes-url', 1, 1),
        categoryId: 'notes',
      },
    ],
    urls: [
      createUrlFixture('docs-url', docsUrl, 'Docs', 1),
      createUrlFixture('notes-url', notesUrl, 'Notes', 1),
    ],
  },
  userSettings: defaultSettings,
})

const createFixture = async (docsName?: string) => {
  const connectionManager = new IndexedDbConnectionManager({
    databaseName: 'custom-category-name',
    indexedDb: new IDBFactory(),
  })
  managers.push(connectionManager)
  const operationGate = createReadyPersistenceOperationGateStub()
  await new IndexedDbPersistenceReplacementAdapter(
    connectionManager,
    operationGate,
  ).replaceAll(createData(docsName))
  const reader = new IndexedDbPersistenceSnapshotReader(
    connectionManager,
    operationGate,
  )
  const useCases = createIndexedDbSavedTabsUseCases({
    connectionManager,
    operationGate,
  })
  const read = async () =>
    (await reader.readVerifiedSavedTabsSnapshot()).savedTabs
  return {
    read,
    /** Custom モードの読み込みを通し、カテゴリごとの URL を返す。 */
    readCustomMode: async () => {
      await useCases.getSavedTabsPageData()
      const [project] = await useCases.getCustomProjects()
      return project?.collectionCategories.map(({ id, name }) => [
        name,
        project.memberships
          .filter(({ categoryId }) => categoryId === id)
          .map(({ urlId }) => String(urlId)),
      ])
    },
    rename: async (oldCategoryName: string, newCategoryName: string) =>
      useCases.renameCustomProjectCategory({
        newCategoryName,
        oldCategoryName,
        projectId,
      }),
    useCases,
  }
}

const initialCategories = [
  ['資料', ['docs-url']],
  ['メモ', ['notes-url']],
]

describe('Custom モードのカテゴリ名 (#1275)', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      i18n: { getUILanguage: () => 'ja' },
      storage: {
        local: {
          get: async () => ({ userSettings: structuredClone(defaultSettings) }),
          set: async () => undefined,
        },
      },
    })
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    await Promise.all(managers.splice(0).map(async (item) => item.close()))
  })

  it.each([
    ['201文字の名前', 'a'.repeat(201), 'tooLong'],
    ['既存と同じ名前', 'メモ', 'duplicate'],
    ['前後の空白だけが違う名前', ' メモ ', 'duplicate'],
  ])('%s は理由を返し、何も保存しない', async (_label, newName, reason) => {
    const { read, readCustomMode, rename } = await createFixture()
    const before = await read()

    expect(await rename('資料', newName)).toBe(reason)

    expect(await read()).toStrictEqual(before)
    expect(await readCustomMode()).toEqual(initialCategories)
  })

  it('200文字の名前には変更でき、前後の空白は除いて保存する', async () => {
    const { read, readCustomMode, rename } = await createFixture()
    const name = 'a'.repeat(200)

    expect(await rename('資料', ` ${name} `)).toBeUndefined()

    expect((await read()).categories.map((item) => item.name)).toEqual([
      name,
      'メモ',
    ])
    expect(await readCustomMode()).toEqual([
      [name, ['docs-url']],
      ['メモ', ['notes-url']],
    ])
  })

  it('空白だけの名前は保存しない', async () => {
    const { read, rename } = await createFixture()
    const before = await read()

    await expect(rename('資料', '  ')).rejects.toMatchObject({
      code: 'INVALID_CATEGORY_NAME',
    })

    expect(await read()).toStrictEqual(before)
  })

  it('保存済みの長い名前は、切り詰めずにそのまま読み込む', async () => {
    const { read, readCustomMode } = await createFixture(LONG_NAME)
    const before = await read()

    expect(await readCustomMode()).toEqual([
      [LONG_NAME, ['docs-url']],
      ['メモ', ['notes-url']],
    ])
    expect(await read()).toStrictEqual(before)
  })

  it.each([
    ['長い名前', LONG_NAME],
    ['前後に空白がある長い名前', ` ${LONG_NAME} `],
  ])('保存済みの%sは、短い名前に直せる', async (_label, stored) => {
    const { read, readCustomMode, rename } = await createFixture(stored)

    expect(await rename(LONG_NAME, '資料')).toBeUndefined()

    expect(await readCustomMode()).toEqual(initialCategories)
    expect((await read()).categories).toHaveLength(2)
  })

  it('長い名前があっても、プロジェクトの他の操作でデータを失わない', async () => {
    const { read, readCustomMode, useCases } = await createFixture(LONG_NAME)

    await useCases.updateCustomProjectName({ newName: '改名', projectId })
    await useCases.createCustomProject({ name: '別のプロジェクト' })
    await useCases.setCustomProjectUrlCategory({
      category: LONG_NAME,
      projectId,
      url: notesUrl,
    })
    await useCases.removeCategoryFromCustomProject({
      categoryName: 'メモ',
      projectId,
    })

    expect(await readCustomMode()).toEqual([
      [LONG_NAME, ['docs-url', 'notes-url']],
    ])
    expect((await read()).urls).toHaveLength(2)
  })

  it('すでに重複した名前も、片方ずつ別の名前に直せる', async () => {
    const { readCustomMode, rename } = await createFixture('メモ')

    expect(await rename('メモ', '資料')).toBeUndefined()

    expect(await readCustomMode()).toEqual(initialCategories)
  })

  it('長い名前を含むバックアップも取り込める', () => {
    const { data } = inspectBackupV2({
      appVersion: '2.0.20',
      data: createData(LONG_NAME),
      exportedAt: '2026-12-31T00:00:00.000Z',
      schemaVersion: 2,
    })

    expect(data.savedTabs.categories[0]?.name).toBe(LONG_NAME)
  })
})
