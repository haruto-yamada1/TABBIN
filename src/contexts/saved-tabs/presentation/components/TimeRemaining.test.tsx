// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SavedTabsUserSettingsDto as UserSettings } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

const { dndContextHandlersRef, reorderTabGroupUrlsUseCaseMock } = vi.hoisted(
  () => ({
    dndContextHandlersRef: {
      current: {} as {
        onDragEnd?: (event: {
          active: { id: string }
          over: { id: string } | null
        }) => void | Promise<void>
      },
    },
    reorderTabGroupUrlsUseCaseMock: vi.fn(),
  }),
)

vi.mock('@dnd-kit/core', () => ({
  DndContext: ({
    children,
    onDragEnd,
  }: {
    children: React.ReactNode
    onDragEnd?: (event: {
      active: { id: string }
      over: { id: string } | null
    }) => void | Promise<void>
  }) => {
    dndContextHandlersRef.current = onDragEnd !== undefined ? { onDragEnd } : {}
    return <div data-testid='dnd-context'>{children}</div>
  },
  KeyboardSensor: vi.fn(),
  PointerSensor: vi.fn(),
  closestCenter: 'closestCenter',
  useSensor: vi.fn(() => 'sensor'),
  useSensors: vi.fn(() => ['sensor']),
}))

vi.mock('@dnd-kit/sortable', () => ({
  SortableContext: ({ children }: { children: React.ReactNode }) => (
    <div data-testid='sortable-context'>{children}</div>
  ),
  arrayMove: <T,>(array: T[], from: number, to: number) => {
    const next = [...array]
    const [removed] = next.splice(from, 1)
    if (removed !== undefined) {
      next.splice(to, 0, removed)
    }
    return next
  },
  sortableKeyboardCoordinates: vi.fn(),
  verticalListSortingStrategy: 'verticalListSortingStrategy',
}))

vi.mock('./SortableUrlItem', () => ({
  SortableUrlItem: ({
    url,
    urlRecordId,
  }: {
    url: string
    urlRecordId?: string
  }) => (
    <li data-testid='sortable-url-item' data-url-record-id={urlRecordId}>
      {url}
    </li>
  ),
}))

import { toast } from 'sonner'

import { UrlReorderAvailabilityContext } from '@/contexts/saved-tabs/presentation/controllers/UrlReorderAvailabilityContext'

import { CategorySection } from './TimeRemaining'

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}))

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

const createProps = () => ({
  categoryName: 'Work',
  groupId: 'group-1',
  urls: [
    { url: 'https://a.com', title: 'A' },
    { url: 'https://b.com', title: 'B' },
    { url: 'https://c.com', title: 'C' },
  ],
  handleDeleteUrl: vi.fn(),
  handleOpenTab: vi.fn(),
  handleUpdateUrls: vi.fn(),
  settings: defaultSettings,
  reorderTabGroupUrlsUseCase:
    reorderTabGroupUrlsUseCaseMock as unknown as NonNullable<
      Parameters<typeof CategorySection>[0]['reorderTabGroupUrlsUseCase']
    >,
})

