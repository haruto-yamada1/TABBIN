// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { assert, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CustomProjectSectionProps } from '@/contexts/saved-tabs/presentation/types/CustomProjectSection.types'
import type { SavedTabsUserSettingsDto as UserSettings } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import { pressImeConfirmEnter } from '@/test/imeEvents'

const customProjectSectionI18nState = vi.hoisted(() => ({
  language: 'ja' as 'en' | 'ja',
}))

const { dndContextPropsRef, customProjectCardSpy, arrayMoveMock } = vi.hoisted(
  () => ({
    dndContextPropsRef: {
      current: {} as {
        onDragStart?: (event: unknown) => void
        onDragOver?: (event: unknown) => void
        onDragEnd?: (event: unknown) => void
      },
    },
    customProjectCardSpy: vi.fn(),
    arrayMoveMock: vi.fn((arr: string[], from: number, to: number) => {
      const next = [...arr]
      const [moved] = next.splice(from, 1)
      assert.isDefined(moved)
      next.splice(to, 0, moved)
      return next
    }),
  }),
)

vi.mock('@dnd-kit/core', () => ({
  closestCenter: 'closestCenter',
  KeyboardSensor: vi.fn(),
  PointerSensor: vi.fn(),
  DndContext: ({
    children,
    onDragStart,
    onDragOver,
    onDragEnd,
  }: {
    children: React.ReactNode
    onDragStart?: (event: unknown) => void
    onDragOver?: (event: unknown) => void
    onDragEnd?: (event: unknown) => void
  }) => {
    dndContextPropsRef.current = {
      ...(onDragStart !== undefined ? { onDragStart } : {}),
      ...(onDragOver !== undefined ? { onDragOver } : {}),
      ...(onDragEnd !== undefined ? { onDragEnd } : {}),
    }
    return <div data-testid='dnd-context'>{children}</div>
  },
  DragOverlay: ({ children }: { children: React.ReactNode }) => (
    <div data-testid='drag-overlay'>{children}</div>
  ),
  useSensor: vi.fn(() => 'sensor'),
  useSensors: vi.fn(() => ['sensor']),
}))

vi.mock('@dnd-kit/sortable', () => ({
  arrayMove: arrayMoveMock,
  SortableContext: ({ children }: { children: React.ReactNode }) => (
    <div data-testid='sortable-context'>{children}</div>
  ),
  sortableKeyboardCoordinates: vi.fn(),
  verticalListSortingStrategy: 'verticalListSortingStrategy',
}))

vi.mock('./CustomProjectCard', () => ({
  CustomProjectCard: (props: {
    project: { id: string; name: string }
    draggedItem?: { url: string; projectId: string; title: string } | null
    isDropTarget?: boolean
    isProjectReorderMode?: boolean
    isCrossProjectUrlDragActive?: boolean
  }) => {
    customProjectCardSpy(props)
    return (
      <div
        data-testid={`project-card-${props.project.id}`}
        data-drop-target={props.isDropTarget ? 'true' : 'false'}
        data-dragged-item={props.draggedItem ? props.draggedItem.url : ''}
        data-cross-project-url-drag-active={
          props.isCrossProjectUrlDragActive ? 'true' : 'false'
        }
        data-project-reorder-mode={
          props.isProjectReorderMode ? 'true' : 'false'
        }
      >
        {props.project.name}
      </div>
    )
  },
}))

vi.mock('@/features/i18n/context/I18nProvider', async () => {
  const { getMessages } = await vi.importActual<
    // eslint-disable-next-line typescript/consistent-type-imports
    typeof import('@/features/i18n/messages')
  >('@/features/i18n/messages')

  return {
    useI18n: () => ({
      language: customProjectSectionI18nState.language,
      t: (key: string, fallback?: string, values?: Record<string, string>) => {
        const messages = getMessages(customProjectSectionI18nState.language)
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
      <button onClick={() => onOpenChange?.(true)} type='button'>
        dialog-open
      </button>

      <button onClick={() => onOpenChange?.(false)} type='button'>
        dialog-close
      </button>
      {open ? children : null}
    </div>
  ),
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div data-testid='dialog-content'>{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
  DialogFooter: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}))

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  TooltipContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  TooltipProvider: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}))

