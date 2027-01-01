// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { savedTabsDefaultUserSettings } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDefaultsDto'
import {
  createSavedTabsPresentationPortsStub,
  createSavedTabsUseCasesStub,
} from '@/contexts/saved-tabs/application/testing/SavedTabsPresentationStubs'
import type { ReorderTabGroupUrlsUseCase } from '@/contexts/saved-tabs/application/use-cases/ReorderTabGroupUrlsUseCase'
import { SavedTabsUseCasesProvider } from '@/contexts/saved-tabs/presentation/controllers/SavedTabsUseCasesContext'

import type { DomainCardContextType } from './DomainCardContext'

const { useDomainCardStateMock, useSortableMock, useDndMonitorMock } =
  vi.hoisted(() => ({
    useDomainCardStateMock: vi.fn(),
    useSortableMock: vi.fn(),
    useDndMonitorMock: vi.fn(),
  }))

vi.mock('@dnd-kit/core', () => ({
  useDndMonitor: (handlers: unknown) => useDndMonitorMock(handlers),
}))

vi.mock('@dnd-kit/sortable', () => ({
  useSortable: (options: unknown) => useSortableMock(options),
}))

vi.mock('@dnd-kit/utilities', () => ({
  CSS: {
    Transform: {
      toString: () => undefined,
    },
  },
}))

vi.mock('../../hooks/useDomainCardState', () => ({
  useDomainCardState: (params: unknown) => useDomainCardStateMock(params),
}))

import { useDomainCard } from './DomainCardContext'
import { DomainCardRoot } from './DomainCardRoot'

const defaultHandlers = {
  handleOpenAllTabs: vi.fn(),
  handleDeleteGroup: vi.fn(),
  handleDeleteUrl: vi.fn(),
  handleOpenTab: vi.fn(),
  handleUpdateUrls: vi.fn(),
}

const Consumer = () => {
  const { visibleSubCategoryCount } = useDomainCard()
  return <div>{visibleSubCategoryCount}</div>
}

const createState = (): DomainCardContextType['state'] => {
  const categorizedUrls: DomainCardContextType['state']['computed']['categorizedUrls'] =
    {
      news: [{ url: 'https://example.com/news', title: 'News' }],
      tech: [{ url: 'https://example.com/tech', title: 'Tech' }],
      empty: [],
    }
  categorizedUrls.__uncategorized = [
    { url: 'https://example.com', title: 'Root' },
  ]

  return {
    collapse: {
      isCollapsed: false,
      setIsCollapsed: vi.fn(),
      userCollapsedState: false,
      setUserCollapsedState: vi.fn(),
    },
    sort: {
      isSortPending: false,
      sortOrder: 'default',
      setSortOrder: vi.fn(),
    },
    categoryReorder: {
      isCategoryReorderMode: false,
      tempCategoryOrder: [],
      allCategoryIds: [],
      handleCategoryDragEnd: vi.fn(),
      handleConfirmCategoryReorder: vi.fn(),
      handleCancelCategoryReorder: vi.fn(),
    },
    computed: {
      categorizedUrls,
    },
    keywordModal: {
      showKeywordModal: false,
      setShowKeywordModal: vi.fn(),
      handleCloseKeywordModal: vi.fn(),
    },
    parentCategories: {
      categories: [],
      handleCreateParentCategory: vi.fn(),
      handleAssignToParentCategory: vi.fn(),
      handleUpdateParentCategories: vi.fn(),
    },
    categoryActions: {
      handleCategoryDelete: vi.fn(),
      handleDeleteAllTabsInCategory: vi.fn(),
    },
    dndMonitorHandlers: {
      onDragStart: vi.fn(),
      onDragEnd: vi.fn(),
      onDragCancel: vi.fn(),
    },
  }
}

