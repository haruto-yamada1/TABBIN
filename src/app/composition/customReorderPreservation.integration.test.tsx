import type { DragEndEvent } from '@dnd-kit/core'
import { act, renderHook, waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import type { PersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { createIndexedDbSavedTabsUseCases } from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import { useCustomProjectCard } from '@/contexts/saved-tabs/presentation/hooks/useCustomProjectCard'
import { useFilteredCustomProjects } from '@/contexts/saved-tabs/presentation/hooks/useFilteredCustomProjects'
import { useProjectManagement } from '@/contexts/saved-tabs/presentation/hooks/useProjectManagement'
import type { SavedTabsCustomProjectDto } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import {
  createCustomCollectionFixture,
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}))

vi.mock('@/features/i18n/context/I18nProvider', () => {
  const i18n = { language: 'ja', t: (key: string) => key }
  return { useI18n: () => i18n }
})

/** 検索語 `foo` に一致する項目と一致しない項目を交互に並べる。 */
const projectIds = ['bar-1', 'foo-2', 'bar-3', 'foo-4', 'bar-5']
const urlIds = ['bar-a', 'foo-b', 'bar-c', 'foo-d', 'bar-e']
const urlProjectId = 'bar-1'
const urlOf = (id: string) => `https://${id}.example/saved`

const managers: IndexedDbConnectionManager[] = []

const createFixture = async () => {
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: vi.fn(async () => ({})), remove: vi.fn(), set: vi.fn() },
    },
  })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  const connectionManager = new IndexedDbConnectionManager({
    databaseName: 'custom-reorder-preservation',
    indexedDb: new IDBFactory(),
  })
  managers.push(connectionManager)
  const operationGate = createReadyPersistenceOperationGateStub()
  await new IndexedDbPersistenceUnitOfWork(
    connectionManager,
    operationGate,
  ).commit({
    categories: {
      put: [
        {
          collectionId: urlProjectId,
          createdAt: 1,
          id: 'docs',
          keywords: ['docs keyword'],
          name: 'Docs',
          sortOrder: 0,
          updatedAt: 1,
        },
      ],
    },
    collections: {
      put: projectIds.map((id, sortOrder) =>
        createCustomCollectionFixture(id, id, 1, sortOrder),
      ),
    },
    memberships: {
      put: urlIds.map((id, sortOrder) => ({
        ...createMembershipFixture(urlProjectId, id, 1, sortOrder),
        // 分類が違う URL の順番も、同じ一覧の中で保たれることを確かめる。
        ...(id === 'bar-c' ? { categoryId: 'docs', notes: 'memo' } : {}),
      })),
    },
    urls: { put: urlIds.map((id) => createUrlFixture(id, urlOf(id), id, 1)) },
  })
  const reader = new IndexedDbPersistenceSnapshotReader(
    connectionManager,
    operationGate,
  )
  return {
    read: async () => (await reader.readVerifiedSavedTabsSnapshot()).savedTabs,
    useCases: createIndexedDbSavedTabsUseCases({
      connectionManager,
      operationGate,
    }),
  }
}

type Fixture = Awaited<ReturnType<typeof createFixture>>

/** `SavedTabsApp` と同じく、検索後の一覧を並べ替えの対象として渡す。 */
const renderCustomMode = async (useCases: Fixture['useCases']) => {
  const hook = renderHook(
    ({ searchQuery }) => {
      const management = useProjectManagement({
        initialViewMode: 'custom',
        useCases,
      })
      const visible = useFilteredCustomProjects(
        useCases,
        management.customProjects,
        searchQuery,
      )
      return { ...management, visible }
    },
    { initialProps: { searchQuery: '' } },
  )
  await waitFor(() => {
    expect(hook.result.current.customProjects).toHaveLength(projectIds.length)
  })
  return {
    ...hook,
    search: async (searchQuery: string) => {
      hook.rerender({ searchQuery })
      await waitFor(() => {
        expect(hook.result.current.visible.isSettled).toBe(true)
      })
    },
    visibleProjectIds: () =>
      hook.result.current.visible.projects.map(({ id }) => id),
  }
}

type CustomMode = Awaited<ReturnType<typeof renderCustomMode>>