import { CustomProjectSection } from './CustomProjectSection'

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

const createProjects = () => [
  {
    id: 'project-1',
    name: 'Project One',
    categories: ['CatA'],
    createdAt: 1,
    updatedAt: 2,
    urls: [],
  },
  {
    id: 'project-2',
    name: 'Project Two',
    categories: [],
    createdAt: 3,
    updatedAt: 4,
    urls: [],
  },
]

const createProps = (
  overrides: Partial<CustomProjectSectionProps> = {},
): CustomProjectSectionProps => ({
  projects: createProjects(),
  handleOpenUrl: vi.fn(),
  handleDeleteUrl: vi.fn(),
  handleAddUrl: vi.fn(),
  handleCreateProject: vi.fn(),
  handleDeleteProject: vi.fn(),
  handleRenameProject: vi.fn(),
  handleAddCategory: vi.fn(),
  handleDeleteCategory: vi.fn(),
  handleRenameCategory: vi.fn(),
  handleSetUrlCategory: vi.fn(),
  handleUpdateCategoryOrder: vi.fn(),
  handleReorderUrls: vi.fn(),
  handleReorderProjects: vi.fn(),
  handleOpenAllUrls: vi.fn(),
  handleMoveUrlBetweenProjects: vi.fn(),
  handleMoveUrlsBetweenCategories: vi.fn(),
  settings: defaultSettings,
  ...overrides,
})

