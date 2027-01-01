import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import type { ChangeEvent } from 'react'
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest'

import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import { checkPersistenceIntegrity } from '@/contexts/saved-tabs/domain/services/PersistenceIntegrityChecker'
import {
  createIndexedDbSavedTabsUseCases,
  createNativeIndexedDbSavedTabsRuntime,
} from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { createNativeCategoryAssignmentPort } from '@/contexts/saved-tabs/infrastructure/composition/NativeSavedTabsPersistenceAdapters'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { useCategoryKeywordModal } from '@/contexts/saved-tabs/presentation/hooks/useCategoryKeywordModal'
import { useTabData } from '@/contexts/saved-tabs/presentation/hooks/useTabData'
import { handleSaveKeyword } from '@/contexts/saved-tabs/presentation/lib/category-keywords'

import { createBackgroundSavedTabsIndexedDbDataPlane } from './backgroundSavedTabsIndexedDbDataPlane'

const notifications = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: notifications }))
vi.mock('@/features/i18n/context/I18nProvider', () => {
  const t = (key: string) => key
  return { useI18n: () => ({ language: 'ja', t }) }
})

const SITE = 'site.example'
const KEYWORDS = ['alpha', 'beta', 'gamma']
const managers: IndexedDbConnectionManager[] = []

beforeEach(() => {
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: vi.fn(async () => ({})), remove: vi.fn(), set: vi.fn() },
    },
  })
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  for (const manager of managers.splice(0)) {
    manager.close()
  }
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

/** キーワードが3つある子カテゴリ「Docs」を保存し、画面を開けるようにする。 */
const createFixture = async () => {
  const indexedDb = new IDBFactory()
  const connect = () => {
    const connectionManager = new IndexedDbConnectionManager({
      databaseName: 'child-category-rename-keywords',
      indexedDb,
    })
    managers.push(connectionManager)
    return {
      connectionManager,
      operationGate: createReadyPersistenceOperationGateStub(),
    }
  }
  const options = connect()
  const reader = new IndexedDbPersistenceSnapshotReader(
    options.connectionManager,
    options.operationGate,
  )
  let id = 0
  let now = 0
  await createBackgroundSavedTabsIndexedDbDataPlane({
    idGenerator: () => `id-${String(++id)}`,
    now: () => ++now,
    readExpiredUrls: async () => reader.readExpiredUrls(),
    readSnapshot: async () => reader.readVerifiedSavedTabsSnapshot(),
    session: createNativeIndexedDbSavedTabsRuntime(options).session,
  }).saveTabs([
    { title: 'Alpha page', url: `https://${SITE}/alpha` },
    { title: 'Delta page', url: `https://${SITE}/delta` },
  ])
  const read = async () => {
    const { savedTabs } = await reader.readVerifiedSavedTabsSnapshot()
    expect(checkPersistenceIntegrity(savedTabs).issues).toEqual([])
    return savedTabs
  }
  const site = (await read()).collections.find(
    ({ definition }) => definition.type === 'domain',
  )
  assert.isDefined(site)
  const setup = createIndexedDbSavedTabsUseCases(options)
  await setup.setCategoryKeywords({
    categoryName: 'Docs',
    keywords: KEYWORDS,
    tabGroupId: site.id,
  })
  await setup.setCategoryKeywords({
    categoryName: 'Other',
    keywords: ['other'],
    tabGroupId: site.id,
  })

  /** 実際の画面状態・use case・IndexedDB 実装をつないだ管理画面を開く。 */
  const openScreen = async () => {
    const screenOptions = connect()
    const useCases = createIndexedDbSavedTabsUseCases(screenOptions)
    const native = createNativeIndexedDbSavedTabsRuntime(screenOptions)
    const deps = {
      categoryAssignmentPort: {
        saveParentCategories: vi.fn(),
        saveTabGroups: async (
          ...args: Parameters<
            ReturnType<
              typeof createNativeCategoryAssignmentPort
            >['saveTabGroups']
          >
        ) =>
          native.session.run(async (state) =>
            createNativeCategoryAssignmentPort(
              state,
              native.deps,
            ).saveTabGroups(...args),
          ),
      },
      getSavedTabsPageDataQuery: useCases.getSavedTabsPageData,
    }
    const tabData = renderHook(() =>
      useTabData({
        getSavedTabsPageDataQuery: useCases.getSavedTabsPageData,
        getSavedTabsQuery: useCases.getSavedTabs,
        loadTabGroupsWithUrlsUseCase: useCases.loadTabGroupsWithUrls,
        onCategoriesLoaded: vi.fn(),
        onSettingsLoaded: vi.fn(),
        repairTabGroupParentCategoryIdsUseCase:
          useCases.repairTabGroupParentCategoryIds,
      }),
    ).result
    await waitFor(() =>
      expect(tabData.current.tabGroupsWithUrls).toHaveLength(1),
    )
    const shownGroup = () => {
      const [group] = tabData.current.tabGroupsWithUrls
      assert.isDefined(group)
      return group
    }
    const modal = renderHook(
      ({ group }) =>
        useCategoryKeywordModal({
          deps,
          group,
          initialParentCategories: [],
          isOpen: true,
          onDeleteCategory: vi.fn(),
          onSave: async (...args) => handleSaveKeyword(useCases, ...args),
        }),
      { initialProps: { group: shownGroup() } },
    )
    const state = () => modal.result.current
    return {
      addKeyword: async (keyword: string) => {
        act(() => {
          state().keywords.setNewKeyword(keyword)
        })
        await act(async () => {
          await state().keywords.handleAddKeyword()
        })
      },
      addSubCategory: async (name: string) => {
        act(() => {
          state().subcategory.handleSubCategoryNameChange({
            target: { value: name },
          } as ChangeEvent<HTMLInputElement>)
        })
        await act(async () => state().subcategory.handleAddSubCategory())
      },
      /** 保存データの変更通知を受けて、画面が一覧を読み直した状態にする。 */
      refresh: async () => {
        await act(async () => {
          await tabData.current.refreshTabGroupsWithUrls()
        })
        modal.rerender({ group: shownGroup() })
      },
      rename: async (name: string) => {
        act(() => {
          state().rename.handleStartRenaming()
        })
        act(() => {
          state().rename.handleRenameCategoryNameChange({
            target: { value: name },
          } as ChangeEvent<HTMLInputElement>)
        })
        await act(async () => state().rename.handleSaveRenaming())
      },
      state,
    }
  }

  return {
    openScreen,
    savedKeywords: async () =>
      Object.fromEntries(
        (await read()).categories.map(({ keywords, name }) => [name, keywords]),
      ),
    /** 「分類先のカテゴリ名 → ページ名」。 */
    savedAssignments: async () => {
      const { categories, memberships, urls } = await read()
      return Object.fromEntries(
        memberships.map(({ categoryId, urlId }) => [
          urls.find((url) => url.id === urlId)?.title,
          categories.find((category) => category.id === categoryId)?.name,
        ]),
      )
    },
  }
}

