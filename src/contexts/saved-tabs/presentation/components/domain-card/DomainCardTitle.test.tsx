// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { useDomainCardMock } = vi.hoisted(() => ({
  useDomainCardMock: vi.fn(),
}))

vi.mock('@/components/ui/badge', () => ({
  Badge: ({
    children,
    ...props
  }: React.ComponentPropsWithoutRef<'span'> & {
    variant?: string
  }) => <span {...props}>{children}</span>,
}))

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}))

vi.mock('../shared/SavedTabsResponsive', () => ({
  SavedTabsResponsiveTooltipContent: ({
    children,
  }: {
    children: React.ReactNode
    side?: string
  }) => <span>{children}</span>,
}))

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({
    t: (key: string) =>
      ({
        'savedTabs.sortableCategory.tabCountLabel': 'タブ数',
        'savedTabs.subCategoryCountLabel': '子カテゴリ数',
      })[key] ?? key,
  }),
}))

vi.mock('./DomainCardContext', () => ({
  useDomainCard: () => useDomainCardMock(),
}))

import { savedTabsHostlessDomainName } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDefaultsDto'

import { DomainCardTitle } from './DomainCardTitle'

describe('DomainCardTitle', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('ドメインのないグループの見出しは、代替名ではなく辞書名を表示する', () => {
    useDomainCardMock.mockReturnValue({
      group: {
        id: 'group-1',
        domain: savedTabsHostlessDomainName,
        urls: [{ url: 'file:///tmp/notes.txt', title: 'notes.txt' }],
      },
      sortable: { attributes: {}, listeners: {} },
    })

    render(<DomainCardTitle />)

    expect(screen.getByRole('heading').textContent).toBe(
      'savedTabs.domain.hostless',
    )
  })

  it('親カテゴリ配下ではタブ数の右に子カテゴリ数を表示する', () => {
    useDomainCardMock.mockReturnValue({
      group: {
        id: 'group-1',
        domain: 'example.com',
        urls: [{ url: 'https://example.com/a', title: 'A' }],
      },
      categoryId: 'parent-1',
      visibleSubCategoryCount: 2,
      sortable: {
        attributes: {},
        listeners: {},
      },
    })

    render(<DomainCardTitle />)

    expect(screen.getByText('example.com')).toBeTruthy()
    const dragHandle = screen.getByTestId('drag-handle')
    expect(dragHandle).not.toHaveClass('text-muted-foreground/80')
    const badges = screen.getByTestId('domain-card-title-badges')
    expect(within(badges).getByText('タブ数 1')).toBeTruthy()
    expect(within(badges).getByText('子カテゴリ数 2')).toBeTruthy()
    expect(badges).toHaveClass(
      'flex',
      'shrink-0',
      'flex-wrap',
      'items-center',
      'gap-2',
    )
  })

  it('親カテゴリ配下でない場合は子カテゴリ数を表示しない', () => {
    useDomainCardMock.mockReturnValue({
      group: {
        id: 'group-1',
        domain: 'example.com',
        urls: [{ url: 'https://example.com/a', title: 'A' }],
      },
      categoryId: undefined,
      visibleSubCategoryCount: 2,
      sortable: {
        attributes: {},
        listeners: {},
      },
    })

    render(<DomainCardTitle />)

    expect(screen.queryByText('子カテゴリ数 2')).toBeNull()
  })

  it('子カテゴリ数が 0 の場合は子カテゴリ数を表示しない', () => {
    useDomainCardMock.mockReturnValue({
      group: {
        id: 'group-1',
        domain: 'example.com',
        urls: [{ url: 'https://example.com/a', title: 'A' }],
      },
      categoryId: 'parent-1',
      visibleSubCategoryCount: 0,
      sortable: {
        attributes: {},
        listeners: {},
      },
    })

    render(<DomainCardTitle />)

    expect(screen.getByText('タブ数 1')).toBeTruthy()
    expect(screen.queryByText(/子カテゴリ数/)).toBeNull()
  })
})