describe('CustomProjectSection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    customProjectSectionI18nState.language = 'ja'
    dndContextPropsRef.current = {}
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('プロジェクトがない場合は空状態を描画する', () => {
    render(<CustomProjectSection {...createProps({ projects: [] })} />)

    expect(screen.getByText('プロジェクトがありません')).toBeTruthy()
    expect(screen.getByText(/表示可能なプロジェクトがありません/)).toBeTruthy()
    expect(screen.queryByTestId('dnd-context')).toBeNull()
  })

  it('renders English empty-state copy when the display language is en', () => {
    customProjectSectionI18nState.language = 'en'

    render(<CustomProjectSection {...createProps({ projects: [] })} />)

    expect(screen.getByText('No projects')).toBeTruthy()
    const description = screen.getByTestId('empty-state-description')
    expect(description).toHaveTextContent(
      'No projects are available to display',
    )
    expect(description).toHaveTextContent(
      'Create a parent category to show it as a project',
    )
  })

  it('作成ダイアログで空入力・重複・成功・キャンセルの分岐を処理する', async () => {
    const user = userEvent.setup()
    const handleCreateProject = vi.fn()
    render(
      <CustomProjectSection
        {...createProps({
          handleCreateProject,
        })}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'dialog-open' }))
    expect(screen.getByTestId('dialog-content')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '作成' }))
    await waitFor(() => {
      expect(screen.getByText('プロジェクト名を入力してください')).toBeTruthy()
    })

    await user.clear(screen.getByLabelText('プロジェクト名 *'))
    await user.type(screen.getByLabelText('プロジェクト名 *'), '   ')

    await user.clear(screen.getByLabelText('プロジェクト名 *'))
    await user.type(screen.getByLabelText('プロジェクト名 *'), 'Project One')
    await user.click(screen.getByRole('button', { name: '作成' }))
    await waitFor(() => {
      expect(
        screen.getByText('プロジェクト名「Project One」は既に使用されています'),
      ).toBeTruthy()
    })

    await user.clear(screen.getByLabelText('プロジェクト名 *'))
    await user.type(screen.getByLabelText('プロジェクト名 *'), 'New Project')
    await waitFor(() => {
      expect(
        screen.queryByText(
          'プロジェクト名「Project One」は既に使用されています',
        ),
      ).toBeNull()
    })

    await user.click(screen.getByRole('button', { name: '作成' }))

    await waitFor(() => {
      expect(handleCreateProject).toHaveBeenCalledWith('New Project')
    })
    await waitFor(() => {
      expect(screen.queryByTestId('dialog-content')).toBeNull()
    })

    await user.click(screen.getByRole('button', { name: 'dialog-open' }))
    expect(screen.queryByLabelText('説明（オプション）')).toBeNull()
    await user.clear(screen.getByLabelText('プロジェクト名 *'))
    await user.type(screen.getByLabelText('プロジェクト名 *'), 'Tmp')
    await user.click(screen.getByRole('button', { name: 'キャンセル' }))
    await waitFor(() => {
      expect(screen.queryByTestId('dialog-content')).toBeNull()
    })
  })

  it('プロジェクト名入力で Enter を押すと作成を実行する', async () => {
    const user = userEvent.setup()
    const handleCreateProject = vi.fn()
    render(
      <CustomProjectSection
        {...createProps({
          handleCreateProject,
        })}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'dialog-open' }))

    await user.clear(screen.getByLabelText('プロジェクト名 *'))
    await user.type(
      screen.getByLabelText('プロジェクト名 *'),
      'Enter Created Project',
    )

    await user.type(screen.getByLabelText('プロジェクト名 *'), '{Enter}')

    await waitFor(() => {
      expect(handleCreateProject).toHaveBeenCalledWith('Enter Created Project')
    })
  })

  it('変換を確定する Enter では作成せず、確定後の Enter で作成する', async () => {
    const user = userEvent.setup()
    const handleCreateProject = vi.fn()
    render(<CustomProjectSection {...createProps({ handleCreateProject })} />)

    await user.click(screen.getByRole('button', { name: 'dialog-open' }))
    const input = screen.getByLabelText('プロジェクト名 *')
    await user.type(input, '仕事')

    pressImeConfirmEnter(input)
    // 送信時の検証は非同期なので、終わるまで待ってから確認する。
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0)
      })
    })
    expect(handleCreateProject).not.toHaveBeenCalled()

    await user.type(input, '{Enter}')
    await waitFor(() => {
      expect(handleCreateProject).toHaveBeenCalledWith('仕事')
    })
  })

  it('Enter以外のキーでは送信せず、ダイアログcloseイベントでフォームをリセットする', async () => {
    const user = userEvent.setup()
    const handleCreateProject = vi.fn()
    render(
      <CustomProjectSection
        {...createProps({
          handleCreateProject,
        })}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'dialog-open' }))

    await user.clear(screen.getByLabelText('プロジェクト名 *'))
    await user.type(screen.getByLabelText('プロジェクト名 *'), 'Temporary Name')
    await user.type(screen.getByLabelText('プロジェクト名 *'), '{Escape}')

    expect(handleCreateProject).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'dialog-close' }))
    await user.click(screen.getByRole('button', { name: 'dialog-open' }))

    await waitFor(() => {
      expect(
        (screen.getByLabelText('プロジェクト名 *') as HTMLInputElement).value,
      ).toBe('')
    })
  })

  it('URLドラッグ開始/オーバー/終了でプロジェクト間移動を処理し状態をリセットする', async () => {
    const handleMoveUrlBetweenProjects = vi.fn()
    render(
      <CustomProjectSection
        {...createProps({
          handleMoveUrlBetweenProjects,
        })}
      />,
    )

    await act(async () => {
      dndContextPropsRef.current.onDragStart?.({
        active: {
          id: 'https://a.com',
          data: {
            current: {
              type: 'url',
              url: 'https://a.com',
              projectId: 'project-1',
              title: 'URL A',
            },
          },
        },
      })
    })

    expect(screen.getByText('URL A')).toBeTruthy()
    expect(
      screen
        .getByTestId('project-card-project-1')
        .getAttribute('data-dragged-item'),
    ).toBe('https://a.com')
    expect(
      screen
        .getByTestId('project-card-project-1')
        .getAttribute('data-cross-project-url-drag-active'),
    ).toBe('false')

    await act(async () => {
      dndContextPropsRef.current.onDragOver?.({
        active: { data: { current: { type: 'url', projectId: 'project-1' } } },
        over: { data: { current: { projectId: 'project-1' } } },
      })
    })
    expect(
      screen
        .getByTestId('project-card-project-2')
        .getAttribute('data-drop-target'),
    ).toBe('false')
    expect(
      screen
        .getByTestId('project-card-project-1')
        .getAttribute('data-cross-project-url-drag-active'),
    ).toBe('false')

    await act(async () => {
      dndContextPropsRef.current.onDragOver?.({
        active: { data: { current: { type: 'url', projectId: 'project-1' } } },
        over: { data: { current: { projectId: 'project-2' } } },
      })
    })
    expect(
      screen
        .getByTestId('project-card-project-2')
        .getAttribute('data-drop-target'),
    ).toBe('true')
    expect(
      screen
        .getByTestId('project-card-project-1')
        .getAttribute('data-cross-project-url-drag-active'),
    ).toBe('true')
    expect(
      screen
        .getByTestId('project-card-project-2')
        .getAttribute('data-cross-project-url-drag-active'),
    ).toBe('true')

    await act(async () => {
      dndContextPropsRef.current.onDragOver?.({
        active: { data: { current: { type: 'url', projectId: 'project-1' } } },
        over: undefined,
      })
    })
    expect(
      screen
        .getByTestId('project-card-project-1')
        .getAttribute('data-cross-project-url-drag-active'),
    ).toBe('true')

    await act(async () => {
      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://a.com',
          data: { current: { type: 'url', projectId: 'project-1' } },
        },
        over: {
          data: { current: { type: 'project', projectId: 'project-2' } },
        },
      })
    })

    expect(handleMoveUrlBetweenProjects).toHaveBeenCalledWith(
      'project-1',
      'project-2',
      'https://a.com',
    )
    expect(
      screen
        .getByTestId('project-card-project-2')
        .getAttribute('data-drop-target'),
    ).toBe('false')
    expect(
      screen
        .getByTestId('project-card-project-1')
        .getAttribute('data-cross-project-url-drag-active'),
    ).toBe('false')
  })

  it('ドロップ先 type が project 以外でも projectId があればプロジェクト間移動する', async () => {
    const handleMoveUrlBetweenProjects = vi.fn()
    render(
      <CustomProjectSection
        {...createProps({
          handleMoveUrlBetweenProjects,
        })}
      />,
    )

    await act(async () => {
      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://from-uncategorized.com',
          data: {
            current: { type: 'url', projectId: 'custom-uncategorized' },
          },
        },
        over: {
          data: { current: { type: 'url', projectId: 'project-2' } },
        },
      })
    })

    expect(handleMoveUrlBetweenProjects).toHaveBeenCalledWith(
      'custom-uncategorized',
      'project-2',
      'https://from-uncategorized.com',
    )
  })

  it('ドロップ先 data に projectId がない場合は over.id からターゲットを解決する', async () => {
    const handleMoveUrlBetweenProjects = vi.fn()
    render(
      <CustomProjectSection
        {...createProps({
          handleMoveUrlBetweenProjects,
        })}
      />,
    )

    await act(async () => {
      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://fallback-project.com',
          data: { current: { type: 'url', projectId: 'custom-uncategorized' } },
        },
        over: {
          id: 'project-project-2',
          data: { current: {} },
        },
      })
    })

    await act(async () => {
      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://fallback-uncategorized.com',
          data: { current: { type: 'url', projectId: 'project-1' } },
        },
        over: {
          id: 'uncategorized-project-2',
          data: { current: {} },
        },
      })
    })

    expect(handleMoveUrlBetweenProjects).toHaveBeenNthCalledWith(
      1,
      'custom-uncategorized',
      'project-2',
      'https://fallback-project.com',
    )
    expect(handleMoveUrlBetweenProjects).toHaveBeenNthCalledWith(
      2,
      'project-1',
      'project-2',
      'https://fallback-uncategorized.com',
    )
  })

  it('ヘッダー drop target の over.id からターゲットプロジェクトを解決する', async () => {
    const handleMoveUrlBetweenProjects = vi.fn()
    render(
      <CustomProjectSection
        {...createProps({
          handleMoveUrlBetweenProjects,
        })}
      />,
    )

    await act(async () => {
      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://header-drop.example.com',
          data: { current: { type: 'url', projectId: 'project-1' } },
        },
        over: {
          id: 'project-header-project-2',
          data: { current: {} },
        },
      })
    })

    expect(handleMoveUrlBetweenProjects).toHaveBeenCalledWith(
      'project-1',
      'project-2',
      'https://header-drop.example.com',
    )
  })

  it('ドラッグ中に active.data.current が消えても直前の URL ドラッグ情報で移動を継続する', async () => {
    const handleMoveUrlBetweenProjects = vi.fn()
    render(
      <CustomProjectSection
        {...createProps({
          handleMoveUrlBetweenProjects,
        })}
      />,
    )

    await act(async () => {
      dndContextPropsRef.current.onDragStart?.({
        active: {
          id: 'https://latched.example.com',
          data: {
            current: {
              type: 'url',
              projectId: 'custom-uncategorized',
              title: 'Latched URL',
              url: 'https://latched.example.com',
            },
          },
        },
      })
    })

    await act(async () => {
      dndContextPropsRef.current.onDragOver?.({
        active: {
          id: 'https://latched.example.com',
          data: { current: null },
        },
        over: {
          id: 'project-project-2',
          data: { current: { type: 'project', projectId: 'project-2' } },
        },
      })
    })

    await act(async () => {
      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://latched.example.com',
          data: { current: null },
        },
        over: {
          id: 'project-project-2',
          data: { current: { type: 'project', projectId: 'project-2' } },
        },
      })
    })

    expect(handleMoveUrlBetweenProjects).toHaveBeenCalledWith(
      'custom-uncategorized',
      'project-2',
      'https://latched.example.com',
    )
  })

  it('ドラッグ中に active.data.current が空オブジェクトでも保持済み URL ドラッグ情報を使う', async () => {
    const handleMoveUrlBetweenProjects = vi.fn()
    render(
      <CustomProjectSection
        {...createProps({
          handleMoveUrlBetweenProjects,
        })}
      />,
    )

    await act(async () => {
      dndContextPropsRef.current.onDragStart?.({
        active: {
          id: 'https://latched-empty.example.com',
          data: {
            current: {
              type: 'url',
              projectId: 'custom-uncategorized',
              title: 'Latched Empty URL',
              url: 'https://latched-empty.example.com',
            },
          },
        },
      })
    })

    await act(async () => {
      dndContextPropsRef.current.onDragOver?.({
        active: {
          id: 'https://latched-empty.example.com',
          data: { current: {} },
        },
        over: {
          id: 'project-project-2',
          data: { current: { type: 'project', projectId: 'project-2' } },
        },
      })
    })

    await act(async () => {
      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://latched-empty.example.com',
          data: { current: {} },
        },
        over: {
          id: 'project-project-2',
          data: { current: { type: 'project', projectId: 'project-2' } },
        },
      })
    })

    expect(handleMoveUrlBetweenProjects).toHaveBeenCalledWith(
      'custom-uncategorized',
      'project-2',
      'https://latched-empty.example.com',
    )
  })

  it('over.id が文字列以外・未対応文字列なら移動しない', async () => {
    const handleMoveUrlBetweenProjects = vi.fn()
    render(
      <CustomProjectSection
        {...createProps({
          handleMoveUrlBetweenProjects,
        })}
      />,
    )

    await act(async () => {
      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://invalid-over-id.com',
          data: { current: { type: 'url', projectId: 'project-1' } },
        },
        over: {
          id: 123,
          data: { current: {} },
        },
      })
    })

    await act(async () => {
      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://unknown-over-id.com',
          data: { current: { type: 'url', projectId: 'project-1' } },
        },
        over: {
          id: 'category-drop',
          data: { current: {} },
        },
      })
    })

    expect(handleMoveUrlBetweenProjects).not.toHaveBeenCalled()
  })

  it('プロジェクトドラッグの順序変更を処理し、無効ケースでは何もしない', () => {
    const handleReorderProjects = vi.fn()
    render(
      <CustomProjectSection
        {...createProps({
          handleReorderProjects,
        })}
      />,
    )

    act(() => {
      dndContextPropsRef.current.onDragStart?.({
        active: {
          data: { current: { type: 'project', projectId: 'project-1' } },
        },
      })
    })
    expect(screen.getAllByText('Project One').length).toBe(2)
    expect(
      screen
        .getByTestId('project-card-project-1')
        .getAttribute('data-project-reorder-mode'),
    ).toBe('true')

    act(() => {
      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'project-1',
          data: { current: { type: 'project' } },
        },
        over: { id: 'project-2' },
      })
    })

    expect(arrayMoveMock).toHaveBeenCalledWith(['project-1', 'project-2'], 0, 1)
    expect(handleReorderProjects).toHaveBeenCalledWith([
      'project-2',
      'project-1',
    ])
    expect(
      screen
        .getByTestId('project-card-project-1')
        .getAttribute('data-project-reorder-mode'),
    ).toBe('false')

    act(() => {
      dndContextPropsRef.current.onDragEnd?.({
        active: { id: 'project-1', data: { current: { type: 'project' } } },
        over: { id: 'project-1' },
      })
    })
    expect(handleReorderProjects).toHaveBeenCalledTimes(1)
  })

  it('各種DnDの早期return分岐（dataなし・別タイプ・同一プロジェクト・overなし・handlerなし）を通す', () => {
    const {
      handleReorderProjects: _handleReorderProjects,
      handleMoveUrlBetweenProjects: _handleMoveUrlBetweenProjects,
      ...propsWithoutOptionalHandlers
    } = createProps()
    render(<CustomProjectSection {...propsWithoutOptionalHandlers} />)

    act(() => {
      dndContextPropsRef.current.onDragStart?.({ active: { data: {} } })
      dndContextPropsRef.current.onDragStart?.({
        active: {
          data: { current: { type: 'project', projectId: 'missing' } },
        },
      })
      dndContextPropsRef.current.onDragStart?.({
        active: {
          data: { current: { type: 'url', url: 'https://untitled.com' } },
        },
      })
      dndContextPropsRef.current.onDragOver?.({
        active: { data: { current: { type: 'project' } } },
        over: { data: { current: { projectId: 'project-2' } } },
      })
      dndContextPropsRef.current.onDragStart?.({
        active: {
          data: {
            current: {
              type: 'url',
              url: 'https://untitled.com',
              projectId: 'project-1',
              title: '',
            },
          },
        },
      })
    })
    expect(
      screen
        .getByTestId('project-card-project-2')
        .getAttribute('data-drop-target'),
    ).toBe('false')

    act(() => {
      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'project-1',
          data: { current: { type: 'project' } },
        },
        over: { id: 'project-2' },
      })

      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://same.com',
          data: { current: { type: 'url', projectId: 'project-1' } },
        },
        over: {
          data: { current: { type: 'project', projectId: 'project-1' } },
        },
      })

      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://none.com',
          data: { current: { type: 'url', projectId: 'project-1' } },
        },
        over: undefined,
      })

      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://x.com',
          data: { current: { type: 'url', projectId: 'project-1' } },
        },
        over: {
          data: { current: { type: 'project', projectId: 'project-2' } },
        },
      })

      dndContextPropsRef.current.onDragEnd?.({
        active: {
          id: 'https://x.com',
          data: { current: { type: 'url', projectId: 'project-1' } },
        },
        over: { data: { current: { type: 'url', projectId: 'project-2' } } },
      })
    })

    expect(screen.queryByText('https://x.com')).toBeNull()
  })
})