describe('子カテゴリの改名後にキーワードを足す (#1348)', () => {
  it('改名の直後も、読み直した後も、以前のキーワードを表示する', async () => {
    const { openScreen, savedKeywords } = await createFixture()
    const screen = await openScreen()
    expect(screen.state().keywords.keywords).toEqual(KEYWORDS)

    await screen.rename('Guides')

    expect(screen.state().subcategory.activeCategory).toBe('Guides')
    expect(screen.state().keywords.keywords).toEqual(KEYWORDS)
    await screen.refresh()
    expect(screen.state().keywords.keywords).toEqual(KEYWORDS)
    expect(await savedKeywords()).toEqual({
      Guides: KEYWORDS,
      Other: ['other'],
    })
  })

  it.each([
    ['読み直す前', false],
    ['読み直した後', true],
  ])(
    '改名して、画面を%sに足しても、以前のキーワードが残る',
    async (_name, refreshFirst) => {
      const { openScreen, savedAssignments, savedKeywords } =
        await createFixture()
      const screen = await openScreen()
      await screen.rename('Guides')
      if (refreshFirst) {
        await screen.refresh()
      }

      await screen.addKeyword('delta')

      expect(screen.state().keywords.keywords).toEqual([...KEYWORDS, 'delta'])
      expect(await savedKeywords()).toEqual({
        Guides: [...KEYWORDS, 'delta'],
        Other: ['other'],
      })
      // 足したキーワードでの自動分類も、これまでどおり働く。
      expect(await savedAssignments()).toEqual({
        'Alpha page': 'Guides',
        'Delta page': 'Guides',
      })
      expect(notifications.error).not.toHaveBeenCalled()
    },
  )

  it('別の画面で足したキーワードを、古い一覧で上書きしない', async () => {
    const { openScreen, savedKeywords } = await createFixture()
    const mine = await openScreen()
    const theirs = await openScreen()
    await theirs.addKeyword('theirs')

    await mine.addKeyword('mine')

    expect((await savedKeywords()).Docs).toEqual([
      ...KEYWORDS,
      'theirs',
      'mine',
    ])
    await mine.refresh()
    expect(mine.state().keywords.keywords).toEqual([
      ...KEYWORDS,
      'theirs',
      'mine',
    ])
  })

  it('新しく作った子カテゴリに、直前のカテゴリのキーワードを引き継がない', async () => {
    const { openScreen, savedKeywords } = await createFixture()
    const screen = await openScreen()

    await screen.addSubCategory('Fresh')

    expect(screen.state().keywords.keywords).toEqual([])
    await screen.addKeyword('fresh')
    expect(await savedKeywords()).toEqual({
      Docs: KEYWORDS,
      Fresh: ['fresh'],
      Other: ['other'],
    })
  })

  it('別の画面で改名された子カテゴリへ足すと、古い名前で作り直さずに失敗を知らせる', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { openScreen, savedKeywords } = await createFixture()
    const mine = await openScreen()
    const theirs = await openScreen()
    await theirs.rename('Guides')

    await mine.addKeyword('mine')

    expect(await savedKeywords()).toEqual({
      Guides: KEYWORDS,
      Other: ['other'],
    })
    expect(mine.state().keywords.keywords).toEqual(KEYWORDS)
    expect(notifications.error).toHaveBeenCalledTimes(1)
  })
})
