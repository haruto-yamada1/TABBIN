import type { DragEndEvent } from '@dnd-kit/core'
import { act, renderHook, waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { useState } from 'react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import type {
  PersistenceV2Collection,
  PersistenceV2Snapshot,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import {
  createIndexedDbSavedTabsUseCases,
  createNativeIndexedDbSavedTabsRuntime,
} from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import { useUncategorizedReorderHandlers } from '@/contexts/saved-tabs/presentation/app/handlers'
import {
  buildPresentationCategoryLookup,
  organizeTabGroupsWithCategories,
} from '@/contexts/saved-tabs/presentation/app/savedTabsApp.helpers'
import { useTabData } from '@/contexts/saved-tabs/presentation/hooks/useTabData'
import {
  toSavedTabsTabGroupViewModel,
  toTabGroupFromViewModel,
} from '@/contexts/saved-tabs/presentation/mappers/SavedTabsCompatibilityViewModelMapper'
import type {
  SavedTabsParentCategoryDto,
  SavedTabsTabGroupDto,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import {
  createDomainCollectionFixture,
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import { createBackgroundSavedTabsIndexedDbDataPlane } from './backgroundSavedTabsIndexedDbDataPlane'

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}))

/** 検索語 `foo` に一致するドメインと一致しないドメインを交互に並べる。 */
const uncategorizedIds = ['foo-a', 'bar-b', 'foo-c', 'bar-d']
const categorizedIds = ['foo-work-1', 'bar-work-2', 'foo-work-3']
const domainIds = [...categorizedIds, ...uncategorizedIds]
const urlOf = (id: string) => `https://${id}.example/saved`
const translate = (key: string) => key

const managers: IndexedDbConnectionManager[] = []

const createFixture = async () => {
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: vi.fn(async () => ({})), remove: vi.fn(), set: vi.fn() },
    },
  })
  const options = {
    connectionManager: new IndexedDbConnectionManager({
      databaseName: 'domain-reorder-preservation',
      indexedDb: new IDBFactory(),
    }),
    operationGate: createReadyPersistenceOperationGateStub(),
  }
  managers.push(options.connectionManager)
  await new IndexedDbPersistenceUnitOfWork(
    options.connectionManager,
    options.operationGate,
  ).commit({
    categories: {
      put: domainIds.map((id) => ({
        collectionId: id,
        createdAt: 1,
        id: `${id}:docs`,
        keywords: [`${id} keyword`],
        name: 'Docs',
        sortOrder: 0,
        updatedAt: 1,
      })),
    },
    collections: {
      put: domainIds.map((id, sortOrder): PersistenceV2Collection => ({
        ...createDomainCollectionFixture(id, `${id}.example`, 1, sortOrder),
        ...(categorizedIds.includes(id) ? { groupId: 'work' } : {}),
      })),
    },
    groups: {
      put: [
        { createdAt: 1, id: 'work', name: 'Work', sortOrder: 0, updatedAt: 1 },
      ],
    },
    memberships: {
      put: domainIds.map((id) => ({
        ...createMembershipFixture(id, `${id}-url`, 1),
        categoryId: `${id}:docs`,
      })),
    },
    urls: {
      put: domainIds.map((id) =>
        createUrlFixture(`${id}-url`, urlOf(id), `${id} title`, 1),
      ),
    },
  })
  const reader = new IndexedDbPersistenceSnapshotReader(
    options.connectionManager,
    options.operationGate,
  )
  let nextId = 0
  return {
    /** 別のタブや background からの保存・削除に使う、画面とは独立した経路。 */
    otherScreen: createBackgroundSavedTabsIndexedDbDataPlane({
      idGenerator: () => `other-screen-${++nextId}`,
      now: () => 10,
      readExpiredUrls: async () => reader.readExpiredUrls(),
      readSnapshot: async () => reader.readVerifiedSavedTabsSnapshot(),
      session: createNativeIndexedDbSavedTabsRuntime(options).session,
    }),
    read: async () => (await reader.readVerifiedSavedTabsSnapshot()).savedTabs,
    useCases: createIndexedDbSavedTabsUseCases(options),
  }
}

type Fixture = Awaited<ReturnType<typeof createFixture>>

/** `SavedTabsApp` と同じく、検索後の一覧を並べ替えの対象として渡す。 */
const renderDomainReorder = async (
  useCases: Fixture['useCases'],
  searchQuery: string,
) => {
  const hook = renderHook(() => {
    const [categories, setCategories] = useState<SavedTabsParentCategoryDto[]>(
      [],
    )
    const [isReorderMode, setIsReorderMode] = useState(false)
    const [temporaryOrder, setTemporaryOrder] = useState<
      SavedTabsTabGroupDto[]
    >([])
    const { refreshTabGroupsWithUrls, tabGroupsWithUrls } = useTabData({
      getSavedTabsPageDataQuery: useCases.getSavedTabsPageData,
      getSavedTabsQuery: useCases.getSavedTabs,
      loadTabGroupsWithUrlsUseCase: useCases.loadTabGroupsWithUrls,
      onCategoriesLoaded: setCategories,
      onSettingsLoaded: vi.fn(),
      repairTabGroupParentCategoryIdsUseCase:
        useCases.repairTabGroupParentCategoryIds,
    })
    const organized = organizeTabGroupsWithCategories({
      categoryLookup: buildPresentationCategoryLookup(categories),
      enableCategories: true,
      searchQuery,
      tabGroupsWithUrls: tabGroupsWithUrls.map(toTabGroupFromViewModel),
    })
    const uncategorized = organized.uncategorized.map(
      toSavedTabsTabGroupViewModel,
    )
    const handlers = useUncategorizedReorderHandlers({
      isUncategorizedReorderMode: isReorderMode,
      refreshTabGroupsWithUrls,
      savedTabsUseCases: useCases,
      setIsUncategorizedReorderMode: setIsReorderMode,
      setTempUncategorizedOrder: setTemporaryOrder,
      t: translate,
      tempUncategorizedOrder: temporaryOrder,
      uncategorized,
    })
    return { ...handlers, isReorderMode, tabGroupsWithUrls, uncategorized }
  })
  await waitFor(() => {
    expect(hook.result.current.uncategorized).not.toHaveLength(0)
  })
  return {
    ...hook,
    confirm: async () =>
      act(async () => hook.result.current.handleConfirmUncategorizedReorder()),
    drag: (active: string, over: string) => {
      act(() => {
        hook.result.current.handleUncategorizedDragEnd({
          active: { id: active },
          over: { id: over },
        } as DragEndEvent)
      })
    },
  }
}

