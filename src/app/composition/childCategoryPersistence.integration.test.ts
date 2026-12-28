import { IDBFactory } from 'fake-indexeddb'
import { assert, afterEach, describe, expect, it, vi } from 'vitest'

import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import {
  createNativeIndexedDbSavedTabsRuntime,
  createIndexedDbSavedTabsUseCases,
} from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { createNativeCategoryAssignmentPort } from '@/contexts/saved-tabs/infrastructure/composition/NativeSavedTabsPersistenceAdapters'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import {
  toSavedTabsTabGroupViewModel,
  toTabGroupFromViewModel,
} from '@/contexts/saved-tabs/presentation/mappers/SavedTabsCompatibilityViewModelMapper'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('child category projection persistence', () => {
  it('keeps hidden Uncategorized position and canonical dates/IDs through reorder and reopen', async () => {
    vi.stubGlobal('chrome', { storage: { local: { get: async () => ({}) } } })
    const indexedDb = new IDBFactory()
    const databaseName = 'child-category-hidden-position'
    const manager = new IndexedDbConnectionManager({ databaseName, indexedDb })
    const gate = createReadyPersistenceOperationGateStub()
    const collection = {
      createdAt: 1,
      updatedAt: 2,
      id: 'domain',
      name: 'example.com',
      definition: { type: 'domain' as const, domain: 'example.com' },
      sortOrder: 100,
      uncategorizedCategoryPosition: 0,
    }
    const categories = ['Alpha', 'Beta'].map((name, sortOrder) => ({
      id: `canonical-category-${name}`,
      collectionId: 'domain',
      name,
      keywords: [],
      sortOrder,
      createdAt: 3 + sortOrder,
      updatedAt: 5 + sortOrder,
    }))
    const urls = ['Alpha', 'Beta'].map((title) => ({
      id: title,
      url: `https://example.com/${title}`,
      normalizedUrl: `https://example.com/${title}`,
      title,
      firstSavedAt: 10,
      lastSavedAt: 20,
      updatedAt: 20,
    }))
    const memberships = categories.map((category, sortOrder) => ({
      collectionId: 'domain',
      categoryId: category.id,
      urlId: category.name,
      sortOrder: sortOrder * 1024,
      addedAt: 15,
      addedAtProvenance: 'exact' as const,
      updatedAt: 20,
      notes: `notes-${category.name}`,
    }))
    await new IndexedDbPersistenceUnitOfWork(manager, gate).commit({
      collections: { put: [collection] },
      categories: { put: categories },
      memberships: { put: memberships },
      urls: { put: urls },
    })
    const useCases = createIndexedDbSavedTabsUseCases({
      connectionManager: manager,
      operationGate: gate,
    })
    const page = await useCases.getSavedTabsPageData()
    const native = createNativeIndexedDbSavedTabsRuntime({
      connectionManager: manager,
      operationGate: gate,
    })
    const incoming = page.tabGroups.map((group) =>
      toTabGroupFromViewModel({
        ...toSavedTabsTabGroupViewModel(group),
        subCategoryOrder: ['Beta', 'Alpha'],
        subCategoryOrderWithUncategorized: ['Beta', 'Alpha'],
      }),
    )
    await native.session.run(async (state) => {
      await createNativeCategoryAssignmentPort(
        state,
        native.deps,
      ).saveTabGroups(incoming)
    })
    manager.close()
    const reopened = new IndexedDbConnectionManager({ databaseName, indexedDb })
    const snapshot = await new IndexedDbPersistenceSnapshotReader(
      reopened,
      gate,
    ).readConsistentSnapshot()
    expect(snapshot.savedTabs.collections[0]).toEqual(collection)
    expect(
      snapshot.savedTabs.categories
        .toSorted((a, b) => a.sortOrder - b.sortOrder)
        .map(({ name, id, createdAt, updatedAt }) => ({
          name,
          id,
          createdAt,
          updatedAt,
        })),
    ).toEqual([
      { name: 'Beta', id: categories[1]?.id, createdAt: 4, updatedAt: 6 },
      { name: 'Alpha', id: categories[0]?.id, createdAt: 3, updatedAt: 5 },
    ])
    expect(snapshot.savedTabs.memberships).toEqual(memberships)
    reopened.close()
  })

  it('re-reads siblings in the write session and rejects stale edits without advancing revision', async () => {
    vi.stubGlobal('chrome', { storage: { local: { get: async () => ({}) } } })
    const indexedDb = new IDBFactory()
    const manager = new IndexedDbConnectionManager({
      databaseName: 'category-edit-concurrency',
      indexedDb,
    })
    const gate = createReadyPersistenceOperationGateStub()
    const writer = new IndexedDbPersistenceUnitOfWork(manager, gate)
    const reader = new IndexedDbPersistenceSnapshotReader(manager, gate)
    const makeGroup = (id: string) => ({
      id,
      name: id,
      createdAt: 1,
      updatedAt: 1,
      sortOrder: 1,
      definition: { type: 'domain' as const, domain: id },
    })
    const first = makeGroup('first.example')
    const sibling = makeGroup('second.example')
    const url = {
      id: 'url',
      url: 'https://second.example/',
      normalizedUrl: 'https://second.example/',
      title: 'second',
      firstSavedAt: 10,
      lastSavedAt: 10,
      updatedAt: 10,
    }
    const member = {
      collectionId: sibling.id,
      urlId: url.id,
      sortOrder: 0,
      addedAt: 10,
      updatedAt: 10,
      notes: 'new membership',
    }
    try {
      await writer.commit({ collections: { put: [first] } })
      const deps = { connectionManager: manager, operationGate: gate }
      const app = createIndexedDbSavedTabsUseCases(deps)
      const { tabGroups } = await app.getSavedTabsPageData()
      const expected = tabGroups[0]
      assert.isDefined(expected)
      const edited = toTabGroupFromViewModel({
        ...toSavedTabsTabGroupViewModel(expected),
        subCategories: ['Reading'],
      })
      await writer.commit({
        collections: { put: [sibling] },
        urls: { put: [url] },
        memberships: { put: [member] },
      })
      const native = createNativeIndexedDbSavedTabsRuntime(deps)
      const save = async () =>
        native.session.run(async (state) =>
          createNativeCategoryAssignmentPort(state, native.deps).saveTabGroups(
            [edited],
            expected,
          ),
        )
      await save()
      const after = await reader.readConsistentSnapshot()
      expect(after.savedTabs.collections).toContainEqual(sibling)
      expect(after.savedTabs.memberships).toContainEqual(member)
      expect(after.savedTabs.categories).toContainEqual(
        expect.objectContaining({ name: 'Reading', collectionId: first.id }),
      )
      await expect(save()).rejects.toThrow('Category edit conflict')
      expect(await reader.readConsistentSnapshot()).toStrictEqual(after)
    } finally {
      manager.close()
    }
  })
})
