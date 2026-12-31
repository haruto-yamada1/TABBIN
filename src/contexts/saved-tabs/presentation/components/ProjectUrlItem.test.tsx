// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MessagingPort } from '@/contexts/saved-tabs/application/ports/MessagingPort'
import type { SavedTabsUserSettingsDto as UserSettings } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

import type { ProjectUrlItemProps } from './ProjectUrlItem'

const { useSortableMock } = vi.hoisted(() => ({
  useSortableMock: vi.fn(),
}))

const projectUrlItemI18nState = vi.hoisted(() => ({
  language: 'ja' as 'en' | 'ja',
}))

vi.mock('@dnd-kit/sortable', () => ({
  useSortable: useSortableMock,
}))

vi.mock('@dnd-kit/utilities', () => ({
  CSS: {
    Transform: {
      toString: () => undefined,
    },
  },
}))

vi.mock('@/features/i18n/context/I18nProvider', async () => {
  const { getMessages } = await vi.importActual<
    // eslint-disable-next-line typescript/consistent-type-imports
    typeof import('@/features/i18n/messages')
  >('@/features/i18n/messages')

  return {
    useI18n: () => ({
      language: projectUrlItemI18nState.language,
      t: (key: string, fallback?: string, values?: Record<string, string>) => {
        const messages = getMessages(projectUrlItemI18nState.language)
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

import { SavedTabsUseCasesProvider } from '@/contexts/saved-tabs/presentation/controllers/SavedTabsUseCasesContext'

import { ProjectUrlItem } from './ProjectUrlItem'
import { getCategoryDisplayName } from './projectUrlItemHelpers'
import { SavedTabsSelectionProvider } from './selection/SavedTabsSelectionProvider'

const sendMessageMock = vi.fn()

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

const createProps = (
  overrides: Partial<ProjectUrlItemProps> = {},
): ProjectUrlItemProps => ({
  item: {
    url: 'https://example.com/path',
    title: 'Example',
  },
  projectId: 'project-1',
  handleOpenUrl: vi.fn(),
  handleDeleteUrl: vi.fn(),
  handleSetCategory: vi.fn(),
  availableCategories: ['A', 'B'],
  isInUncategorizedArea: false,
  settings: defaultSettings,
  ...overrides,
})

/**
 * `ProjectUrlItem` は `useSavedTabsUseCases()` 経由で `messagingPort` を
 * 取り出す (issue #531)。テストではモック port を context 経由で注入する。
 * 渡さない (provider なし) のときは messagingPort が undefined になり、
 * 内部で `void port.send(...)` を呼ぶ経路が no-op になる。
 */
const renderWithMessagingPort = (
  ui: React.ReactElement,
  messagingPort?: MessagingPort,
) => {
  if (!messagingPort) {
    return render(ui)
  }
  const deps = {
    browserTabPort: { open: vi.fn() },
    browserWindowPort: { openWithUrls: vi.fn() },
    categoryAssignmentPort: {
      saveParentCategories: vi.fn(),
      saveTabGroups: vi.fn(),
    },
    categoriesCommandService: { updateDomainCategorySettings: vi.fn() },
    customProjectsCommandService: {
      addCategoryToProject: vi.fn(),
      addUrlToCustomProject: vi.fn(),
      moveUrlBetweenCustomProjects: vi.fn(),
      removeCategoryFromProject: vi.fn(),
      removeUrlFromCustomProject: vi.fn(),
      removeUrlIdsFromAllCustomProjects: vi.fn(),
      removeUrlsFromAllCustomProjects: vi.fn(),
      removeUrlsFromCustomProject: vi.fn(),
      renameCategoryInProject: vi.fn(),
      reorderProjectUrls: vi.fn(),
      setUrlCategory: vi.fn(),
      updateCategoryOrder: vi.fn(),
      updateProjectKeywords: vi.fn(),
    },
    customProjectRepository: {} as never,
    domainCategoryMappingRepository: {} as never,
    domainCategorySettingsRepository: {} as never,
    migrationPort: {} as never,
    messagingPort,
    parentCategoryRepository: {} as never,
    removeSubCategoryFromTabGroupPort: {
      removeSubCategoryFromTabGroup: vi.fn(),
    },
    setCategoryKeywordsPort: { setCategoryKeywords: vi.fn() },
    storageChangePort: { subscribe: () => () => {} },
    tabGroupRepository: {} as never,
    urlRecordRepository: {} as never,
    userSettingsRepository: {} as never,
  } as never
  return render(
    <SavedTabsUseCasesProvider value={{ deps, useCases: {} as never }}>
      {ui}
    </SavedTabsUseCasesProvider>,
  )
}

describe('ProjectUrlItem', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sendMessageMock.mockResolvedValue(undefined)
    useSortableMock.mockReturnValue({
      attributes: {},
      listeners: {},
      setNodeRef: vi.fn(),
      transform: null,
      transition: undefined,
      isDragging: false,
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('選択モードでは行クリックで開かず、選択した URL を削除コールバックへ渡す', async () => {
    const user = userEvent.setup()
    const handleOpenUrl = vi.fn()
    const onDelete = vi.fn(async () => {})
    const item = {
      url: 'https://example.com/path',
      title: 'Example',
    }

    render(
      <SavedTabsSelectionProvider
        scopeKey=''
        confirmDeleteAll={false}
        hasSelectableTabs
        onOpen={async () => {}}
        onDelete={onDelete}
      >
        <ProjectUrlItem {...createProps({ handleOpenUrl, item })} />
      </SavedTabsSelectionProvider>,
    )

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'タブを選択' }))
    expect(screen.queryByTestId('project-url-drag-handle')).toBeNull()
    const actionBar = screen.getByTestId('project-url-action-bar')
    expect(actionBar).toHaveClass('invisible')
    expect(actionBar).not.toHaveClass('group-hover:opacity-100')
    expect(screen.getByTestId('project-url-item')).not.toHaveClass('bg-accent')

    const link = screen.getByRole('link', { name: 'Example' })
    await user.click(link)
    expect(handleOpenUrl).not.toHaveBeenCalled()
    expect(
      screen.getByRole('checkbox', { name: 'Exampleを選択' }),
    ).toBeChecked()
    expect(screen.getByTestId('project-url-item')).toHaveClass('bg-accent')

    await user.click(screen.getByRole('button', { name: '選択したタブを削除' }))
    expect(onDelete).toHaveBeenCalledExactlyOnceWith([
      { groupId: 'project-1', title: 'Example', url: item.url },
    ])
  })

  it('keeps identical URLs in separate projects independently draggable and restores focus to the handle', () => {
    const setActivatorNodeRef = vi.fn()
    useSortableMock.mockReturnValue({
      attributes: {},
      listeners: {},
      setNodeRef: vi.fn(),
      setActivatorNodeRef,
      transform: null,
      transition: undefined,
      isDragging: false,
    })
    const props = createProps()
    render(
      <>
        <ProjectUrlItem {...props} />
        <ProjectUrlItem {...props} projectId='project-2' />
      </>,
    )
    const ids = useSortableMock.mock.calls.map(([options]) => options.id)
    expect(new Set(ids).size).toBe(2)
    expect(setActivatorNodeRef).toHaveBeenCalledWith(
      screen.getAllByTestId('project-url-drag-handle')[0],
    )
  })

  it('未分類URLを描画しリンククリックと即時削除を処理する', async () => {
    const user = userEvent.setup()
    const handleOpenUrl = vi.fn()
    const handleDeleteUrl = vi.fn()
    const item = {
      url: 'https://example.com/long/path',
      title: '',
      notes: 'memo',
    }

    renderWithMessagingPort(
      <ProjectUrlItem
        {...createProps({
          item,
          handleOpenUrl,
          handleDeleteUrl,
          settings: { ...defaultSettings, confirmDeleteEach: false },
        })}
      />,
    )

    const listItem = screen.getByTestId('project-url-item')
    expect(listItem).toBeTruthy()
    expect(listItem?.getAttribute('data-url')).toBe(item.url)
    expect(listItem?.getAttribute('data-project-id')).toBe('project-1')
    expect(listItem?.getAttribute('data-category')).toBeNull()
    expect(listItem?.getAttribute('data-has-category')).toBe('false')
    expect(listItem?.getAttribute('data-category-level')).toBe('0')
    expect(listItem?.getAttribute('data-parent-type')).toBe('')
    expect(listItem?.getAttribute('data-in-uncategorized')).toBe('false')
    expect(listItem?.className).not.toContain('pl-2')
    expect(listItem?.className).not.toContain('border-l-2')
    const dragHandle = screen.getByTestId('project-url-drag-handle')
    expect(dragHandle?.className).not.toContain('opacity-')
    const actionBar = screen.getByTestId('project-url-action-bar')
    expect(actionBar?.className).toContain('group-focus-within:opacity-100')

    const link = screen.getByRole('link', { name: item.url })
    expect(link.className).toContain('min-w-0')
    expect(link).toHaveAttribute('href', item.url)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.getAllByRole('button')).toHaveLength(2)
    const titleLabel = screen.getByTestId('project-url-title')
    expect(titleLabel?.className).toContain('min-w-0')
    expect(titleLabel?.className).toContain('truncate')
    await user.click(link)
    expect(handleOpenUrl).toHaveBeenCalledWith(item.url)

    await user.click(
      screen.getByRole('button', {
        name: 'タブを削除: https://example.com/long/path',
      }),
    )
    expect(handleDeleteUrl).toHaveBeenCalledWith('project-1', item.url)

    expect(useSortableMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: JSON.stringify(['project-url', 'project-1', item.url]),
        data: expect.objectContaining({
          type: 'url',
          url: item.url,
          projectId: 'project-1',
          title: item.url.substring(0, 30),
          isUncategorized: true,
          notes: item.notes,
          isCategory: false,
          canMoveToUncategorized: true,
          originalCategory: undefined,
          hasCategory: false,
          parent: undefined,
          isInUncategorizedArea: false,
        }),
      }),
    )
  })

  it('空白のみのタイトルでは削除ボタンの名前がURLへフォールバックする', async () => {
    const user = userEvent.setup()
    const handleDeleteUrl = vi.fn()
    const item = {
      url: 'https://example.com/long/path',
      title: '   ',
      notes: 'memo',
    }

    renderWithMessagingPort(
      <ProjectUrlItem
        {...createProps({
          item,
          handleOpenUrl: vi.fn(),
          handleDeleteUrl,
          settings: { ...defaultSettings, confirmDeleteEach: false },
        })}
      />,
    )

    await user.click(
      screen.getByRole('button', {
        name: 'タブを削除: https://example.com/long/path',
      }),
    )
    expect(handleDeleteUrl).toHaveBeenCalledWith('project-1', item.url)
  })

  it('通常クリックとEnterだけをTABBIN処理し標準リンク操作へ委譲する', async () => {
    const user = userEvent.setup()
    const handleOpenUrl = vi.fn()
    const item = {
      url: 'https://example.com/path',
      title: 'Example',
    }

    render(
      <ProjectUrlItem
        {...createProps({
          item,
          handleOpenUrl,
        })}
      />,
    )

    const link = screen.getByRole('link', { name: 'Example' })
    const managedClick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
    })
    link.dispatchEvent(managedClick)

    expect(managedClick.defaultPrevented).toBe(true)
    expect(handleOpenUrl).toHaveBeenCalledTimes(1)

    for (const init of [
      { button: 1 },
      { button: 0, ctrlKey: true },
      { button: 0, metaKey: true },
      { button: 0, shiftKey: true },
      { button: 0, altKey: true },
    ]) {
      const delegatedClick = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        ...init,
      })
      link.dispatchEvent(delegatedClick)
      expect(delegatedClick.defaultPrevented).toBe(false)
    }
    expect(handleOpenUrl).toHaveBeenCalledTimes(1)

    const contextMenu = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
    })
    link.dispatchEvent(contextMenu)
    expect(contextMenu.defaultPrevented).toBe(false)

    link.focus()
    await user.keyboard('{Enter}')
    expect(handleOpenUrl).toHaveBeenCalledTimes(2)
  })

  it('許可されないprotocolのURLはリンクとして描画しない', () => {
    const unsafeUrl = ['java', 'script:alert(1)'].join('')

    render(
      <ProjectUrlItem
        {...createProps({
          item: {
            url: unsafeUrl,
            title: 'Unsafe URL',
          },
        })}
      />,
    )

    expect(screen.queryByRole('link', { name: 'Unsafe URL' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Unsafe URL' })).toBeNull()
  })

  it('サブカテゴリ付きURLを描画し確認ダイアログ経由で削除する', async () => {
    const user = userEvent.setup()
    useSortableMock.mockReturnValueOnce({
      attributes: { 'data-attr': 'x' },
      listeners: { onPointerDown: vi.fn() },
      setNodeRef: vi.fn(),
      transform: null,
      transition: undefined,
      isDragging: true,
    })

    const handleDeleteUrl = vi.fn()
    const item = {
      url: 'https://example.com/doc',
      title: 'Doc',
      category: 'Parent/Child',
    }

    renderWithMessagingPort(
      <ProjectUrlItem
        {...createProps({
          item,
          handleDeleteUrl,
          parentType: 'category',
          isInUncategorizedArea: true,
          settings: { ...defaultSettings, confirmDeleteEach: true },
        })}
      />,
    )

    const listItem = screen.getByTestId('project-url-item')
    expect(listItem?.className).toContain('bg-secondary/50')
    expect(listItem?.className).toContain('opacity-50')
    expect(listItem?.className).toContain('pl-2')
    expect(listItem?.className).not.toContain('border-l-2')
    expect(listItem?.getAttribute('data-category')).toBe('Parent/Child')
    expect(listItem?.getAttribute('data-has-category')).toBe('true')
    expect(listItem?.getAttribute('data-category-level')).toBe('1')
    expect(listItem?.getAttribute('data-parent-type')).toBe('category')
    expect(listItem?.getAttribute('data-in-uncategorized')).toBe('true')

    expect(screen.getByText('Child')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Doc/ })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'タブを削除: Doc' }))
    const confirmButton = await screen.findByRole('button', {
      name: '削除',
    })
    await user.click(confirmButton)

    expect(handleDeleteUrl).toHaveBeenCalledWith('project-1', item.url)

    expect(useSortableMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          parent: { type: 'category', id: 'category-project-1' },
          originalCategory: 'Parent/Child',
          hasCategory: true,
          isInUncategorizedArea: true,
        }),
      }),
    )
  })

  it('カテゴリ表示名ヘルパーは未指定時に空文字を返す', () => {
    expect(getCategoryDisplayName()).toBe('')
  })

  it('外部D&D成立時に MessagingPort.send を urlDropped メッセージで呼ぶ', () => {
    using addEventListenerSpy = vi.spyOn(window, 'addEventListener')
    const item = {
      url: 'https://example.com/doc',
      title: 'Doc',
    }

    renderWithMessagingPort(<ProjectUrlItem {...createProps({ item })} />, {
      send: sendMessageMock,
    })

    const link = screen.getByRole('link', { name: 'Doc' })
    const dataTransfer = {
      setData: vi.fn(),
      dropEffect: 'link',
    }

    fireEvent.dragStart(link, { dataTransfer })
    const blurCall = [...addEventListenerSpy.mock.calls]
      .toReversed()
      .find(([eventName]) => eventName === 'blur')
    if (!blurCall || !(blurCall[1] instanceof Function)) {
      throw new Error('blur handler was not captured')
    }
    blurCall[1](new Event('blur'))
    fireEvent.dragEnd(link, { dataTransfer })

    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'urlDropped',
        url: item.url,
        groupId: 'project-1',
        fromExternal: true,
      }),
    )
  })

  it('dropEffectがlink以外なら MessagingPort.send を urlDropped で呼ばない', () => {
    using addEventListenerSpy = vi.spyOn(window, 'addEventListener')
    const item = {
      url: 'https://example.com/doc',
      title: 'Doc',
    }

    renderWithMessagingPort(<ProjectUrlItem {...createProps({ item })} />, {
      send: sendMessageMock,
    })

    const link = screen.getByRole('link', { name: 'Doc' })
    const dataTransfer = {
      setData: vi.fn(),
      dropEffect: 'none',
    }

    fireEvent.dragStart(link, { dataTransfer })
    const blurCall = [...addEventListenerSpy.mock.calls]
      .toReversed()
      .find(([eventName]) => eventName === 'blur')
    if (!blurCall || !(blurCall[1] instanceof Function)) {
      throw new Error('blur handler was not captured')
    }
    blurCall[1](new Event('blur'))
    fireEvent.dragEnd(link, { dataTransfer })

    expect(sendMessageMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'urlDropped' }),
    )
  })

  it('ドラッグ終了後にblurが発生しても MessagingPort.send を urlDropped で呼ばない', () => {
    using addEventListenerSpy = vi.spyOn(window, 'addEventListener')
    const item = {
      url: 'https://example.com/doc',
      title: 'Doc',
    }

    renderWithMessagingPort(<ProjectUrlItem {...createProps({ item })} />, {
      send: sendMessageMock,
    })

    const link = screen.getByRole('link', { name: 'Doc' })
    const dataTransfer = {
      setData: vi.fn(),
      dropEffect: 'link',
    }

    fireEvent.dragStart(link, { dataTransfer })
    const blurCall = [...addEventListenerSpy.mock.calls]
      .toReversed()
      .find(([eventName]) => eventName === 'blur')
    if (!blurCall || !(blurCall[1] instanceof Function)) {
      throw new Error('blur handler was not captured')
    }
    fireEvent.dragEnd(link, { dataTransfer })
    blurCall[1](new Event('blur'))

    expect(sendMessageMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'urlDropped' }),
    )
  })

  it('dropEffectがcopyならblurなしでも MessagingPort.send を urlDropped で呼ぶ', () => {
    const item = {
      url: 'https://example.com/doc',
      title: 'Doc',
    }

    renderWithMessagingPort(<ProjectUrlItem {...createProps({ item })} />, {
      send: sendMessageMock,
    })

    const link = screen.getByRole('link', { name: 'Doc' })
    const dataTransfer = {
      setData: vi.fn(),
      dropEffect: 'copy',
    }

    fireEvent.dragStart(link, { dataTransfer })
    fireEvent.dragEnd(link, { dataTransfer })

    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'urlDropped',
        url: item.url,
        groupId: 'project-1',
        fromExternal: true,
      }),
    )
  })

  it('dragStart で MessagingPort.send を urlDragStarted メッセージで呼ぶ', () => {
    const item = {
      url: 'https://example.com/doc',
      title: 'Doc',
    }

    renderWithMessagingPort(<ProjectUrlItem {...createProps({ item })} />, {
      send: sendMessageMock,
    })

    const link = screen.getByRole('link', { name: 'Doc' })
    const dataTransfer = {
      setData: vi.fn(),
      dropEffect: 'none',
    }

    fireEvent.dragStart(link, { dataTransfer })

    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'urlDragStarted',
        url: item.url,
        groupId: 'project-1',
      }),
    )
  })
})
