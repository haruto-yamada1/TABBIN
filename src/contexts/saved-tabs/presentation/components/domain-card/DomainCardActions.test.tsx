// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { handleSaveKeywordMock, useDomainCardMock, useSavedTabsUseCasesMock } =
  vi.hoisted(() => ({
    handleSaveKeywordMock: vi.fn(),
    useDomainCardMock: vi.fn(),
    useSavedTabsUseCasesMock: vi.fn(),
  }))

vi.mock(
  '@/contexts/saved-tabs/presentation/controllers/SavedTabsUseCasesContext',
  () => ({
    useSavedTabsUseCases: useSavedTabsUseCasesMock,
  }),
)

const createContext = (
  options: {
    confirmDeleteAll?: boolean
    isReorderMode?: boolean
    searchQuery?: string
    showKeywordModal?: boolean
    urls?: { title: string; url: string }[]
    handleDeleteGroup?: ReturnType<typeof vi.fn>
    handleDeleteUrls?: ReturnType<typeof vi.fn>
    handleOpenAllTabs?: ReturnType<typeof vi.fn>
    setShowKeywordModal?: ReturnType<typeof vi.fn>
  } = {},
) => ({
  state: {
    keywordModal: {
      showKeywordModal: options.showKeywordModal ?? false,
      setShowKeywordModal: options.setShowKeywordModal ?? vi.fn(),
      handleCloseKeywordModal: vi.fn(),
    },
    parentCategories: {
      categories: [],
      handleCreateParentCategory: vi.fn(),
      handleAssignToParentCategory: vi.fn(),
      handleUpdateParentCategories: vi.fn(),
    },
    categoryActions: { handleCategoryDelete: vi.fn() },
  },
  group: {
    id: 'group-1',
    domain: 'example.com',
    urls: options.urls,
  },
  settings: { confirmDeleteAll: options.confirmDeleteAll ?? false },
  isReorderMode: options.isReorderMode ?? false,
  searchQuery: options.searchQuery ?? '',
  handlers: {
    handleOpenAllTabs: options.handleOpenAllTabs ?? vi.fn(),
    handleDeleteGroup: options.handleDeleteGroup ?? vi.fn(),
    handleDeleteUrls: options.handleDeleteUrls,
  },
})

const domainCardMessages: Record<string, string> = {
  'savedTabs.accessibility.nounAction': '「{{target}}」の{{action}}',
  'savedTabs.manageSubcategories': '子カテゴリ管理',
  'savedTabs.openAll': 'すべて開く',
  'savedTabs.openAllTabs': 'すべてのタブを開く',
  'savedTabs.deleteAll': 'すべて削除',
  'savedTabs.deleteAllTabs': 'すべてのタブを削除',
  'savedTabs.openAllConfirmTitle': '開く確認',
  'savedTabs.openAllConfirmDescriptionWithName':
    '「{{name}}」のタブ{{count}}件を開きます。続行しますか？',
  'savedTabs.deleteAllTitle': '{{itemName}}をすべて削除しますか？',
  'savedTabs.domain.deleteAllItemName': 'このドメインのタブ',
  'savedTabs.deleteAllConfirmDescriptionWithCount':
    '「{{categoryName}}」のタブ{{count}}件をすべて削除します。この操作は元に戻せません。',
  'common.cancel': 'キャンセル',
  'common.open': '開く',
  'common.delete': '削除',
}

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  TooltipContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}))

vi.mock('@/components/ui/alert-dialog', () => ({
  AlertDialog: ({
    open,
    children,
  }: {
    open: boolean
    children: React.ReactNode
  }) => (open ? <div>{children}</div> : null),
  AlertDialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AlertDialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AlertDialogTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AlertDialogDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AlertDialogFooter: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => (
    <button type='button'>{children}</button>
  ),
  AlertDialogAction: ({
    children,
    onClick,
  }: {
    children: React.ReactNode
    onClick?: () => void
  }) => (
    <button onClick={onClick} type='button'>
      {children}
    </button>
  ),
}))

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({
    t: (key: string, _fallback?: string, values?: Record<string, string>) => {
      const template = domainCardMessages[key] ?? key
      return template.replaceAll(
        /\{\{(\w+)\}\}/g,
        (_, token) => values?.[token] ?? '',
      )
    },
  }),
}))

vi.mock(
  '@/contexts/saved-tabs/presentation/components/CategoryKeywordModal',
  () => ({
    CategoryKeywordModal: ({
      onSave,
    }: {
      onSave: (domain: string, category: string, keyword: string) => void
    }) => (
      <button
        onClick={() => onSave('example.com', 'Docs', 'guide')}
        type='button'
      >
        save keywords
      </button>
    ),
  }),
)

vi.mock('@/contexts/saved-tabs/presentation/lib/category-keywords', () => ({
  handleSaveKeyword: handleSaveKeywordMock,
}))

vi.mock('./DomainCardContext', () => ({
  useDomainCard: useDomainCardMock,
}))

import { DomainCardActions } from './DomainCardActions'