describe('CategorySection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    reorderTabGroupUrlsUseCaseMock.mockReset()
    dndContextHandlersRef.current = {}
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('DnD用URLとは別に表示レコードの永続IDを行へ渡す', () => {
    const props = createProps()
    render(
      <CategorySection
        {...props}
        urls={[{ id: 'persistent-a', url: 'https://a.com', title: 'A' }]}
      />,
    )
    expect(screen.getByTestId('sortable-url-item')).toHaveAttribute(
      'data-url-record-id',
      'persistent-a',
    )
  })

  it('ドロップ後に先に表示順を更新し、保存完了後に親更新を通知する', async () => {
    let resolvePersist: (() => void) | null = null
    reorderTabGroupUrlsUseCaseMock.mockImplementation(
      async () =>
        new Promise<void>((resolve) => {
          resolvePersist = resolve
        }),
    )
    const props = createProps()
    render(<CategorySection {...props} />)

    expect(
      screen
        .getAllByTestId('sortable-url-item')
        .map((node) => node.textContent),
    ).toStrictEqual(['https://a.com', 'https://b.com', 'https://c.com'])

    act(() => {
      void dndContextHandlersRef.current.onDragEnd?.({
        active: { id: 'https://a.com' },
        over: { id: 'https://b.com' },
      })
    })

    expect(
      screen
        .getAllByTestId('sortable-url-item')
        .map((node) => node.textContent),
    ).toStrictEqual(['https://b.com', 'https://a.com', 'https://c.com'])
    expect(props.handleUpdateUrls).not.toHaveBeenCalled()

    act(() => {
      resolvePersist?.()
    })

    await waitFor(() => {
      expect(props.handleUpdateUrls).toHaveBeenCalledWith('group-1', [
        { url: 'https://b.com', title: 'B' },
        { url: 'https://a.com', title: 'A' },
        { url: 'https://c.com', title: 'C' },
      ])
    })
  })

  it('保存に失敗した場合は表示順を元に戻して親更新を呼ばない', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    reorderTabGroupUrlsUseCaseMock.mockRejectedValueOnce(
      new Error('save failed'),
    )
    const props = createProps()
    render(<CategorySection {...props} />)

    act(() => {
      void dndContextHandlersRef.current.onDragEnd?.({
        active: { id: 'https://a.com' },
        over: { id: 'https://b.com' },
      })
    })

    await waitFor(() => {
      expect(
        screen
          .getAllByTestId('sortable-url-item')
          .map((node) => node.textContent),
      ).toStrictEqual(['https://a.com', 'https://b.com', 'https://c.com'])
    })
    expect(props.handleUpdateUrls).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('overがない場合と同一IDドロップでは並び替えを実行しない', () => {
    const props = createProps()
    render(<CategorySection {...props} />)

    act(() => {
      void dndContextHandlersRef.current.onDragEnd?.({
        active: { id: 'https://a.com' },
        over: null,
      })
    })
    act(() => {
      void dndContextHandlersRef.current.onDragEnd?.({
        active: { id: 'https://a.com' },
        over: { id: 'https://a.com' },
      })
    })

    expect(reorderTabGroupUrlsUseCaseMock).not.toHaveBeenCalled()
    expect(props.handleUpdateUrls).not.toHaveBeenCalled()
    expect(
      screen
        .getAllByTestId('sortable-url-item')
        .map((node) => node.textContent),
    ).toStrictEqual(['https://a.com', 'https://b.com', 'https://c.com'])
  })

  it.each([
    ['https://a.com', 'https://b.com'],
    ['https://b.com', 'https://a.com'],
  ])(
    'お気に入り境界をまたぐドロップ %s → %s を保存しない',
    async (source, target) => {
      const props = createProps()
      render(
        <CategorySection
          {...props}
          urls={props.urls.map((url, index) => ({
            ...url,
            isFavorite: index === 0,
          }))}
        />,
      )
      await act(async () => {
        await dndContextHandlersRef.current.onDragEnd?.({
          active: { id: source },
          over: { id: target },
        })
      })
      expect(reorderTabGroupUrlsUseCaseMock).not.toHaveBeenCalled()
      expect(props.handleUpdateUrls).not.toHaveBeenCalled()
      expect(toast.success).not.toHaveBeenCalled()
    },
  )

  it('お気に入りのみの並べ替えでも非表示URLと他カテゴリの位置を保持する', async () => {
    const props = createProps()
    const [normal, first, second] = props.urls
    if (!normal || !first || !second) {
      throw new Error('Reorder fixture requires three URLs')
    }
    const favoriteOne = { ...first, isFavorite: true }
    const favoriteTwo = { ...second, isFavorite: true }
    const manualUrls = [
      normal,
      favoriteOne,
      {
        url: 'https://hidden.com',
        title: 'Hidden',
        isFavorite: true,
        subCategory: 'Other',
      },
      favoriteTwo,
    ]
    render(
      <CategorySection
        {...props}
        manualUrls={manualUrls}
        urls={[favoriteOne, favoriteTwo]}
      />,
    )
    await act(async () => {
      await dndContextHandlersRef.current.onDragEnd?.({
        active: { id: 'https://b.com' },
        over: { id: 'https://c.com' },
      })
    })
    expect(reorderTabGroupUrlsUseCaseMock).toHaveBeenCalledExactlyOnceWith({
      tabGroupId: 'group-1',
      newUrlOrder: [
        'https://a.com',
        'https://c.com',
        'https://hidden.com',
        'https://b.com',
      ],
    })
    expect(
      screen
        .getAllByTestId('sortable-url-item')
        .map((node) => node.textContent),
    ).toEqual(['https://c.com', 'https://b.com'])
  })
})

it('日時ソート表示中のドロップでは保存済み手動順を変更しない', async () => {
  reorderTabGroupUrlsUseCaseMock.mockClear()
  const props = createProps()
  render(
    <UrlReorderAvailabilityContext value={false}>
      <CategorySection {...props} />
    </UrlReorderAvailabilityContext>,
  )
  await act(async () => {
    await dndContextHandlersRef.current.onDragEnd?.({
      active: { id: 'https://a.com' },
      over: { id: 'https://c.com' },
    })
  })
  expect(reorderTabGroupUrlsUseCaseMock).not.toHaveBeenCalled()
  expect(props.handleUpdateUrls).not.toHaveBeenCalled()
})