const idsInOrder = ({ collections }: PersistenceV2Snapshot) =>
  collections
    .filter(({ definition }) => definition.type === 'domain')
    .toSorted((left, right) => left.sortOrder - right.sortOrder)
    .map(({ id }) => id)

/** 並び順以外の保存内容。並べ替えの前後で完全に一致しなければならない。 */
const contentWithoutOrder = ({
  collections,
  ...content
}: PersistenceV2Snapshot) => ({
  ...content,
  collections: Object.fromEntries(
    collections.map(({ sortOrder: _sortOrder, ...collection }) => [
      collection.id,
      collection,
    ]),
  ),
})

describe('ドメインの並べ替えで他のドメインを失わない (#1267)', () => {
  afterEach(() => {
    for (const manager of managers.splice(0)) {
      manager.close()
    }
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('検索中に並べ替えても、一致しないドメイン・所属・子カテゴリ・キーワードが元の位置に残る', async () => {
    const { read, useCases } = await createFixture()
    const before = await read()
    const view = await renderDomainReorder(useCases, 'foo')
    expect(view.result.current.uncategorized.map(({ id }) => id)).toEqual([
      'foo-a',
      'foo-c',
    ])

    view.drag('foo-a', 'foo-c')
    await view.confirm()

    const after = await read()
    expect(contentWithoutOrder(after)).toEqual(contentWithoutOrder(before))
    expect(idsInOrder(after)).toEqual([
      ...categorizedIds,
      'foo-c',
      'bar-b',
      'foo-a',
      'bar-d',
    ])
    expect(toast.success).toHaveBeenCalledWith('savedTabs.domainOrder.updated')
    // 検索を解除したときに使う画面側の一覧にも、全ドメインが残る。
    expect(view.result.current.tabGroupsWithUrls.map(({ id }) => id)).toEqual(
      idsInOrder(after),
    )
    expect(view.result.current.isReorderMode).toBe(false)
  })

  it('並べ替え中に別の画面で保存した URL とドメインが残る', async () => {
    const { otherScreen, read, useCases } = await createFixture()
    const view = await renderDomainReorder(useCases, '')
    view.drag('foo-a', 'bar-d')

    const savedElsewhere = [
      { title: 'New domain', url: 'https://later.example/new' },
      { title: 'New URL', url: 'https://foo-a.example/new' },
    ]
    await otherScreen.saveTabs(savedElsewhere)
    const beforeConfirm = await read()
    await view.confirm()

    const after = await read()
    expect(contentWithoutOrder(after)).toEqual(
      contentWithoutOrder(beforeConfirm),
    )
    expect(after.urls.map(({ url }) => url)).toEqual(
      expect.arrayContaining(savedElsewhere.map(({ url }) => url)),
    )
    const order = idsInOrder(after)
    expect(order.filter((id) => uncategorizedIds.includes(id))).toEqual([
      'bar-b',
      'foo-c',
      'bar-d',
      'foo-a',
    ])
    expect(view.result.current.tabGroupsWithUrls.map(({ id }) => id)).toEqual(
      order,
    )
  })

  it('並べ替え中に別の画面で削除したドメインを復活させない', async () => {
    const { read, useCases } = await createFixture()
    const view = await renderDomainReorder(useCases, '')
    view.drag('foo-a', 'bar-d')

    // 設定のあるサイトは削除しても記録が残るため、先に子カテゴリを消す (#1362)。
    await useCases.removeSubCategoryFromTabGroups({
      categoryName: 'Docs',
      groupId: 'foo-c',
    })
    await useCases.deleteTabGroup({ tabGroupId: 'foo-c' })
    const beforeConfirm = await read()
    await view.confirm()

    const after = await read()
    expect(contentWithoutOrder(after)).toEqual(
      contentWithoutOrder(beforeConfirm),
    )
    expect(idsInOrder(after)).toEqual([
      ...categorizedIds,
      'bar-b',
      'bar-d',
      'foo-a',
    ])
  })

  it('検索中に親カテゴリ内のドメインを並べ替えても、一致しないドメインの分類が残る', async () => {
    const { read, useCases } = await createFixture()
    const before = await read()
    const { tabGroups } = await useCases.getSavedTabsPageData()
    const visible = tabGroups.filter(({ collection }) =>
      ['foo-work-1', 'foo-work-3'].includes(collection.id),
    )

    await useCases.reorderDomainsInCategory({
      categoryId: 'work',
      updatedDomains: visible.toReversed(),
    })

    const after = await read()
    const groupIds = ({ collections }: PersistenceV2Snapshot) =>
      Object.fromEntries(collections.map(({ groupId, id }) => [id, groupId]))
    expect(groupIds(after)).toEqual(groupIds(before))
    expect(idsInOrder(after)).toEqual([
      'foo-work-3',
      'bar-work-2',
      'foo-work-1',
      ...uncategorizedIds,
    ])
  })
})