const OPEN_ALL_LABEL = '「example.com」のすべてのタブを開く'
const MANAGE_SUBCATEGORIES_LABEL = '「example.com」の子カテゴリ管理'
const DELETE_ALL_LABEL = '「example.com」のすべてのタブを削除'

const getManageButton = () =>
  screen.getByRole('button', { name: MANAGE_SUBCATEGORIES_LABEL })
const getDeleteAllButton = () =>
  screen.getByRole('button', { name: DELETE_ALL_LABEL })

describe('DomainCardActions', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    useSavedTabsUseCasesMock.mockReturnValue(null)
  })

  it('検索中のすべて削除は表示中URLだけを削除する', async () => {
    const user = userEvent.setup()
    const handleDeleteUrls = vi.fn().mockResolvedValue(undefined)
    const handleDeleteGroup = vi.fn()

    useDomainCardMock.mockReturnValue({
      state: {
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
        },
      },
      group: {
        id: 'group-1',
        domain: 'example.com',
        urls: [{ url: 'https://example.com/docs', title: 'Docs' }],
      },
      settings: { confirmDeleteAll: false },
      isReorderMode: false,
      searchQuery: 'docs',
      handlers: {
        handleOpenAllTabs: vi.fn(),
        handleDeleteGroup,
        handleDeleteUrls,
      },
    })

    render(<DomainCardActions />)

    await user.click(getDeleteAllButton())

    await waitFor(() => {
      expect(handleDeleteUrls).toHaveBeenCalledWith('group-1', [
        'https://example.com/docs',
      ])
    })

    expect(handleDeleteGroup).not.toHaveBeenCalled()
  })

  it.each([
    { disabled: true, isReorderMode: true, searchQuery: 'docs' },
    { disabled: false, isReorderMode: false, searchQuery: 'docs' },
    { disabled: false, isReorderMode: true, searchQuery: '' },
    { disabled: false, isReorderMode: true, searchQuery: '  ' },
  ])(
    'サイトのすべて削除は、検索中で並び替えが未確定の間だけ押せない: 検索「$searchQuery」・並び替え中 $isReorderMode (#1277)',
    ({ disabled, isReorderMode, searchQuery }) => {
      useDomainCardMock.mockReturnValue(
        createContext({
          isReorderMode,
          searchQuery,
          urls: [{ title: 'Docs', url: 'https://example.com/docs' }],
        }),
      )

      render(<DomainCardActions />)

      expect(getDeleteAllButton().hasAttribute('disabled')).toBe(disabled)
    },
  )

  it('未検索時のすべて削除は group 削除を使う', async () => {
    const user = userEvent.setup()
    const handleDeleteUrls = vi.fn().mockResolvedValue(undefined)
    const handleDeleteGroup = vi.fn()

    useDomainCardMock.mockReturnValue({
      state: {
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
        },
      },
      group: {
        id: 'group-1',
        domain: 'example.com',
        urls: [{ url: 'https://example.com/docs', title: 'Docs' }],
      },
      settings: { confirmDeleteAll: false },
      isReorderMode: false,
      searchQuery: '',
      handlers: {
        handleOpenAllTabs: vi.fn(),
        handleDeleteGroup,
        handleDeleteUrls,
      },
    })

    render(<DomainCardActions />)

    await user.click(getDeleteAllButton())

    expect(handleDeleteGroup).toHaveBeenCalledWith('group-1')
    expect(handleDeleteUrls).not.toHaveBeenCalled()
  })

  it('管理・すべて開く・すべて削除を、他の見出しと同じ順で直接表示する', () => {
    useDomainCardMock.mockReturnValue(
      createContext({
        urls: [{ title: 'Docs', url: 'https://example.com/docs' }],
      }),
    )

    render(<DomainCardActions />)

    const buttons = screen.getAllByRole('button')
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      MANAGE_SUBCATEGORIES_LABEL,
      OPEN_ALL_LABEL,
      DELETE_ALL_LABEL,
    ])
    expect(
      buttons.some((button) => button.getAttribute('aria-haspopup') === 'menu'),
    ).toBe(false)
  })

  it('画面案内が参照する data-tour を管理と開くボタンに付ける', () => {
    useDomainCardMock.mockReturnValue(createContext({ urls: [] }))

    render(<DomainCardActions />)

    expect(getManageButton().dataset.tour).toBe('academy-child-categories')
    expect(
      screen.getByRole('button', { name: OPEN_ALL_LABEL }).dataset.tour,
    ).toBe('academy-restore-tabs')
  })

  it('キーボード操作のみで子カテゴリ管理へ到達できる', async () => {
    const user = userEvent.setup()
    const setShowKeywordModal = vi.fn()
    useDomainCardMock.mockReturnValue(
      createContext({
        setShowKeywordModal,
        urls: [{ title: 'Docs', url: 'https://example.com/docs' }],
      }),
    )

    render(<DomainCardActions />)
    await user.tab()
    expect(getManageButton()).toHaveFocus()
    await user.keyboard('{Enter}')

    expect(setShowKeywordModal).toHaveBeenCalledWith(true)
  })

  it('キーボード操作のみですべて削除へ到達できる', async () => {
    const user = userEvent.setup()
    const handleDeleteGroup = vi.fn()
    useDomainCardMock.mockReturnValue(
      createContext({
        handleDeleteGroup,
        urls: [{ title: 'Docs', url: 'https://example.com/docs' }],
      }),
    )

    render(<DomainCardActions />)
    await user.tab()
    await user.tab()
    await user.tab()
    expect(getDeleteAllButton()).toHaveFocus()
    await user.keyboard('{Enter}')

    expect(handleDeleteGroup).toHaveBeenCalledWith('group-1')
  })

  it('子カテゴリ管理ボタンで keyword modal を toggle する', async () => {
    const user = userEvent.setup()
    const setShowKeywordModal = vi.fn()
    useDomainCardMock.mockReturnValue(
      createContext({
        setShowKeywordModal,
        urls: [{ title: 'Docs', url: 'https://example.com/docs' }],
      }),
    )

    render(<DomainCardActions />)
    await user.click(getManageButton())

    expect(setShowKeywordModal).toHaveBeenCalledWith(true)
  })

  it('少数 URL は即時に開き、並び替えモードではログを残す', async () => {
    const user = userEvent.setup()
    const handleOpenAllTabs = vi.fn()
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const urls = [{ title: 'Docs', url: 'https://example.com/docs' }]
    useDomainCardMock.mockReturnValue(
      createContext({ handleOpenAllTabs, isReorderMode: true, urls }),
    )

    render(<DomainCardActions />)
    await user.click(
      screen.getByRole('button', {
        name: '「example.com」のすべてのタブを開く',
      }),
    )

    expect(handleOpenAllTabs).toHaveBeenCalledWith(urls)
    expect(log).toHaveBeenCalled()
  })

  it('大量 URL は確認後に開く', async () => {
    const user = userEvent.setup()
    const handleOpenAllTabs = vi.fn()
    const urls = Array.from({ length: 10 }, (_, index) => ({
      title: `Tab ${index}`,
      url: `https://example.com/${index}`,
    }))
    useDomainCardMock.mockReturnValue(
      createContext({ handleOpenAllTabs, isReorderMode: true, urls }),
    )
    vi.spyOn(console, 'log').mockImplementation(() => undefined)

    render(<DomainCardActions />)
    await user.click(
      screen.getByRole('button', {
        name: '「example.com」のすべてのタブを開く',
      }),
    )
    await user.click(screen.getByRole('button', { name: '開く' }))

    expect(handleOpenAllTabs).toHaveBeenCalledWith(urls)
  })

  it('削除確認後に group を削除し、並び替えモードではログを残す', async () => {
    const user = userEvent.setup()
    const handleDeleteGroup = vi.fn()
    useDomainCardMock.mockReturnValue(
      createContext({
        confirmDeleteAll: true,
        handleDeleteGroup,
        isReorderMode: true,
        urls: [],
      }),
    )
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)

    render(<DomainCardActions />)
    await user.click(getDeleteAllButton())
    expect(
      screen.getByText('このドメインのタブをすべて削除しますか？'),
    ).toBeTruthy()
    expect(handleDeleteGroup).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '削除' }))

    expect(handleDeleteGroup).toHaveBeenCalledWith('group-1')
    expect(log).toHaveBeenCalled()
  })

  it('空のお気に入りフィルタで隠れている group を削除しない', async () => {
    const user = userEvent.setup()
    const handleDeleteGroup = vi.fn()
    const handleDeleteUrls = vi.fn()
    useDomainCardMock.mockReturnValue({
      ...createContext({ handleDeleteGroup, handleDeleteUrls, urls: [] }),
      favoriteFilter: { only: true, hasFavorites: false, setOnly: vi.fn() },
    })
    render(<DomainCardActions />)
    await user.click(getDeleteAllButton())
    expect(handleDeleteGroup).not.toHaveBeenCalled()
    expect(handleDeleteUrls).not.toHaveBeenCalled()
  })

  it('検索中でも URL が無ければ group 削除へ fallback する', async () => {
    const user = userEvent.setup()
    const handleDeleteGroup = vi.fn()
    useDomainCardMock.mockReturnValue(
      createContext({ handleDeleteGroup, searchQuery: 'docs', urls: [] }),
    )

    render(<DomainCardActions />)
    await user.click(getDeleteAllButton())

    expect(handleDeleteGroup).toHaveBeenCalledWith('group-1')
  })

  it('use-case context がある場合だけ keyword 保存を委譲する', async () => {
    const user = userEvent.setup()
    const useCases = { getSavedTabsPageData: vi.fn() }
    useSavedTabsUseCasesMock.mockReturnValue({
      deps: { categoryAssignmentPort: {} },
      useCases,
    })
    useDomainCardMock.mockReturnValue(
      createContext({ showKeywordModal: true, urls: [] }),
    )

    render(<DomainCardActions />)
    await user.click(screen.getByRole('button', { name: 'save keywords' }))

    expect(handleSaveKeywordMock).toHaveBeenCalledWith(
      useCases,
      'example.com',
      'Docs',
      'guide',
    )
  })
})
