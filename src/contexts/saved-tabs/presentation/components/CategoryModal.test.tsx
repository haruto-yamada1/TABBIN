import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// @vitest-environment jsdom
import { SavedTabsResponsiveLayoutProvider } from '@/contexts/saved-tabs/presentation/components/SavedTabsResponsiveLayoutContext'
import type { SavedTabsTabGroupDto as TabGroup } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

import type * as CategorySelectorModule from './category-modal/CategorySelector'

const { categoryModalRootSpy, useCategoryModalContextMock } = vi.hoisted(
  () => ({
    categoryModalRootSpy: vi.fn(),
    useCategoryModalContextMock: vi.fn(),
  }),
)

vi.mock('@/features/i18n/context/I18nProvider', async () => {
  const { getMessages } = await vi.importActual<
    // eslint-disable-next-line typescript/consistent-type-imports
    typeof import('@/features/i18n/messages')
  >('@/features/i18n/messages')

  return {
    useI18n: () => ({
      language: 'ja' as const,
      t: (key: string, fallback?: string, values?: Record<string, string>) => {
        const messages = getMessages('ja')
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

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  TooltipContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}))

vi.mock('@/components/ui/select', () => ({
  Select: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectValue: ({ placeholder }: { placeholder?: string }) => (
    <div>{placeholder}</div>
  ),
  SelectContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectItem: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}))

vi.mock('./category-modal/CategoryModalContext', () => ({
  useCategoryModalContext: useCategoryModalContextMock,
}))

vi.mock('./category-modal/CategoryModalRoot', () => ({
  CategoryModalRoot: ({
    children,
    ...props
  }: {
    children: React.ReactNode
    onClose: () => void
    tabGroups: TabGroup[]
  }) => {
    categoryModalRootSpy(props)
    return <div data-testid='category-modal-root'>{children}</div>
  },
}))

vi.mock('./category-modal/CategoryCreateSection', () => ({
  CategoryCreateSection: () => <div data-testid='category-create-section' />,
}))

vi.mock('./category-modal/CategoryAssignmentGuide', () => ({
  CategoryAssignmentGuide: () => (
    <div data-testid='category-assignment-guide' />
  ),
}))

vi.mock('./category-modal/CategorySelector', () => ({
  CategorySelector: () => <div data-testid='category-selector' />,
}))

vi.mock('./category-modal/DomainSelectionList', () => ({
  DomainSelectionList: () => <div data-testid='domain-selection-list' />,
}))

import { CategoryModal } from './CategoryModal'

describe('CategoryModal', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('CategoryModalRoot に props を渡し、子セクションを描画する', () => {
    const onClose = vi.fn()
    const tabGroups: TabGroup[] = [
      { id: 'group-1', domain: 'example.com', urls: [] },
      { id: 'group-2', domain: 'example.org', urls: [] },
    ]

    const getSavedTabsPageDataQuery = vi.fn(async () => ({
      tabGroups: [],
      parentCategories: [],
      userSettings: {} as never,
    }))

    render(
      <CategoryModal
        getSavedTabsPageDataQuery={getSavedTabsPageDataQuery}
        onClose={onClose}
        tabGroups={tabGroups}
      />,
    )

    expect(categoryModalRootSpy).toHaveBeenCalledTimes(1)
    expect(categoryModalRootSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        getSavedTabsPageDataQuery,
        onClose,
        tabGroups,
      }),
    )

    expect(screen.getByTestId('category-modal-root')).toBeTruthy()
    expect(screen.getByTestId('category-create-section')).toBeTruthy()
    expect(screen.getByTestId('category-selector')).toBeTruthy()
    expect(screen.getByTestId('category-assignment-guide')).toBeTruthy()
    expect(screen.getByTestId('domain-selection-list')).toBeTruthy()
  })

  it('compact layout でも親カテゴリ削除ボタンの読み上げ名と削除確定ボタンの文字を保つ', async () => {
    const { CategorySelector } = await vi.importActual<
      typeof CategorySelectorModule
    >('./category-modal/CategorySelector')
    useCategoryModalContextMock.mockReturnValue({
      tabGroups: [],
      state: {
        selection: {
          categories: [{ id: 'cat-1', name: '仕事' }],
          selectedCategoryId: 'cat-1',
          handleCategoryChange: vi.fn(),
        },
        deletion: {
          showDeleteConfirm: true,
          categoryToDelete: { id: 'cat-1', name: '仕事', collections: [] },
          handleDeleteClick: vi.fn(),
          setShowDeleteConfirm: vi.fn(),
          handleDeleteCategory: vi.fn(),
        },
        isLoading: false,
      },
    })

    render(
      <SavedTabsResponsiveLayoutProvider isCompactLayout>
        <CategorySelector />
      </SavedTabsResponsiveLayoutProvider>,
    )

    expect(
      screen.getByRole('button', { name: '選択中の親カテゴリを削除' }),
    ).toHaveAttribute('aria-label', '選択中の親カテゴリを削除')
    expect(
      screen.getByText(
        '親カテゴリ「仕事」を削除しますか？この操作は元に戻せません。',
      ),
    ).toHaveClass('text-foreground')
    const confirmDeleteButton = screen.getByRole('button', { name: '削除' })
    expect(within(confirmDeleteButton).getByText('削除')).not.toHaveClass(
      'hidden',
    )
  })
})
