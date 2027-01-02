// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createSavedTabsPresentationPortsStub,
  createSavedTabsUseCasesStub,
} from '@/contexts/saved-tabs/application/testing/SavedTabsPresentationStubs'
import { SavedTabsUseCasesProvider } from '@/contexts/saved-tabs/presentation/controllers/SavedTabsUseCasesContext'
import type { CustomProjectCategoryProps } from '@/contexts/saved-tabs/presentation/types/CustomProjectCategory.types'
import type { SavedTabsUserSettingsDto as UserSettings } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import { pressImeConfirmEnter } from '@/test/imeEvents'

const customProjectCategoryI18nState = vi.hoisted(() => ({
  language: 'ja' as 'en' | 'ja',
}))

const {
  useSortableMock,
  useDroppableMock,
  useDropTargetFeedbackMock,
  projectUrlItemSpy,
} = vi.hoisted(() => ({
  useSortableMock: vi.fn(),
  useDroppableMock: vi.fn(),
  useDropTargetFeedbackMock: vi.fn(),
  projectUrlItemSpy: vi.fn(),
}))

vi.mock(
  '@/contexts/saved-tabs/presentation/hooks/useDropTargetFeedback',
  () => ({
    useDropTargetFeedback: useDropTargetFeedbackMock,
  }),
)

vi.mock('@dnd-kit/core', () => ({
  useDroppable: useDroppableMock,
}))

vi.mock('@dnd-kit/sortable', () => ({
  useSortable: useSortableMock,
  SortableContext: ({ children }: { children: React.ReactNode }) => (
    <div data-testid='sortable-context'>{children}</div>
  ),
  verticalListSortingStrategy: 'verticalListSortingStrategy',
}))

vi.mock('@dnd-kit/utilities', () => ({
  CSS: {
    Transform: {
      toString: () => undefined,
    },
  },
}))

vi.mock('./ProjectUrlItem', () => ({
  ProjectUrlItem: (props: {
    item: { url: string; title?: string }
    projectId: string
  }) => {
    projectUrlItemSpy(props)
    return (
      <li data-testid='project-url-item'>
        {props.projectId}:{props.item.url}
      </li>
    )
  },
}))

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
  }) => (open ? <div data-testid='alert-dialog'>{children}</div> : null),
  AlertDialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AlertDialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AlertDialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
  AlertDialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
  AlertDialogFooter: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AlertDialogCancel: ({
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

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({
    open,
    onOpenChange,
    children,
  }: {
    open: boolean
    onOpenChange?: (open: boolean) => void
    children: React.ReactNode
  }) => (
    <div data-testid='dialog-root'>
      <button onClick={() => onOpenChange?.(false)} type='button'>
        dialog-close
      </button>
      {open ? children : null}
    </div>
  ),
  DialogContent: ({
    children,
    ...props
  }: { children: React.ReactNode } & Record<string, unknown>) => (
    <div data-testid='dialog-content' {...props}>
      {children}
    </div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
}))

vi.mock('@/components/ui/card', () => ({
  Card: ({
    children,
    ...props
  }: { children: React.ReactNode } & Record<string, unknown>) => (
    <div data-testid='card' {...props}>
      {children}
    </div>
  ),
  CardHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CardContent: ({
    children,
    ...props
  }: { children: React.ReactNode } & Record<string, unknown>) => (
    <div data-testid='card-content' {...props}>
      {children}
    </div>
  ),
}))

