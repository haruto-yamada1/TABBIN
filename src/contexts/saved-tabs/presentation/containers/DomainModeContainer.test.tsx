// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AddDomainToParentCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/AddDomainToParentCategoryUseCase'
import type { DeleteParentCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/DeleteParentCategoryUseCase'
import type { RemoveDomainFromParentCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/RemoveDomainFromParentCategoryUseCase'
import type { RenameParentCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/RenameParentCategoryUseCase'
import type { ReorderTabGroupUrlsUseCase } from '@/contexts/saved-tabs/application/use-cases/ReorderTabGroupUrlsUseCase'
import { SavedTabsScrollControls } from '@/contexts/saved-tabs/presentation/components/SavedTabsScrollControls'
import { getRelativeScrollTarget } from '@/contexts/saved-tabs/presentation/lib/scroll-controls'
import type {
  SavedTabsParentCategoryDto as ParentCategory,
  SavedTabsTabGroupDto as TabGroup,
  SavedTabsUserSettingsDto as UserSettingsDto,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

const domainModeI18nState = vi.hoisted(() => ({
  language: 'ja' as 'en' | 'ja',
}))

vi.mock('@dnd-kit/core', () => ({
  DndContext: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  closestCenter: 'closestCenter',
  KeyboardSensor: {},
  PointerSensor: {},
  useSensor: (sensor: unknown, options: unknown) => ({ sensor, options }),
  useSensors: (...sensors: unknown[]) => sensors,
}))

vi.mock('@dnd-kit/sortable', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...(actual as object),
    SortableContext: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    verticalListSortingStrategy: 'verticalListSortingStrategy',
    useSortable: () => ({
      attributes: {},
      listeners: {},
      setNodeRef: vi.fn(),
      setActivatorNodeRef: vi.fn(),
      transform: null,
      transition: undefined,
      isDragging: false,
      index: 0,
    }),
  }
})

vi.mock('@/components/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  TooltipContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}))

vi.mock('@/features/i18n/context/I18nProvider', async () => {
  const { getMessages } = await vi.importActual<
    // eslint-disable-next-line typescript/consistent-type-imports
    typeof import('@/features/i18n/messages')
  >('@/features/i18n/messages')

  return {
    useI18n: () => ({
      language: domainModeI18nState.language,
      t: (key: string, fallback?: string, values?: Record<string, string>) => {
        const messages = getMessages(domainModeI18nState.language)
        const template =
          messages[key as keyof typeof messages] ?? fallback ?? key
        return template.replaceAll(
          /\{\{(\w+)\}\}/g,
          (_, token) => values?.[token] ?? '',
        )
      },
    }),
  }
})

vi.mock('@/contexts/saved-tabs/presentation/components/CategoryGroup', () => ({
  CategoryGroup: ({
    category,
    domains,
    handleMoveDomainToCategory,
  }: {
    category: ParentCategory
    domains: TabGroup[]
    handleMoveDomainToCategory: (
      domainId: string,
      fromCategoryId: string | null,
      toCategoryId: string,
    ) => Promise<void>
  }) => (
    <div>
      <span>category-group:{category.name}</span>
      <span>domain-count:{domains.length}</span>
      <button
        type='button'
        onClick={() =>
          void handleMoveDomainToCategory('domain-1', category.id, 'target')
        }
      >
        move-domain
      </button>
    </div>
  ),
}))

vi.mock(
  '@/contexts/saved-tabs/presentation/components/SortableDomainCard',
  () => ({
    SortableDomainCard: ({
      group,
      settings,
    }: {
      group: TabGroup
      settings: UserSettingsDto
    }) => (
      <div
        data-testid='domain-card'
        data-saved-time={String(settings.showSavedTime)}
        data-relative-time={String(settings.showRelativeSavedTime)}
      >
        sortable-domain-card:{group.domain}
      </div>
    ),
  }),
)

import { DomainModeContainer } from './DomainModeContainer'

const defaultSettings: UserSettingsDto = {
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
}

const createProps = () => ({
  state: {
    hasVisibleCategoryGroups: false,
    isCategoryReorderMode: false,
    isLoading: false,
    isUncategorizedReorderMode: false,
    shouldShowUncategorizedList: false,
    shouldShowUncategorizedSectionHeader: false,
  },
  settings: defaultSettings,
  categories: [] as ParentCategory[],
  categorized: {} as Record<string, TabGroup[]>,
  categoryOrderForDisplay: [] as string[],
  tabGroups: [] as TabGroup[],
  searchQuery: '',
  sensors: [],
  handleCategoryDragEnd: vi.fn(),
  handleOpenAllTabs: vi.fn(),
  handleDeleteGroup: vi.fn(),
  handleDeleteGroups: vi.fn(),
  handleDeleteUrl: vi.fn(),
  handleDeleteUrls: vi.fn(),
  handleDeleteVisibleUrls: vi.fn(),
  handleOpenTab: vi.fn(),
  handleUpdateUrls: vi.fn(),
  handleUpdateDomainsOrder: vi.fn(),
  handleMoveDomainToCategory: vi.fn(),
  handleDeleteCategory: vi.fn(),
  handleCancelUncategorizedReorder: vi.fn(),
  handleConfirmUncategorizedReorder: vi.fn(),
  uncategorizedForDisplay: [] as TabGroup[],
  handleUncategorizedDragEnd: vi.fn(),
  hasContentTabGroupsCount: 0,
  reorderTabGroupUrlsUseCase: vi.fn<ReorderTabGroupUrlsUseCase>(),
  renameParentCategoryUseCase: vi.fn<RenameParentCategoryUseCase>(),
  addDomainToParentCategory: vi.fn<AddDomainToParentCategoryUseCase>(),
  removeDomainFromParentCategory:
    vi.fn<RemoveDomainFromParentCategoryUseCase>(),
  categoryManagementModalDeps: {
    categoryAssignmentPort: {
      saveParentCategories: vi.fn(),
      saveTabGroups: vi.fn(),
    },
    getSavedTabsPageDataQuery: vi.fn(),
  },
  categoryManagementModalUseCases: {
    addDomainToParentCategory: vi.fn<AddDomainToParentCategoryUseCase>(),
    removeDomainFromParentCategory:
      vi.fn<RemoveDomainFromParentCategoryUseCase>(),
    renameParentCategory: vi.fn<RenameParentCategoryUseCase>(),
    deleteParentCategory: vi.fn<DeleteParentCategoryUseCase>(),
  },
})

const uncategorizedGroups: TabGroup[] = [
  {
    id: 'group-1',
    domain: 'example.com',
    urls: [
      { url: 'https://example.com/a', title: 'A' },
      { url: 'https://example.com/b', title: 'B' },
    ],
  },
  {
    id: 'group-2',
    domain: 'sample.com',
    urls: [{ url: 'https://sample.com/a', title: 'C' }],
  },
]

describe('DomainModeContainer', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.clearAllMocks()
    domainModeI18nState.language = 'ja'
  })

  it('未分類ドメインへ親子の日時設定と変更を渡す', () => {
    const props = {
      ...createProps(),
      state: { ...createProps().state, shouldShowUncategorizedList: true },
      uncategorizedForDisplay: uncategorizedGroups,
    }
    const view = render(<DomainModeContainer {...props} />)
    for (const [parent, child] of [
      [true, false],
      [true, true],
      [false, true],
      [false, false],
    ]) {
      view.rerender(
        <DomainModeContainer
          {...props}
          settings={{
            ...defaultSettings,
            showSavedTime: Boolean(parent),
            showRelativeSavedTime: Boolean(child),
          }}
        />,
      )
      for (const card of screen.getAllByTestId('domain-card')) {
        expect(card).toHaveAttribute('data-saved-time', String(parent))
        expect(card).toHaveAttribute('data-relative-time', String(child))
      }
    }
  })

  it('タブが 0 件のときは「タブを選択」を表示しない', () => {
    render(
      <DomainModeContainer
        {...createProps()}
        handleDeleteSelectedUrls={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'タブを選択' }),
    ).not.toBeInTheDocument()
  })

  it('タブがあるときは「タブを選択」を表示する', () => {
    render(
      <DomainModeContainer
        {...createProps()}
        handleDeleteSelectedUrls={vi.fn()}
        state={{
          ...createProps().state,
          shouldShowUncategorizedList: true,
          shouldShowUncategorizedSectionHeader: true,
        }}
        uncategorizedForDisplay={uncategorizedGroups}
        hasContentTabGroupsCount={uncategorizedGroups.length}
      />,
    )

    expect(
      screen.getByRole('button', { name: 'タブを選択' }),
    ).toBeInTheDocument()
  })

  it('renders English empty-state copy when the display language is en', () => {
    domainModeI18nState.language = 'en'

    render(<DomainModeContainer {...createProps()} />)

    expect(screen.getByText('No saved tabs')).toBeTruthy()
    expect(
      screen.getByText(
        'Right-click a tab to save it, or click the extension icon.',
      ),
    ).toBeTruthy()
  })

  it('空状態の CTA からすべて保存ハンドラを呼び、Academy 導線を表示する', async () => {
    const user = userEvent.setup()
    const onSaveAllOpenTabs = vi.fn(async () => {})

    render(
      <DomainModeContainer
        {...createProps()}
        onSaveAllOpenTabs={onSaveAllOpenTabs}
      />,
    )

    expect(screen.getByTestId('saved-tabs-empty-state')).toBeTruthy()
    expect(
      screen.getByRole('link', { name: /Academyで使い方を見る/ }),
    ).toBeTruthy()

    await user.click(
      screen.getByRole('button', { name: /このウィンドウのタブをすべて保存/ }),
    )
    expect(onSaveAllOpenTabs).toHaveBeenCalledTimes(1)
  })

  // 設定だけが残るサイトは保存タブではないため、空状態として扱う (#1347)。
  it.each([
    { searchQuery: '', state: '検索していない' },
    { searchQuery: 'nomatch', state: '検索中' },
  ])(
    '$state: URL 0件のサイトしかなければ保存タブなしとして CTA を表示する',
    ({ searchQuery }) => {
      render(
        <DomainModeContainer
          {...createProps()}
          tabGroups={[
            {
              domain: 'emptied.example',
              id: 'emptied',
              memberships: [],
              parentCategoryId: 'category-1',
              subCategories: ['Docs'],
            },
          ]}
          searchQuery={searchQuery}
          onClearSearch={vi.fn()}
          onSaveAllOpenTabs={vi.fn(async () => {})}
        />,
      )

      expect(screen.queryByText('emptied.example')).toBeNull()
      expect(screen.queryByTestId('search-no-results')).toBeNull()
      expect(screen.getByTestId('saved-tabs-empty-state')).toBeTruthy()
      expect(
        screen.getByRole('button', {
          name: /このウィンドウのタブをすべて保存/,
        }),
      ).toBeTruthy()
    },
  )

  it('空状態ではセクションは広がらず、空表示が画面全体の中央配置になる', () => {
    const { unmount } = render(<DomainModeContainer {...createProps()} />)

    // 空表示は配置基準 (SavedTabsApp の relative なレイアウト) いっぱいに
    // 広がって画面全体の垂直中央に配置される (issue #1131 フォローアップ)。
    // セクションルート自体に testid がないため親要素のクラスで検証する。
    const emptyState = screen.getByTestId('saved-tabs-empty-state')
    expect(emptyState).toHaveClass('absolute', 'inset-0', 'pointer-events-none')
    // eslint-disable-next-line testing-library/no-node-access
    expect(emptyState.parentElement).not.toHaveClass('flex-1')
    unmount()

    render(
      <DomainModeContainer
        {...createProps()}
        state={{
          ...createProps().state,
          shouldShowUncategorizedList: true,
          shouldShowUncategorizedSectionHeader: true,
        }}
        uncategorizedForDisplay={uncategorizedGroups}
        hasContentTabGroupsCount={uncategorizedGroups.length}
      />,
    )

    const sectionHeader = screen.getByTestId('uncategorized-section-header')
    // eslint-disable-next-line testing-library/no-node-access
    expect(sectionHeader.parentElement).not.toHaveClass('flex-1')
  })

  it('検索で 0 件のときは保存データなしと区別し、検索語と解除操作を表示する', async () => {
    const user = userEvent.setup()
    const onClearSearch = vi.fn()
    const props = createProps()

    render(
      <DomainModeContainer
        {...props}
        tabGroups={uncategorizedGroups}
        searchQuery='nomatch'
        onClearSearch={onClearSearch}
      />,
    )

    expect(screen.getByTestId('search-no-results')).toBeTruthy()
    expect(screen.getByText('一致する結果がありません')).toBeTruthy()
    expect(
      screen.getByText('「nomatch」に一致する結果はありません。'),
    ).toBeTruthy()
    expect(screen.queryByText('保存されたタブはありません')).toBeNull()

    await user.click(screen.getByRole('button', { name: '検索をクリア' }))
    expect(onClearSearch).toHaveBeenCalledTimes(1)
  })

  it('保存タブがある状態で検索 0 件のときは空状態 CTA を表示しない', () => {
    const props = createProps()
    const onSaveAllOpenTabs = vi.fn(async () => {})

    render(
      <DomainModeContainer
        {...props}
        tabGroups={uncategorizedGroups}
        searchQuery='nomatch'
        onClearSearch={vi.fn()}
        onSaveAllOpenTabs={onSaveAllOpenTabs}
        openTabsRows={[
          {
            id: 'open-nomatch',
            groupId: 'group-1',
            isFavorite: false,
            title: 'nomatch',
            url: 'https://example.com/nomatch',
          },
        ]}
      />,
    )

    // 保存タブに一致がなく開いているタブに一致があるため検索結果なし
    // 案内は出さず従来の空表示になる (issue #890)。
    expect(screen.queryByTestId('search-no-results')).toBeNull()
    expect(screen.getByTestId('saved-tabs-empty-state')).toBeTruthy()
    // 保存タブが 1 件以上あるため CTA は出さない (CodeRabbit 指摘対応)。
    expect(
      screen.queryByRole('button', {
        name: /このウィンドウのタブをすべて保存/,
      }),
    ).toBeNull()
  })

  it('検索 0 件でも解除操作がなければ従来の空表示を使う', () => {
    const props = createProps()

    render(
      <DomainModeContainer
        {...props}
        tabGroups={uncategorizedGroups}
        searchQuery='nomatch'
      />,
    )

    expect(screen.queryByTestId('search-no-results')).toBeNull()
    expect(screen.getByText('保存されたタブはありません')).toBeTruthy()
  })

  it('ドメイン未割り当てのカテゴリだけを整理候補として表示する', async () => {
    const user = userEvent.setup()
    const onDeleteEmptyCategory = vi.fn()
    const props = createProps()

    render(
      <DomainModeContainer
        {...props}
        categories={[
          { collections: [], id: 'empty-1', name: 'Empty One' },
          {
            collections: [{ domain: 'example.com', id: 'domain-1' }],
            id: 'used-1',
            name: 'Used One',
          },
        ]}
        hasContentTabGroupsCount={2}
        onDeleteEmptyCategory={onDeleteEmptyCategory}
      />,
    )

    expect(screen.getByTestId('empty-categories-cleanup')).toBeTruthy()
    expect(screen.getByText('Empty One')).toBeTruthy()
    expect(screen.queryByText('Used One')).toBeNull()

    await user.click(screen.getByRole('button', { name: '削除' }))
    expect(onDeleteEmptyCategory).not.toHaveBeenCalled()
    expect(
      screen.getByText(
        '「Empty One」を削除しますか？割り当てられたドメインはなく、保存したURLは削除されません。',
      ),
    ).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '削除' }))
    expect(onDeleteEmptyCategory).toHaveBeenCalledExactlyOnceWith('empty-1')
  })

  it('保存タブが0件のときは空カテゴリの整理候補を表示しない（空表示と重なるため）', () => {
    const props = createProps()

    render(
      <DomainModeContainer
        {...props}
        categories={[{ collections: [], id: 'empty-1', name: 'Empty One' }]}
        onDeleteEmptyCategory={vi.fn()}
      />,
    )

    expect(screen.getByTestId('saved-tabs-empty-state')).toBeTruthy()
    expect(screen.queryByTestId('empty-categories-cleanup')).toBeNull()
    expect(screen.queryByText('Empty One')).toBeNull()
  })

  it('削除ハンドラがなければ空カテゴリの整理候補を表示しない', () => {
    const props = createProps()

    render(
      <DomainModeContainer
        {...props}
        categories={[{ collections: [], id: 'empty-1', name: 'Empty One' }]}
      />,
    )

    expect(screen.queryByTestId('empty-categories-cleanup')).toBeNull()
  })

  it('renders a spinner-only loading state', () => {
    const props = createProps()

    render(
      <DomainModeContainer
        {...props}
        state={{ ...props.state, isLoading: true }}
      />,
    )

    expect(screen.getByRole('status')).toBeTruthy()
    expect(screen.queryByText('No saved tabs')).toBeNull()
  })

  it('未分類の途中から上の親カテゴリへ移動すると先頭へ戻り、再クリックで前の親カテゴリへ進む', async () => {
    const user = userEvent.setup()
    const scrollContainer = document.createElement('div')
    let scrollTop = 1500
    const scrollTo = vi.fn(({ top }: ScrollToOptions) => {
      scrollTop = top ?? scrollTop
    })
    Object.defineProperties(scrollContainer, {
      scrollHeight: { value: 3000 },
      clientHeight: { value: 600 },
      scrollTop: { get: () => scrollTop },
      scrollTo: { value: scrollTo },
    })
    scrollContainer.getBoundingClientRect = () => ({ top: 0 }) as DOMRect
    document.body.append(scrollContainer)
    render(
      <>
        <section
          aria-label='Previous parent'
          data-saved-tabs-scroll-target='parent'
        />
        <DomainModeContainer
          {...createProps()}
          state={{
            ...createProps().state,
            hasVisibleCategoryGroups: true,
            shouldShowUncategorizedList: true,
            shouldShowUncategorizedSectionHeader: true,
          }}
          uncategorizedForDisplay={uncategorizedGroups}
          hasContentTabGroupsCount={uncategorizedGroups.length}
        />
      </>,
      { container: scrollContainer },
    )
    const header = screen.getByTestId('uncategorized-section-header')
    const previousParent = screen.getByRole('region', {
      name: 'Previous parent',
    })
    // jsdom has no layout: model the real sticky header separately from the
    // section's normal-flow position, 800px below the first parent category.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ top: 800 - scrollTop }) as DOMRect,
    )
    previousParent.getBoundingClientRect = () =>
      ({ top: -scrollTop }) as DOMRect
    header.getBoundingClientRect = () =>
      ({ top: Math.max(0, 800 - scrollTop) }) as DOMRect
    render(
      <SavedTabsScrollControls
        scrollContainerRef={{ current: scrollContainer }}
        viewMode='domain'
      />,
    )
    const previous = screen.getByRole('button', {
      name: '上の親カテゴリへ移動',
    })

    await user.click(previous)
    expect(scrollTo).toHaveBeenLastCalledWith({
      behavior: 'smooth',
      top: 704,
    })
    await user.click(previous)
    expect(scrollTo).toHaveBeenLastCalledWith({ behavior: 'smooth', top: 0 })
    expect(previous).toBeDisabled()

    await user.click(
      screen.getByRole('button', { name: '下の親カテゴリへ移動' }),
    )
    expect(scrollTo).toHaveBeenLastCalledWith({
      behavior: 'smooth',
      top: 704,
    })
    expect(header).toHaveClass(
      'sticky',
      'top-[max(0px,calc(var(--saved-selection-height,0px)-1px))]',
    )
  })

  it('未分類ヘッダーが非表示なら親カテゴリの移動先を作らない', () => {
    const { container } = render(<DomainModeContainer {...createProps()} />)
    container.getBoundingClientRect = () => ({ top: 0 }) as DOMRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 300,
    } as DOMRect)

    expect(getRelativeScrollTarget(container, 'parent', 'next')).toBeNull()
  })

  it('未分類ヘッダーに表示中のタブ数とドメイン数を表示する', () => {
    render(
      <DomainModeContainer
        {...createProps()}
        state={{
          ...createProps().state,
          shouldShowUncategorizedList: true,
          shouldShowUncategorizedSectionHeader: true,
        }}
        uncategorizedForDisplay={uncategorizedGroups}
        hasContentTabGroupsCount={uncategorizedGroups.length}
      />,
    )

    const tabCount = screen.getByText('タブ数 3')
    const domainCount = screen.getByText('ドメイン数 2')

    expect(screen.getByText('未分類のドメイン')).toBeTruthy()
    expect(tabCount).toBeTruthy()
    expect(domainCount).toBeTruthy()
    expect(tabCount.className).toContain('inline-flex')
    expect(tabCount.className).toContain('bg-secondary')
    expect(domainCount.className).toContain('inline-flex')
    expect(domainCount.className).toContain('bg-secondary')
    expect(
      screen.getByRole('button', {
        name: '「未分類のドメイン」のすべてのタブを開く',
      }),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', {
        name: '「未分類のドメイン」のすべてのタブを削除',
      }),
    ).toBeTruthy()
  })

  it('未分類ヘッダーのすべて開くは表示中の未分類タブだけを開く', async () => {
    const user = userEvent.setup()
    const handleOpenAllTabs = vi.fn()

    render(
      <DomainModeContainer
        {...createProps()}
        handleOpenAllTabs={handleOpenAllTabs}
        state={{
          ...createProps().state,
          shouldShowUncategorizedList: true,
          shouldShowUncategorizedSectionHeader: true,
        }}
        uncategorizedForDisplay={uncategorizedGroups}
        hasContentTabGroupsCount={uncategorizedGroups.length}
      />,
    )

    await user.click(
      screen.getByRole('button', {
        name: '「未分類のドメイン」のすべてのタブを開く',
      }),
    )

    expect(handleOpenAllTabs).toHaveBeenCalledWith([
      { url: 'https://example.com/a', title: 'A' },
      { url: 'https://example.com/b', title: 'B' },
      { url: 'https://sample.com/a', title: 'C' },
    ])
  })

  it('未分類ヘッダーのすべて削除は一括削除ハンドラがなければ単体削除にフォールバックする', async () => {
    const user = userEvent.setup()
    const handleDeleteGroup = vi.fn()
    const { handleDeleteGroups: _handleDeleteGroups, ...props } = createProps()

    render(
      <DomainModeContainer
        {...props}
        handleDeleteGroup={handleDeleteGroup}
        state={{
          ...createProps().state,
          shouldShowUncategorizedList: true,
          shouldShowUncategorizedSectionHeader: true,
        }}
        uncategorizedForDisplay={uncategorizedGroups}
        hasContentTabGroupsCount={uncategorizedGroups.length}
      />,
    )

    await user.click(
      screen.getByRole('button', {
        name: '「未分類のドメイン」のすべてのタブを削除',
      }),
    )

    await waitFor(() => {
      expect(handleDeleteGroup).toHaveBeenNthCalledWith(1, 'group-1')
      expect(handleDeleteGroup).toHaveBeenNthCalledWith(2, 'group-2')
    })
  })

  it.each([
    { disabled: true, isReorderMode: true, searchQuery: 'example' },
    { disabled: false, isReorderMode: false, searchQuery: 'example' },
    { disabled: false, isReorderMode: true, searchQuery: '' },
    { disabled: false, isReorderMode: true, searchQuery: '  ' },
  ])(
    '未分類のすべて削除は、検索中で並び替えが未確定の間だけ押せない: 検索「$searchQuery」・並び替え中 $isReorderMode (#1277)',
    ({ disabled, isReorderMode, searchQuery }) => {
      const props = createProps()
      render(
        <DomainModeContainer
          {...props}
          state={{
            ...props.state,
            isUncategorizedReorderMode: isReorderMode,
            shouldShowUncategorizedList: true,
            shouldShowUncategorizedSectionHeader: true,
          }}
          searchQuery={searchQuery}
          uncategorizedForDisplay={uncategorizedGroups}
          hasContentTabGroupsCount={uncategorizedGroups.length}
        />,
      )

      expect(
        screen
          .getByRole('button', {
            name: '「未分類のドメイン」のすべてのタブを削除',
          })
          .hasAttribute('disabled'),
      ).toBe(disabled)
    },
  )

  it('検索中の未分類ヘッダーのすべて削除は表示中URLだけを1回でまとめて削除する (#1277)', async () => {
    const user = userEvent.setup()
    const handleDeleteVisibleUrls = vi.fn().mockResolvedValue(undefined)
    const handleDeleteUrls = vi.fn()
    const handleDeleteGroup = vi.fn()
    const handleDeleteGroups = vi.fn()

    render(
      <DomainModeContainer
        {...createProps()}
        searchQuery='docs'
        handleDeleteVisibleUrls={handleDeleteVisibleUrls}
        handleDeleteUrls={handleDeleteUrls}
        handleDeleteGroup={handleDeleteGroup}
        handleDeleteGroups={handleDeleteGroups}
        state={{
          ...createProps().state,
          shouldShowUncategorizedList: true,
          shouldShowUncategorizedSectionHeader: true,
        }}
        uncategorizedForDisplay={[
          {
            id: 'group-1',
            domain: 'example.com',
            urls: [{ url: 'https://example.com/docs', title: 'Docs' }],
          },
          {
            id: 'group-2',
            domain: 'sample.com',
            urls: [{ url: 'https://sample.com/docs', title: 'Guide' }],
          },
        ]}
        hasContentTabGroupsCount={2}
      />,
    )

    await user.click(
      screen.getByRole('button', {
        name: '「未分類のドメイン」のすべてのタブを削除',
      }),
    )

    expect(handleDeleteVisibleUrls).toHaveBeenCalledExactlyOnceWith([
      {
        id: 'group-1',
        domain: 'example.com',
        urls: [{ url: 'https://example.com/docs', title: 'Docs' }],
      },
      {
        id: 'group-2',
        domain: 'sample.com',
        urls: [{ url: 'https://sample.com/docs', title: 'Guide' }],
      },
    ])
    expect(handleDeleteUrls).not.toHaveBeenCalled()
    expect(handleDeleteGroup).not.toHaveBeenCalled()
    expect(handleDeleteGroups).not.toHaveBeenCalled()
  })

  it('未分類が空の一括削除は削除ハンドラを呼ばない', async () => {
    const handleDeleteGroup = vi.fn()
    const handleDeleteGroups = vi.fn()

    render(
      <DomainModeContainer
        {...createProps()}
        handleDeleteGroup={handleDeleteGroup}
        handleDeleteGroups={handleDeleteGroups}
        state={{
          ...createProps().state,
          hasVisibleCategoryGroups: true,
          shouldShowUncategorizedList: false,
          shouldShowUncategorizedSectionHeader: true,
        }}
        uncategorizedForDisplay={[]}
        hasContentTabGroupsCount={1}
      />,
    )

    const header = screen.getByTestId('uncategorized-section-header')
    expect(header).toHaveClass('mt-6')

    expect(
      screen.queryByRole('button', {
        name: '「未分類のドメイン」のすべてのタブを削除',
      }),
    ).toBeNull()
    expect(handleDeleteGroup).not.toHaveBeenCalled()
    expect(handleDeleteGroups).not.toHaveBeenCalled()
  })

  it('未分類ヘッダーのすべて削除は一括削除ハンドラを優先する', async () => {
    const user = userEvent.setup()
    const handleDeleteGroups = vi.fn().mockResolvedValue(undefined)
    const handleDeleteGroup = vi.fn()

    render(
      <DomainModeContainer
        {...createProps()}
        handleDeleteGroup={handleDeleteGroup}
        handleDeleteGroups={handleDeleteGroups}
        state={{
          ...createProps().state,
          shouldShowUncategorizedList: true,
          shouldShowUncategorizedSectionHeader: true,
        }}
        uncategorizedForDisplay={uncategorizedGroups}
        hasContentTabGroupsCount={2}
      />,
    )

    await user.click(
      screen.getByRole('button', {
        name: '「未分類のドメイン」のすべてのタブを削除',
      }),
    )

    await waitFor(() => {
      expect(handleDeleteGroups).toHaveBeenCalledWith(['group-1', 'group-2'])
    })
    expect(handleDeleteGroup).not.toHaveBeenCalled()
  })

  it('カテゴリあり表示では空カテゴリを飛ばし、移動ハンドラに tabGroups を渡す', async () => {
    const user = userEvent.setup()
    const handleMoveDomainToCategory = vi.fn()
    const domainGroups: TabGroup[] = [
      {
        id: 'domain-1',
        domain: 'example.com',
      },
    ]

    render(
      <DomainModeContainer
        {...createProps()}
        categories={[
          {
            id: 'category-1',
            name: 'Category 1',
            collections: [].map((id, index) => ({
              id,
              domain: [][index] ?? id,
            })),
          },
          {
            id: 'empty-category',
            name: 'Empty',
            collections: [].map((id, index) => ({
              id,
              domain: [][index] ?? id,
            })),
          },
          {
            id: 'missing-groups-category',
            name: 'Missing Groups',
            collections: [].map((id, index) => ({
              id,
              domain: [][index] ?? id,
            })),
          },
        ]}
        categorized={{
          'category-1': domainGroups,
          'empty-category': [],
        }}
        categoryOrderForDisplay={[
          '',
          'missing-category',
          'empty-category',
          'missing-groups-category',
          'category-1',
        ]}
        handleMoveDomainToCategory={handleMoveDomainToCategory}
        state={{
          ...createProps().state,
          hasVisibleCategoryGroups: true,
        }}
        tabGroups={domainGroups}
      />,
    )

    expect(screen.getByText('category-group:Category 1')).toBeTruthy()
    expect(screen.queryByText('category-group:Empty')).toBeNull()

    await user.click(screen.getByText('move-domain'))

    expect(handleMoveDomainToCategory).toHaveBeenCalledWith(
      'domain-1',
      'category-1',
      'target',
      domainGroups,
    )
  })

  it('未分類リストと並び替え確定/取消ボタンを表示して操作できる', async () => {
    const user = userEvent.setup()
    const handleCancelUncategorizedReorder = vi.fn()
    const handleConfirmUncategorizedReorder = vi.fn()

    render(
      <DomainModeContainer
        {...createProps()}
        handleCancelUncategorizedReorder={handleCancelUncategorizedReorder}
        handleConfirmUncategorizedReorder={handleConfirmUncategorizedReorder}
        state={{
          ...createProps().state,
          isUncategorizedReorderMode: true,
          shouldShowUncategorizedList: true,
          shouldShowUncategorizedSectionHeader: true,
        }}
        uncategorizedForDisplay={uncategorizedGroups}
        hasContentTabGroupsCount={2}
      />,
    )

    expect(screen.getByText('sortable-domain-card:example.com')).toBeTruthy()
    expect(screen.getByText('sortable-domain-card:sample.com')).toBeTruthy()

    await user.click(
      screen.getByRole('button', {
        name: '親カテゴリの並び替えをキャンセル',
      }),
    )
    await user.click(
      screen.getByRole('button', { name: '親カテゴリの並び替えを確定' }),
    )

    expect(handleCancelUncategorizedReorder).toHaveBeenCalledOnce()
    expect(handleConfirmUncategorizedReorder).toHaveBeenCalledOnce()
  })

  it.each([{}, { showOpenTabs: true }])(
    '設定%jで「今開いているタブ」をコンテンツ最上部に表示する',
    (setting) => {
      render(
        <DomainModeContainer
          {...createProps()}
          settings={{ ...createProps().settings, ...setting }}
          state={{
            ...createProps().state,
            shouldShowUncategorizedList: true,
            shouldShowUncategorizedSectionHeader: true,
          }}
          uncategorizedForDisplay={uncategorizedGroups}
          openTabsRows={[
            {
              id: 'group-1\u0000https://example.com/a',
              groupId: 'group-1',
              isFavorite: false,
              title: 'A',
              url: 'https://example.com/a',
            },
            {
              id: 'group-2\u0000https://sample.com/c',
              groupId: 'group-2',
              isFavorite: false,
              title: 'C',
              url: 'https://sample.com/c',
            },
          ]}
        />,
      )

      const section = screen.getByTestId('open-tabs-section')
      expect(section).toBeTruthy()
      // 未分類カードより先にレンダリングされること
      const domainCards = screen.getAllByText(
        'sortable-domain-card:example.com',
      )
      const firstDomainCard = domainCards[0]
      if (!firstDomainCard) {
        throw new Error('domain card must be rendered')
      }
      const position = section.compareDocumentPosition(firstDomainCard)
      expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    },
  )

  it.each([{ showOpenTabs: false }])(
    '表示設定が明示OFFなら開いているタブがあっても表示しない: %j',
    (setting) => {
      const props = createProps()
      render(
        <DomainModeContainer
          {...props}
          settings={{ ...props.settings, ...setting }}
          openTabsRows={[
            {
              id: 'open-a',
              groupId: 'group-1',
              isFavorite: false,
              title: 'A',
              url: 'https://example.com/a',
            },
          ]}
        />,
      )
      expect(screen.queryByTestId('open-tabs-section')).toBeNull()
    },
  )

  it('「今開いているタブ」行が空または未指定のときはセクションを出さない', () => {
    const props = createProps()
    const view = render(<DomainModeContainer {...props} />)
    expect(screen.queryByTestId('open-tabs-section')).toBeNull()
    view.rerender(<DomainModeContainer {...props} openTabsRows={[]} />)
    expect(screen.queryByTestId('open-tabs-section')).toBeNull()
  })
})