const renderProjectCard = async (
  { getProjectUrls }: Fixture['useCases'],
  view: CustomMode,
) => {
  const findProject = (): SavedTabsCustomProjectDto => {
    const project = view.result.current.visible.projects.find(
      ({ id }) => id === urlProjectId,
    )
    if (!project) {
      throw new Error('Expected the project to be visible')
    }
    return project
  }
  const { handleReorderUrls, handleSetUrlCategory, handleUpdateCategoryOrder } =
    view.result.current
  const card = renderHook(
    ({ project }) =>
      useCustomProjectCard({
        getProjectUrlsUseCase: getProjectUrls,
        handleDeleteUrl: vi.fn(),
        handleReorderUrls,
        handleSetUrlCategory,
        handleUpdateCategoryOrder,
        project,
      }),
    { initialProps: { project: findProject() } },
  )
  const waitForUrls = async () => {
    await waitFor(() => {
      expect(card.result.current.urls.isLoadingUrls).toBe(false)
    })
  }
  await waitForUrls()
  return {
    drag: async (active: string, over: string) => {
      const item = (id: string) => ({
        data: { current: { type: 'url', url: urlOf(id) } },
        id: urlOf(id),
      })
      await act(async () => {
        await card.result.current.dnd.handleUrlDragEnd(
          { active: item(active), over: item(over) } as unknown as DragEndEvent,
          false,
        )
      })
    },
    refresh: async () => {
      card.rerender({ project: findProject() })
      await waitForUrls()
    },
    urlIds: () => card.result.current.urls.projectUrls.map(({ id }) => id),
  }
}

const bySortOrder = (
  left: { readonly sortOrder: number },
  right: { readonly sortOrder: number },
) => left.sortOrder - right.sortOrder

const savedProjects = ({ collections }: PersistenceV2Snapshot) =>
  collections
    .toSorted(bySortOrder)
    .map(({ id, sortOrder }) => [id, sortOrder] as const)

const savedUrls = ({ memberships }: PersistenceV2Snapshot) =>
  memberships
    .toSorted(bySortOrder)
    .map(({ sortOrder, urlId }) => [urlId, sortOrder] as const)

const numbered = (ids: readonly string[]) =>
  ids.map((id, index) => [id, index] as const)

/** 並び順と更新時刻以外の保存内容。並べ替えの前後で一致しなければならない。 */
const contentWithoutOrder = ({
  collections,
  memberships,
  ...content
}: PersistenceV2Snapshot) => {
  const strip = <Item extends { sortOrder: number; updatedAt: number }>({
    sortOrder: _sortOrder,
    updatedAt: _updatedAt,
    ...item
  }: Item) => item
  return {
    ...content,
    collections: Object.fromEntries(
      collections.map((item) => [item.id, strip(item)]),
    ),
    memberships: Object.fromEntries(
      memberships.map((item) => [item.urlId, strip(item)]),
    ),
  }
}

describe('Custom モードの検索中の並べ替えで、隠れた項目の順番を保つ (#1316)', () => {
  afterEach(() => {
    for (const manager of managers.splice(0)) {
      manager.close()
    }
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('検索中にプロジェクトを並べ替えても、隠れたプロジェクトは元の位置に残る', async () => {
    const { read, useCases } = await createFixture()
    const before = await read()
    const view = await renderCustomMode(useCases)
    await view.search('foo-')
    // `bar-1` は URL が一致するため残り、`bar-3` と `bar-5` が隠れる。
    expect(view.visibleProjectIds()).toEqual(['bar-1', 'foo-2', 'foo-4'])

    await act(async () =>
      view.result.current.handleReorderProjects(['foo-4', 'bar-1', 'foo-2']),
    )
    await view.search('')

    const expected = ['foo-4', 'bar-1', 'bar-3', 'foo-2', 'bar-5']
    const after = await read()
    expect(savedProjects(after)).toEqual(numbered(expected))
    expect(contentWithoutOrder(after)).toEqual(contentWithoutOrder(before))
    expect(view.visibleProjectIds()).toEqual(expected)
    expect(toast.success).toHaveBeenCalledWith(
      'savedTabs.projects.orderUpdated',
    )
  })

  it('検索中に URL を並べ替えても、隠れた URL は元の位置に残る', async () => {
    const { read, useCases } = await createFixture()
    const before = await read()
    const view = await renderCustomMode(useCases)
    await view.search('foo-')
    const card = await renderProjectCard(useCases, view)
    expect(card.urlIds()).toEqual(['foo-b', 'foo-d'])

    await card.drag('foo-b', 'foo-d')
    await view.search('')
    await card.refresh()

    const expected = ['bar-a', 'foo-d', 'bar-c', 'foo-b', 'bar-e']
    const after = await read()
    expect(savedUrls(after)).toEqual(numbered(expected))
    expect(contentWithoutOrder(after)).toEqual(contentWithoutOrder(before))
    expect(card.urlIds()).toEqual(expected)
    // 見えていた URL だけを全件とみなすと、件数と一覧が足りなくなる。
    const project = view.result.current.customProjects.find(
      ({ id }) => id === urlProjectId,
    )
    expect(project?.memberships?.map(({ urlId }) => urlId)).toEqual(expected)
    expect(project?.urls).toBeUndefined()
  })
})