describe('DomainCardRoot', () => {
  it('injects production category persistence from the saved-tabs context', () => {
    useSortableMock.mockReturnValue({
      attributes: {},
      listeners: {},
      setNodeRef: vi.fn(),
      transform: null,
      transition: undefined,
    })
    useDomainCardStateMock.mockReturnValue(createState())
    const ports = createSavedTabsPresentationPortsStub()
    const query = vi.fn(async () => {
      throw new Error('Not invoked by this wiring test')
    })
    const useCases = createSavedTabsUseCasesStub({
      getSavedTabsPageData: query,
    })
    render(
      <SavedTabsUseCasesProvider value={{ deps: ports, useCases }}>
        <DomainCardRoot
          group={{
            id: 'group-1',
            domain: 'example.com',
            subCategories: ['news'],
          }}
          settings={savedTabsDefaultUserSettings}
          handlers={defaultHandlers}
          reorderTabGroupUrlsUseCase={vi.fn<ReorderTabGroupUrlsUseCase>()}
        >
          <Consumer />
        </DomainCardRoot>
      </SavedTabsUseCasesProvider>,
    )
    expect(useDomainCardStateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        categoryAssignmentPort: ports.categoryAssignmentPort,
        getSavedTabsPageDataQuery: query,
      }),
    )
    // DnD の読み上げは、この種別を見てドメイングループだけ表示名へ変換する。
    expect(useSortableMock).toHaveBeenCalledWith({
      data: { name: 'example.com', type: 'domain-group' },
      id: 'group-1',
    })
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('親カテゴリ配下では表示中の子カテゴリ数だけをコンテキストに渡す', () => {
    useSortableMock.mockReturnValue({
      attributes: {},
      listeners: {},
      setNodeRef: vi.fn(),
      transform: null,
      transition: undefined,
    })
    useDomainCardStateMock.mockReturnValue(createState())

    render(
      <DomainCardRoot
        group={{
          id: 'group-1',
          domain: 'example.com',
          urls: [{ url: 'https://example.com', title: 'Example' }],
          subCategories: ['news', 'tech', 'empty'],
        }}
        settings={{
          removeTabAfterOpen: true,
          removeTabAfterExternalDrop: true,
          focusExistingOpenTab: false,
          protectFavoriteFromAutoRemoval: true,
          excludePatterns: [],
          enableCategories: true,
          autoDeletePeriod: 'never',
          showRelativeSavedTime: false,
          showSavedTime: false,
          clickBehavior: 'saveSameDomainTabs',
          excludePinnedTabs: false,
          openUrlInBackground: true,
          openAllInNewWindow: false,
          confirmDeleteAll: false,
          confirmDeleteEach: false,
          colors: {},
        }}
        categoryId='parent-1'
        handlers={defaultHandlers}
        reorderTabGroupUrlsUseCase={vi.fn<ReorderTabGroupUrlsUseCase>()}
      >
        <Consumer />
      </DomainCardRoot>,
    )

    const root = screen.getByTestId('domain-scroll-target')
    expect(root?.style.contentVisibility).toBe('auto')
    expect(root?.style.containIntrinsicSize).toBe('360px')
    expect(screen.getByText('2')).toBeTruthy()
  })

  it('親カテゴリ配下でない場合は子カテゴリ数を 0 にする', () => {
    useSortableMock.mockReturnValue({
      attributes: {},
      listeners: {},
      setNodeRef: vi.fn(),
      transform: null,
      transition: undefined,
    })
    useDomainCardStateMock.mockReturnValue(createState())

    render(
      <DomainCardRoot
        group={{
          id: 'group-1',
          domain: 'example.com',
          urls: [{ url: 'https://example.com', title: 'Example' }],
          subCategories: ['news', 'tech', 'empty'],
        }}
        settings={{
          removeTabAfterOpen: true,
          removeTabAfterExternalDrop: true,
          focusExistingOpenTab: false,
          protectFavoriteFromAutoRemoval: true,
          excludePatterns: [],
          enableCategories: true,
          autoDeletePeriod: 'never',
          showRelativeSavedTime: false,
          showSavedTime: false,
          clickBehavior: 'saveSameDomainTabs',
          excludePinnedTabs: false,
          openUrlInBackground: true,
          openAllInNewWindow: false,
          confirmDeleteAll: false,
          confirmDeleteEach: false,
          colors: {},
        }}
        handlers={defaultHandlers}
        reorderTabGroupUrlsUseCase={vi.fn<ReorderTabGroupUrlsUseCase>()}
      >
        <Consumer />
      </DomainCardRoot>,
    )

    expect(screen.getByText('0')).toBeTruthy()
  })
})

const FavoriteConsumer = () => {
  const { state, favoriteFilter } = useDomainCard()
  const toggle = () => favoriteFilter?.setOnly(!favoriteFilter.only)
  return (
    <>
      <button type='button' onClick={toggle}>
        Filter favorites
      </button>
      <div data-testid='visible-favorites'>
        {Object.values(state.computed.categorizedUrls)
          .flat()
          .map(({ title }) => title)
          .join(',')}
      </div>
    </>
  )
}

describe('favorite filter category safety', () => {
  it('filters only the display projection, keeping the complete category state for persistence', async () => {
    useSortableMock.mockReturnValue({
      attributes: {},
      listeners: {},
      setNodeRef: vi.fn(),
    })
    const state = createState()
    state.computed.categorizedUrls.news = [
      { url: 'https://example.com/news', title: 'News', isFavorite: true },
    ]
    useDomainCardStateMock.mockReturnValue(state)
    const group = {
      id: 'group-1',
      domain: 'example.com',
      subCategories: ['news', 'tech'],
      urls: Object.values(state.computed.categorizedUrls).flat(),
    }
    render(
      <DomainCardRoot
        group={group}
        settings={savedTabsDefaultUserSettings}
        handlers={defaultHandlers}
        reorderTabGroupUrlsUseCase={vi.fn()}
      >
        <FavoriteConsumer />
      </DomainCardRoot>,
    )
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Filter favorites' }))
    expect(screen.getByTestId('visible-favorites')).toHaveTextContent('News')
    expect(screen.getByTestId('visible-favorites')).not.toHaveTextContent(
      'Tech',
    )
    expect(useDomainCardStateMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ group }),
    )
    expect(state.computed.categorizedUrls.tech).toHaveLength(1)
    cleanup()
  })
})
