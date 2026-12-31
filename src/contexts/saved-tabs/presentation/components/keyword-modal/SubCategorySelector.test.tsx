// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SavedTabsResponsiveLayoutProvider } from '@/contexts/saved-tabs/presentation/components/SavedTabsResponsiveLayoutContext'

import type * as SubCategoryDeleteConfirmModule from './SubCategoryDeleteConfirm'

const subCategoryI18nState = vi.hoisted(() => ({
  language: 'ja' as 'en' | 'ja',
}))

const { useKeywordModalMock } = vi.hoisted(() => ({
  useKeywordModalMock: vi.fn(),
}))

vi.mock('./KeywordModalContext', () => ({
  useKeywordModal: useKeywordModalMock,
}))

vi.mock('@/features/i18n/context/I18nProvider', async () => {
  const { getMessages } = await vi.importActual<
    // eslint-disable-next-line typescript/consistent-type-imports
    typeof import('@/features/i18n/messages')
  >('@/features/i18n/messages')

  return {
    useI18n: () => ({
      language: subCategoryI18nState.language,
      t: (key: string, fallback?: string, values?: Record<string, string>) => {
        const messages = getMessages(subCategoryI18nState.language)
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

vi.mock('./SubCategoryDeleteConfirm', () => ({
  SubCategoryDeleteConfirm: () => <div>delete-confirm</div>,
}))

vi.mock('./SubCategoryRenameForm', () => ({
  SubCategoryRenameForm: () => <div>rename-form</div>,
}))

import { SubCategorySelector } from './SubCategorySelector'

const createKeywordModalState = () => ({
  state: {
    subcategory: {
      activeCategory: 'news',
      setActiveCategory: vi.fn(),
    },
    rename: {
      isRenaming: false,
      handleStartRenaming: vi.fn(),
    },
    deletion: {
      setShowDeleteConfirm: vi.fn(),
    },
  },
  group: {
    subCategories: ['news', 'docs'],
  },
})

describe('SubCategorySelector', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    subCategoryI18nState.language = 'ja'
  })

  it('renders English selector copy when the display language is en', () => {
    subCategoryI18nState.language = 'en'
    useKeywordModalMock.mockReturnValue(createKeywordModalState())

    render(<SubCategorySelector />)

    expect(screen.getByText('Select subcategory')).toBeTruthy()
    expect(screen.getAllByText('Rename subcategory')).toHaveLength(2)
    expect(screen.getAllByText('Delete the selected subcategory')).toHaveLength(
      2,
    )
    expect(screen.getByText('Select a subcategory to manage')).toBeTruthy()
  })

  it('compact layout でも子カテゴリ操作ボタンの読み上げ名を保つ', () => {
    useKeywordModalMock.mockReturnValue(createKeywordModalState())

    render(
      <SavedTabsResponsiveLayoutProvider isCompactLayout>
        <SubCategorySelector />
      </SavedTabsResponsiveLayoutProvider>,
    )

    expect(
      screen.getByRole('button', { name: '子カテゴリ名を変更' }),
    ).toHaveAttribute('aria-label', '子カテゴリ名を変更')
    expect(
      screen.getByRole('button', { name: '選択中の子カテゴリを削除' }),
    ).toHaveAttribute('aria-label', '選択中の子カテゴリを削除')
  })

  it('compact layout でも削除確定ボタンの文字を表示する', async () => {
    const { SubCategoryDeleteConfirm } = await vi.importActual<
      typeof SubCategoryDeleteConfirmModule
    >('./SubCategoryDeleteConfirm')
    useKeywordModalMock.mockReturnValue({
      state: {
        subcategory: { activeCategory: 'news' },
        deletion: {
          showDeleteConfirm: true,
          setShowDeleteConfirm: vi.fn(),
          handleDeleteCategory: vi.fn(),
        },
      },
    })

    render(
      <SavedTabsResponsiveLayoutProvider isCompactLayout>
        <SubCategoryDeleteConfirm />
      </SavedTabsResponsiveLayoutProvider>,
    )

    expect(screen.getByText('「news」子カテゴリを削除しますか？')).toHaveClass(
      'text-foreground',
    )
    const confirmDeleteButton = screen.getByRole('button', { name: '削除' })
    expect(within(confirmDeleteButton).getByText('削除')).not.toHaveClass(
      'hidden',
    )
  })
})