vi.mock('@/features/i18n/context/I18nProvider', async () => {
  const { getMessages } = await vi.importActual<
    // eslint-disable-next-line typescript/consistent-type-imports
    typeof import('@/features/i18n/messages')
  >('@/features/i18n/messages')

  return {
    useI18n: () => ({
      language: customProjectCategoryI18nState.language,
      t: (key: string, fallback?: string, values?: Record<string, string>) => {
        const messages = getMessages(customProjectCategoryI18nState.language)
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

import { CustomProjectCategory } from './CustomProjectCategory'

const defaultSettings: UserSettings = {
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

const baseUrls = [
  { url: 'https://b.com', title: 'B', category: 'Work', savedAt: 2 },
  { url: 'https://a.com', title: 'A', category: 'Work', savedAt: 1 },
  { url: 'https://c.com', title: 'C', category: 'Work' },
]

const createProps = (
  overrides: Partial<CustomProjectCategoryProps> = {},
): CustomProjectCategoryProps => ({
  projectId: 'project-1',
  category: 'Work',
  urls: baseUrls,
  handleOpenUrl: vi.fn(),
  // eslint-disable-next-line typescript/no-misused-promises
  handleDeleteUrl: vi.fn(async () => {}),
  handleDeleteCategory: vi.fn(),
  handleSetUrlCategory: vi.fn(),
  handleAddCategory: vi.fn(),
  handleOpenAllUrls: vi.fn(),
  handleRenameCategory: vi.fn(),
  settings: defaultSettings,
  ...overrides,
})

describe('CustomProjectCategory', () => {
  it('keeps favorites ahead of date ordering inside a category', async () => {
    const user = userEvent.setup()
    render(
      <CustomProjectCategory
        {...createProps({
          urls: [
            { url: 'https://a.com', title: 'A', category: 'Work', savedAt: 1 },
            {
              url: 'https://b.com',
              title: 'B',
              category: 'Work',
              savedAt: 2,
              isFavorite: true,
            },
            { url: 'https://c.com', title: 'C', category: 'Work', savedAt: 3 },
          ],
        })}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'デフォルト' }))
    expect(screen.getAllByTestId('project-url-item')[0]).toHaveTextContent(
      'https://b.com',
    )
    await user.click(screen.getByRole('button', { name: '保存日時の昇順' }))
    expect(screen.getAllByTestId('project-url-item')[0]).toHaveTextContent(
      'https://b.com',
    )
  })

  beforeEach(() => {
    vi.clearAllMocks()
    customProjectCategoryI18nState.language = 'ja'
    useSortableMock.mockReturnValue({
      attributes: {},
      listeners: {},
      setNodeRef: vi.fn(),
      transform: null,
      transition: undefined,
    })
    useDroppableMock.mockReturnValue({
      setNodeRef: vi.fn(),
      isOver: false,
    })
    useDropTargetFeedbackMock.mockImplementation(
      ({ isOver }: { isOver?: boolean }) => ({
        state: isOver ? 'over' : 'idle',
        className: isOver ? 'shared-drop-over' : '',
      }),
    )
    vi.spyOn(window, 'open').mockImplementation(vi.fn() as never)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('uses overflow-clip and shows the drag hint for an empty category', () => {
    render(<CustomProjectCategory {...createProps({ urls: [] })} />)

    const card = screen.getByTestId('card')
    expect(card).toHaveClass('overflow-clip')
    expect(card).not.toHaveClass('overflow-x-hidden')
    expect(card).not.toHaveClass('mb-2')
    expect(screen.getByTestId('empty-state')).toHaveTextContent(
      'ここにタブをドラッグして追加',
    )

    cleanup()
    customProjectCategoryI18nState.language = 'en'
    render(<CustomProjectCategory {...createProps({ urls: [] })} />)
    expect(screen.getByTestId('empty-state')).toHaveTextContent(
      'Drag tabs here to add them',
    )
  })

  it('exposes the shared drop state when a category is highlighted', () => {
    render(<CustomProjectCategory {...createProps({ isHighlighted: true })} />)

    expect(screen.getByTestId('card')).toHaveAttribute(
      'data-drop-state',
      'over',
    )
    expect(useDropTargetFeedbackMock).toHaveBeenCalledWith({
      id: JSON.stringify(['project-category', 'project-1', 'Work']),
      accepts: 'custom',
      isOver: true,
    })
    expect(screen.getByTestId('category-url-list')).toHaveClass('bg-primary/5')
    expect(screen.getByTestId('category-url-list')).not.toHaveClass('p-1')
  })

  it.each(['available', 'unavailable', 'source', 'idle'])(
    'uses the shared %s state without highlighting an invalid or stale hover',
    (state) => {
      useDropTargetFeedbackMock.mockReturnValue({
        state,
        className: `shared-drop-${state}`,
      })

      render(
        <CustomProjectCategory
          {...createProps({ isHighlighted: true, urls: [] })}
        />,
      )

      expect(screen.getByTestId('card')).toHaveAttribute(
        'data-drop-state',
        state,
      )
      expect(screen.getByTestId('card')).toHaveClass(`shared-drop-${state}`)
      expect(screen.getByTestId('empty-state')).not.toHaveClass(
        'border-primary',
      )
      expect(screen.getByTestId('card')).not.toHaveClass('border-2')
      expect(screen.getByTestId('card').style.backgroundColor).toBe('')
    },
  )

  it('gives categories in different projects distinct handles without dragging from controls', () => {
    const setActivatorNodeRef = vi.fn()
    const onKeyDown = vi.fn()
    useSortableMock.mockReturnValue({
      attributes: { role: 'button', tabIndex: 0 },
      listeners: { onKeyDown },
      setNodeRef: vi.fn(),
      setActivatorNodeRef,
      transform: null,
      transition: undefined,
    })
    const props = createProps()
    render(
      <>
        <CustomProjectCategory {...props} />
        <CustomProjectCategory {...props} projectId='project-2' />
      </>,
    )
    expect(
      new Set(useSortableMock.mock.calls.map(([options]) => options.id)).size,
    ).toBe(2)
    const handles = screen.getAllByRole('button', {
      name: 'ドラッグしてカテゴリ「Work」を並べ替える',
    })
    expect(setActivatorNodeRef).toHaveBeenCalledWith(handles[0])
    const collapse = screen.getAllByRole('button', { name: '折りたたむ' })[0]
    if (!collapse) {
      throw new Error('Expected a category collapse control')
    }
    // Fire the activator event directly to verify it cannot reach the drag listener.
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyDown(collapse, { code: 'Space' })
    expect(onKeyDown).not.toHaveBeenCalled()
  })

  it('カテゴリURLをフィルタして描画し、折りたたみ・ソート・即時一括操作を処理する', async () => {
    const user = userEvent.setup()
    const handleOpenAllUrls = vi.fn()
    const handleDeleteUrl = vi.fn(async () => {})
    render(
      <CustomProjectCategory
        {...createProps({
          handleOpenAllUrls,
          // eslint-disable-next-line typescript/no-misused-promises
          handleDeleteUrl,
        })}
      />,
    )

    const card = screen.getByTestId('card')
    expect(card.getAttribute('id')).toBe('category-drop-project-1-Work')
    expect(card.getAttribute('data-category')).toBe('Work')
    const heading = screen.getByRole('heading', { name: 'Work' })
    expect(heading).toBeTruthy()
    expect(heading).toHaveClass('text-base', 'font-semibold')
    expect(screen.getByText('タブ数 3')).toBeTruthy()
    expect(screen.getAllByTestId('project-url-item').length).toBe(3)
    expect(screen.getAllByTestId('project-url-item')[0]?.textContent).toContain(
      'https://b.com',
    )

    const collapseButton = screen.getByRole('button', { name: '折りたたむ' })
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.pointerDown(collapseButton)
    await user.click(collapseButton)
    expect(screen.queryByTestId('card-content')).toBeNull()
    await user.click(screen.getByRole('button', { name: '展開' }))
    expect(screen.getByTestId('card-content')).toBeTruthy()

    const sortButton = screen.getByRole('button', { name: 'デフォルト' })
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.pointerDown(sortButton)
    await user.click(sortButton)
    expect(screen.getByRole('button', { name: '保存日時の昇順' })).toBeTruthy()
    expect(screen.getAllByTestId('project-url-item')[0]?.textContent).toContain(
      'https://c.com',
    )

    await user.click(screen.getByRole('button', { name: '保存日時の昇順' }))
    expect(screen.getByRole('button', { name: '保存日時の降順' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '保存日時の降順' }))
    expect(screen.getByRole('button', { name: 'デフォルト' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'すべて開く' }))
    expect(handleOpenAllUrls).toHaveBeenCalledWith(
      expect.arrayContaining([
        { url: 'https://b.com', title: 'B', category: 'Work', savedAt: 2 },
      ]),
    )

    await user.click(screen.getByRole('button', { name: 'すべて削除' }))
    await waitFor(() => {
      expect(handleDeleteUrl).toHaveBeenCalledTimes(3)
    })
    expect(screen.getAllByTestId('project-url-item').length).toBe(3)
  })

  it('カテゴリ並び替え中は自動で折りたたみ、終了後にユーザー状態へ戻す', () => {
    const { rerender } = render(<CustomProjectCategory {...createProps()} />)

    expect(screen.getByTestId('card-content')).toBeTruthy()

    rerender(
      <CustomProjectCategory
        {...createProps({
          isDraggingCategory: true,
          isCategoryReorder: true,
          draggedCategoryName: 'Other',
        })}
      />,
    )

    expect(screen.queryByTestId('card-content')).toBeNull()
    expect(
      (screen.getByRole('button', { name: '展開' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)

    rerender(
      <CustomProjectCategory
        {...createProps({
          isDraggingCategory: false,
          isCategoryReorder: false,
          draggedCategoryName: null,
        })}
      />,
    )

    expect(screen.getByTestId('card-content')).toBeTruthy()
    expect(
      (screen.getByRole('button', { name: '折りたたむ' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false)
  })

  it('10件以上の一括開く確認ダイアログで handleOpenAllUrls 未指定時は window.open にフォールバックする', async () => {
    const user = userEvent.setup()
    using openSpy = vi.spyOn(window, 'open')
    const { handleOpenAllUrls: _handleOpenAllUrls, ...props } = createProps({
      urls: Array.from({ length: 10 }, (_, i) => ({
        url: `https://example.com/${i}`,
        title: `${i}`,
        category: 'Work',
        savedAt: i,
      })),
    })
    render(<CustomProjectCategory {...props} />)

    await user.click(screen.getByRole('button', { name: 'すべて開く' }))
    await user.click(await screen.findByRole('button', { name: '開く' }))

    expect(openSpy).toHaveBeenCalledTimes(10)
    expect(openSpy).toHaveBeenCalledWith(
      'https://example.com/0',
      '_blank',
      'noopener,noreferrer',
    )
  })

  it('practice mode never falls back to window.open when the bulk callback is missing', async () => {
    const user = userEvent.setup()
    using openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const handleOpenUrl = vi.fn()
    const { handleOpenAllUrls: _handleOpenAllUrls, ...props } = createProps({
      handleOpenUrl,
      urls: [
        {
          url: 'https://practice.example/article',
          title: 'Practice',
          category: 'Work',
        },
      ],
    })
    const value = {
      deps: createSavedTabsPresentationPortsStub(),
      useCases: createSavedTabsUseCasesStub(),
      interactionMode: 'practice' as const,
    }
    render(
      <SavedTabsUseCasesProvider value={value}>
        <CustomProjectCategory {...props} />
      </SavedTabsUseCasesProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'すべて開く' }))
    expect(openSpy).not.toHaveBeenCalled()
    expect(handleOpenUrl).toHaveBeenCalledWith(
      'https://practice.example/article',
    )
  })

  it('confirmDeleteAll=true では一括削除確認ダイアログを表示し未分類名も表示する', async () => {
    const user = userEvent.setup()
    const handleDeleteUrl = vi.fn(async () => {})
    render(
      <CustomProjectCategory
        {...createProps({
          category: '__uncategorized',
          urls: [
            { url: 'https://u.com', title: 'U', category: '__uncategorized' },
          ],
          settings: { ...defaultSettings, confirmDeleteAll: true },
          // eslint-disable-next-line typescript/no-misused-promises
          handleDeleteUrl,
        })}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'すべて削除' }))
    expect(screen.getByText('タブをすべて削除しますか？')).toBeTruthy()
    expect(screen.getByText(/未分類/)).toBeTruthy()
    await user.click(await screen.findByRole('button', { name: '削除' }))

    await waitFor(() => {
      expect(handleDeleteUrl).toHaveBeenCalledWith('project-1', 'https://u.com')
    })
  })

  it('見出しの操作を管理・すべて開く・すべて削除の順に並べる', () => {
    render(
      <CustomProjectCategory
        {...createProps({
          handleRenameCategory: vi.fn(),
          handleDeleteCategory: vi.fn(),
        })}
      />,
    )

    const actionNames = new Set(['カテゴリ管理', 'すべて開く', 'すべて削除'])
    expect(
      screen
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? '')
        .filter((name) => actionNames.has(name)),
    ).toEqual(['カテゴリ管理', 'すべて開く', 'すべて削除'])
  })

  it('カテゴリ管理ダイアログで rename / delete の分岐とイベント停止を処理する', async () => {
    const user = userEvent.setup()
    const handleRenameCategory = vi.fn()
    const handleDeleteCategory = vi.fn()
    render(
      <CustomProjectCategory
        {...createProps({
          handleRenameCategory,
          handleDeleteCategory,
        })}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'カテゴリ管理' }))
    expect(screen.getByRole('heading', { name: 'カテゴリ管理' })).toBeTruthy()

    const dialogContent = screen.getByTestId('dialog-content')
    const stopPropagation = vi.fn()
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyDown(dialogContent, { key: 'Enter', stopPropagation })
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyDown(dialogContent, { key: ' ', stopPropagation })

    const renameInput = screen.getByLabelText('カテゴリ名')
    await user.clear(renameInput)
    await user.type(renameInput, '   ')
    fireEvent.blur(renameInput)
    expect(screen.getByText('カテゴリ名を入力してください')).toBeTruthy()

    await user.clear(renameInput)
    await user.type(renameInput, 'Work')
    fireEvent.blur(renameInput)
    expect(handleRenameCategory).not.toHaveBeenCalled()

    await user.clear(renameInput)
    await user.type(renameInput, 'Work2')
    await user.type(renameInput, '{Enter}')
    expect(handleRenameCategory).toHaveBeenCalledWith(
      'project-1',
      'Work',
      'Work2',
    )

    await user.click(screen.getByRole('button', { name: 'カテゴリを削除' }))
    await user.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(screen.queryByRole('button', { name: '削除' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'カテゴリを削除' }))
    await user.click(screen.getByRole('button', { name: '削除' }))
    expect(handleDeleteCategory).toHaveBeenCalledWith('project-1', 'Work')
    expect(screen.queryByRole('heading', { name: 'カテゴリ管理' })).toBeNull()
  })

  it('変更できない理由を入力欄に残し、使える名前に直すと消す', async () => {
    const user = userEvent.setup()
    const reason = 'このカテゴリ名は既に存在しています'
    const handleRenameCategory = vi.fn(async (_project, _old, name: string) =>
      name === 'Done' ? reason : undefined,
    )
    render(<CustomProjectCategory {...createProps({ handleRenameCategory })} />)
    await user.click(screen.getByRole('button', { name: 'カテゴリ管理' }))
    const input = screen.getByLabelText('カテゴリ名')

    await user.clear(input)
    await user.type(input, ' Done {Enter}')
    expect(await screen.findByText(reason)).toBeTruthy()
    expect(input).toHaveProperty('value', ' Done ')
    expect(handleRenameCategory).toHaveBeenLastCalledWith(
      'project-1',
      'Work',
      'Done',
    )

    await user.clear(input)
    await user.type(input, 'Work{Enter}')
    await waitFor(() => {
      expect(screen.queryByText(reason)).toBeNull()
    })
    expect(handleRenameCategory).toHaveBeenCalledOnce()
  })

  it('保存済みの長い名前は、変えずに入力欄を離れてもエラーにしない', async () => {
    const user = userEvent.setup()
    const category = '長'.repeat(300)
    const handleRenameCategory = vi.fn()
    render(
      <CustomProjectCategory
        {...createProps({ category, handleRenameCategory })}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'カテゴリ管理' }))
    const input = screen.getByLabelText('カテゴリ名')
    expect(input).toHaveProperty('value', category)

    fireEvent.blur(input)

    expect(handleRenameCategory).not.toHaveBeenCalled()
  })

  it('変換を確定する Enter ではカテゴリ名を変えず、確定後の Enter で変更する', async () => {
    const user = userEvent.setup()
    const handleRenameCategory = vi.fn()
    render(<CustomProjectCategory {...createProps({ handleRenameCategory })} />)
    await user.click(screen.getByRole('button', { name: 'カテゴリ管理' }))
    const input = screen.getByLabelText('カテゴリ名')
    await user.clear(input)
    await user.type(input, '仕事')

    pressImeConfirmEnter(input)
    expect(handleRenameCategory).not.toHaveBeenCalled()

    await user.type(input, '{Enter}')
    expect(handleRenameCategory).toHaveBeenCalledWith(
      'project-1',
      'Work',
      '仕事',
    )
  })

  it('空カテゴリ時のメッセージ・ハイライト・並び替えターゲット表示を切り替える', () => {
    const {
      handleRenameCategory: _handleRenameCategory,
      handleDeleteCategory: _handleDeleteCategory,
      ...emptyCategoryProps
    } = createProps({ urls: [] })
    const { rerender } = render(
      <CustomProjectCategory {...emptyCategoryProps} />,
    )

    const emptyState = screen.getByTestId('empty-state')
    expect(emptyState).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'カテゴリ管理' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'すべて開く' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'すべて削除' })).toBeNull()

    rerender(
      <CustomProjectCategory
        {...createProps({
          urls: [],
          isHighlighted: true,
        })}
      />,
    )
    expect(screen.getByTestId('card')).toHaveAttribute(
      'data-drop-state',
      'over',
    )

    rerender(
      <CustomProjectCategory
        {...createProps({
          urls: [],
          isHighlighted: true,
          isDraggingCategory: true,
          draggedCategoryName: 'Other',
          isCategoryReorder: true,
        })}
      />,
    )
    expect(screen.queryByTestId('card-content')).toBeNull()
  })

  it('urls 未指定フォールバック・self dragging・空状態の isOver スタイルを反映する', () => {
    useDroppableMock.mockReturnValueOnce({
      setNodeRef: vi.fn(),
      isOver: true,
    })

    render(
      <CustomProjectCategory
        {...createProps({
          urls: undefined as unknown as typeof baseUrls,
          isDraggingCategory: true,
          draggedCategoryName: 'Work',
        })}
      />,
    )

    const card = screen.getByTestId('card')
    expect(card.className.includes('opacity-50')).toBe(true)
    expect(screen.queryByTestId('card-content')).toBeNull()
    expect(
      (screen.getByRole('button', { name: '展開' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)

    useDroppableMock.mockReturnValueOnce({
      setNodeRef: vi.fn(),
      isOver: true,
    })

    cleanup()

    render(
      <CustomProjectCategory
        {...createProps({
          urls: undefined as unknown as typeof baseUrls,
          isDraggingCategory: false,
          draggedCategoryName: null,
        })}
      />,
    )

    const emptyState = screen.getByTestId('empty-state')
    expect(emptyState).toBeTruthy()
    expect(
      (emptyState as HTMLDivElement).className.includes('border-primary'),
    ).toBe(true)
    expect(
      (emptyState as HTMLDivElement).className.includes('bg-primary/10'),
    ).toBe(true)
  })

  it('savedAt 未指定のソートと、管理ダイアログの未設定ハンドラ/イベント分岐を処理する', async () => {
    const user = userEvent.setup()
    const handleDeleteCategory = vi.fn()
    const {
      handleRenameCategory: _handleRenameCategory,
      ...propsWithoutRenameHandler
    } = createProps({
      urls: [
        { url: 'https://m1.com', title: 'M1', category: 'Work' },
        { url: 'https://m2.com', title: 'M2', category: 'Work' },
      ],
      handleDeleteCategory,
    })
    const { rerender } = render(
      <CustomProjectCategory {...propsWithoutRenameHandler} />,
    )

    await user.click(screen.getByRole('button', { name: 'デフォルト' }))
    expect(screen.getByRole('button', { name: '保存日時の昇順' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'カテゴリ管理' }))
    const dialogContent = screen.getByTestId('dialog-content')
    const pointerStopPropagation = vi.fn()
    const pointerDownEvent = new Event('pointerdown', {
      bubbles: true,
    })
    Object.defineProperty(pointerDownEvent, 'stopPropagation', {
      value: pointerStopPropagation,
    })
    dialogContent.dispatchEvent(pointerDownEvent)
    expect(pointerStopPropagation).toHaveBeenCalled()

    const keyStopPropagation = vi.fn()
    const nonStopKeyEvent = new KeyboardEvent('keydown', {
      bubbles: true,
      key: 'Escape',
    })
    Object.defineProperty(nonStopKeyEvent, 'stopPropagation', {
      value: keyStopPropagation,
    })
    dialogContent.dispatchEvent(nonStopKeyEvent)
    expect(keyStopPropagation).not.toHaveBeenCalled()

    const renameInput = screen.getByLabelText('カテゴリ名')
    await user.type(renameInput, '{Escape}')
    await user.clear(renameInput)
    await user.type(renameInput, 'Renamed')
    await user.type(renameInput, '{Enter}')
    expect(handleDeleteCategory).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'カテゴリを削除' }))
    await user.click(screen.getByRole('button', { name: '削除' }))
    expect(handleDeleteCategory).toHaveBeenCalledWith('project-1', 'Work')

    const handleRenameCategory = vi.fn()
    const {
      handleDeleteCategory: _handleDeleteCategory,
      ...propsWithoutDeleteHandler
    } = createProps({
      urls: [{ url: 'https://n1.com', title: 'N1', category: 'Work' }],
      handleRenameCategory,
    })
    rerender(<CustomProjectCategory {...propsWithoutDeleteHandler} />)

    await user.click(screen.getByRole('button', { name: 'カテゴリ管理' }))
    const deleteCategoryButton = screen.queryByRole('button', {
      name: 'カテゴリを削除',
    })
    if (deleteCategoryButton) {
      await user.click(deleteCategoryButton)
    }
    await user.click(screen.getByRole('button', { name: '削除' }))
    expect(screen.queryByRole('heading', { name: 'カテゴリ管理' })).toBeNull()
  })

  it('useDroppable の isOver 状態とカテゴリ名変更 rerender を反映する', () => {
    useDroppableMock.mockReturnValueOnce({
      setNodeRef: vi.fn(),
      isOver: true,
    })
    const { rerender } = render(
      <CustomProjectCategory
        {...createProps({
          category: 'Work',
        })}
      />,
    )

    expect(screen.getByTestId('card')).toHaveAttribute(
      'data-drop-state',
      'over',
    )
    expect(screen.getByTestId('category-url-list')).toHaveClass('bg-primary/5')

    rerender(
      <CustomProjectCategory
        {...createProps({
          category: 'Renamed',
          urls: [{ url: 'https://r.com', title: 'R', category: 'Renamed' }],
        })}
      />,
    )
    expect(screen.getByText('Renamed')).toBeTruthy()
  })
})
