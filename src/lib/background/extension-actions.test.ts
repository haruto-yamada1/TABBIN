import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { UserSettings } from '@/contexts/settings/public-api'
import { UserSettingsReadError } from '@/lib/storage/settings'
import type * as UserSettingsModule from '@/lib/storage/settings'

const mocked = vi.hoisted(() => ({
  dataPlaneSaveTabs: vi.fn(),
  getUserSettings: vi.fn(),
  openSavedTabsPage: vi.fn(),
  showNotification: vi.fn(),
  proveCapturedTitleUnowned: vi.fn(),
  recoverRecordedBaseTitle: vi.fn(),
}))
vi.mock('@/lib/browser/prove-unmarked-tab-title', () => ({
  proveCapturedTitleUnowned: mocked.proveCapturedTitleUnowned,
  recoverRecordedBaseTitle: mocked.recoverRecordedBaseTitle,
}))
vi.mock('wxt/browser', () => ({
  get browser() {
    return globalThis.chrome
  },
}))
vi.mock('@/app/composition/backgroundSavedTabsDataPlane', () => ({
  getBackgroundSavedTabsDataPlane: () => ({
    saveTabs: mocked.dataPlaneSaveTabs,
  }),
}))
vi.mock('@/lib/storage/settings', async (importOriginal) => ({
  ...(await importOriginal<typeof UserSettingsModule>()),
  getUserSettings: mocked.getUserSettings,
  requireUserSettings: mocked.getUserSettings,
}))
vi.mock('./saved-tabs-page', () => ({
  openSavedTabsPage: mocked.openSavedTabsPage,
}))
vi.mock('./notification', () => ({
  showNotification: mocked.showNotification,
}))

import {
  saveOpenTabs,
  handleCapturePreview,
  handleExtensionActionClick,
  handleSaveAllWindowsTabs,
  handleSaveAllWindowsTabsOnly,
  handleSaveCurrentTab,
  handleSaveCurrentTabOnly,
  handleSaveLink,
  handleSaveSelectedTabs,
  handleSaveSelectedTabsOnly,
  handleSaveSameDomainTabs,
  handleSaveSameDomainTabsOnly,
  handleSaveWindowTabs,
  handleSaveWindowTabsOnly,
} from './extension-actions'

type SendTabMessage = (
  id: number,
  message: unknown,
  options?: { frameId: number },
) => Promise<unknown>

type TabsHarness = {
  create: ReturnType<typeof vi.fn>
  query: ReturnType<
    typeof vi.fn<(options: chrome.tabs.QueryInfo) => Promise<chrome.tabs.Tab[]>>
  >
  setTabs: (tabs: chrome.tabs.Tab[]) => void
  remove: ReturnType<typeof vi.fn>
  getAllWindows: ReturnType<typeof vi.fn>
  sendMessage: ReturnType<typeof vi.fn<SendTabMessage>>
}
const createChromeTabsHarness = (): TabsHarness => {
  const liveTabs = new Map<number, chrome.tabs.Tab>()
  const query = vi.fn(async (_options: chrome.tabs.QueryInfo) => [
    ...liveTabs.values(),
  ])
  const getAllWindows = vi.fn(
    async (): Promise<{ tabs?: chrome.tabs.Tab[] }[]> => [
      { tabs: [...liveTabs.values()] },
    ],
  )
  const setTabs = (tabs: chrome.tabs.Tab[]) => {
    liveTabs.clear()
    for (const tab of tabs) {
      if (tab.id !== undefined) {
        liveTabs.set(tab.id, tab)
      }
    }
  }
  let pending: Record<string, unknown> = {}
  const create = vi.fn(async () => ({ id: 9998 }))
  const remove = vi.fn(async () => undefined)
  const get = vi.fn(async (id: number) => {
    const found = liveTabs.get(id)
    if (!found) {
      throw new Error('Tab not found')
    }
    return found
  })

  const sendMessage = vi.fn<SendTabMessage>(async () => undefined)
  ;(
    globalThis as {
      chrome?: typeof chrome
    }
  ).chrome = {
    runtime: { getURL: (path: string) => `chrome-extension://tabbin${path}` },
    storage: {
      session: {
        get: vi.fn(async () => pending),
        set: vi.fn(async (value: Record<string, unknown>) => {
          pending = value
        }),
        remove: vi.fn(async () => {
          pending = {}
        }),
      },
    },
    tabs: {
      create,
      query,
      get,
      remove,
      sendMessage,
    },
    windows: {
      getAll: getAllWindows,
    },
  } as unknown as typeof chrome
  return {
    create,
    query,
    setTabs,
    remove,
    getAllWindows,
    sendMessage,
  }
}
const buildSettings = (override: Partial<UserSettings> = {}): UserSettings => ({
  removeTabAfterOpen: true,
  removeTabAfterExternalDrop: true,
  focusExistingOpenTab: false,
  protectFavoriteFromAutoRemoval: true,
  excludePatterns: ['about:', 'chrome://', 'ignore.example'],
  enableCategories: true,
  autoDeletePeriod: 'never',
  showRelativeSavedTime: false,
  showSavedTime: false,
  clickBehavior: 'saveWindowTabs',
  excludePinnedTabs: true,
  openUrlInBackground: true,
  openAllInNewWindow: false,
  confirmDeleteAll: false,
  confirmDeleteEach: false,
  colors: {},
  ...override,
})
const tab = (partial: Partial<chrome.tabs.Tab>): chrome.tabs.Tab =>
  ({
    id: partial.id,
    url: partial.url,
    title: partial.title,
    pinned: partial.pinned ?? false,
    active: partial.active ?? true,
  }) as chrome.tabs.Tab
describe('extension-actions モジュール', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocked.getUserSettings.mockResolvedValue(buildSettings())
    mocked.openSavedTabsPage.mockResolvedValue(9999)
    mocked.showNotification.mockResolvedValue(undefined)
    mocked.proveCapturedTitleUnowned.mockResolvedValue(false)
    mocked.dataPlaneSaveTabs.mockImplementation(
      async (tabs: { url: string }[]) => ({
        savedUrls: tabs.map(({ url }) => url),
      }),
    )
  })

  describe('saveOpenTabs', () => {
    const original = {
      id: 1,
      url: 'https://one.test/',
      windowId: 3,
      pinned: false,
    }
    const live = { ...tab(original), ...original, incognito: false }

    it('saves only the requested tab, keeping a duplicate in another window open', async () => {
      const harness = createChromeTabsHarness()
      harness.setTabs([live, { ...live, id: 2, windowId: 4 }])
      expect(await saveOpenTabs([original], false)).toEqual({
        saved: 1,
        skipped: 0,
        failed: 0,
        unverifiedTitle: 0,
        closed: 0,
      })
      expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledWith([
        expect.objectContaining(original),
      ])
      expect(harness.remove).not.toHaveBeenCalled()
      expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
    })

    it('rechecks the browser snapshot and never closes stale, excluded, private or unconfirmed tabs', async () => {
      const harness = createChromeTabsHarness()
      const tabs = [
        live,
        { ...live, id: 2, url: 'https://two.test/' },
        { ...live, id: 3, incognito: true },
        { ...live, id: 4, url: 'https://ignore.example/' },
        { ...live, id: 5 },
        { ...live, id: 6 },
        { ...live, id: 7, pinned: true },
      ]
      harness.setTabs(tabs)
      mocked.getUserSettings.mockResolvedValue(
        buildSettings({ excludePinnedTabs: false }),
      )
      mocked.dataPlaneSaveTabs.mockResolvedValueOnce({
        savedUrls: [original.url],
      })
      const result = await saveOpenTabs(
        tabs.map((t) => ({
          ...t,
          windowId: t.id === 5 ? 77 : t.windowId,
          url: t.id === 6 ? 'https://before.test/' : t.url,
        })),
        true,
      )
      expect(result).toEqual({
        saved: 2,
        skipped: 4,
        failed: 1,
        unverifiedTitle: 0,
        closed: 1,
      })
      expect(harness.remove).toHaveBeenCalledExactlyOnceWith(1)
    })

    it('never closes a navigated tab or any tab on failed persistence', async () => {
      const harness = createChromeTabsHarness()
      harness.setTabs([live])
      mocked.dataPlaneSaveTabs.mockRejectedValueOnce(new Error('save failed'))
      expect(await saveOpenTabs([original], true)).toMatchObject({
        saved: 0,
        failed: 1,
        closed: 0,
      })
      mocked.dataPlaneSaveTabs.mockImplementationOnce(() => {
        harness.setTabs([{ ...live, url: 'https://new.test/' }])
        return { savedUrls: [original.url] }
      })
      expect(await saveOpenTabs([original], true)).toMatchObject({
        saved: 1,
        closed: 0,
      })
      expect(harness.remove).not.toHaveBeenCalled()
    })
  })

  it('reviews a bulk toolbar capture before saving or closing any source tab', async () => {
    const harness = createChromeTabsHarness()
    const tabs = Array.from({ length: 10 }, (_, index) => ({
      ...tab({ id: index + 1, url: `https://example.test/${index}` }),
      windowId: 10,
    }))
    harness.setTabs(tabs)

    await handleExtensionActionClick(tabs[0])

    expect(harness.create).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining('/capture-preview.html'),
      }),
    )
    expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
    expect(harness.remove).not.toHaveBeenCalled()
  })

  it('discards a pending capture without saving, closing, or permitting replay', async () => {
    const harness = createChromeTabsHarness()
    harness.setTabs([
      { ...tab({ id: 1, url: 'https://example.test/' }), windowId: 10 },
    ])
    await handleSaveWindowTabs({ windowId: 10, preview: 'always' })

    await expect(handleCapturePreview('saveAndClose', 1)).resolves.toEqual({
      status: 'unavailable',
    })
    await expect(handleCapturePreview('cancel', 9998)).resolves.toEqual({
      status: 'cancelled',
    })
    await expect(handleCapturePreview('saveAndClose', 9998)).resolves.toEqual({
      status: 'unavailable',
    })
    expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
    expect(harness.remove).not.toHaveBeenCalled()
  })

  it('uses the persistence receipt and rechecks the window just before closing', async () => {
    const harness = createChromeTabsHarness()
    const source = [1, 2, 3].map((id) => ({
      ...tab({ id, url: `https://example.test/${id}` }),
      windowId: 10,
    }))
    harness.setTabs(source)
    await handleSaveWindowTabs({ windowId: 10, preview: 'always' })
    mocked.dataPlaneSaveTabs.mockImplementationOnce(async () => {
      harness.setTabs(
        source.map((tab) => (tab.id === 3 ? { ...tab, windowId: 11 } : tab)),
      )
      return { savedUrls: ['https://example.test/1', 'https://example.test/3'] }
    })

    const [approved, duplicate] = await Promise.all([
      handleCapturePreview('saveAndClose', 9998),
      handleCapturePreview('saveAndClose', 9998),
    ])

    expect(approved).toEqual({
      status: 'done',
      result: {
        saved: 2,
        failed: 1,
        unverifiedTitle: 0,
        skipped: 0,
        closed: 1,
      },
    })
    expect(duplicate).toEqual({ status: 'unavailable' })
    expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledOnce()
    expect(harness.remove).toHaveBeenCalledExactlyOnceWith(1)
  })

  describe('ブラウザで選択したタブの保存', () => {
    const selectedTab = (
      id: number,
      url: string | undefined = `https://selected.example/${id}`,
      properties: Partial<chrome.tabs.Tab> = {},
    ): chrome.tabs.Tab => ({
      ...tab({ id, url, title: `Tab ${id}` }),
      active: false,
      highlighted: true,
      windowId: 10,
      ...properties,
    })

    it('設定を読む前の選択だけを対象にし、別ウィンドウや後から選択したタブを閉じない', async () => {
      const browserTabs = createChromeTabsHarness()
      const first = selectedTab(1)
      const duplicate = selectedTab(2, first.url)
      const unselected = selectedTab(3, undefined, { highlighted: false })
      const foreign = selectedTab(4, undefined, { windowId: 20 })
      const pinned = selectedTab(5, undefined, { pinned: true })
      const excluded = selectedTab(6, 'https://ignore.example/')
      const internal = selectedTab(7, 'about:config')
      const tabs = [
        first,
        duplicate,
        unselected,
        foreign,
        pinned,
        excluded,
        internal,
      ]
      browserTabs.setTabs(tabs)
      browserTabs.query.mockImplementationOnce(
        async ({ highlighted, windowId }) =>
          tabs.filter(
            (tab) =>
              tab.highlighted === highlighted && tab.windowId === windowId,
          ),
      )
      const settings = Promise.withResolvers<UserSettings>()
      mocked.getUserSettings.mockReturnValueOnce(settings.promise)

      const result = handleSaveSelectedTabs(10)
      expect(browserTabs.query).toHaveBeenCalledExactlyOnceWith({
        highlighted: true,
        windowId: 10,
      })
      browserTabs.setTabs([
        ...tabs.filter(({ id }) => id !== first.id && id !== unselected.id),
        { ...first, highlighted: false },
        { ...unselected, highlighted: true },
      ])
      settings.resolve(buildSettings({ language: 'en' }))
      await expect(result).resolves.toHaveLength(2)
      expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledExactlyOnceWith([
        expect.objectContaining({ id: 1, url: first.url }),
        expect.objectContaining({ id: 2, url: first.url }),
      ])
      expect(browserTabs.remove.mock.calls).toEqual([[1], [2]])
      expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledWith(
        'Tab saved',
        expect.stringContaining('Saved 2 selected tabs.'),
      )
    })

    it('1件を保存のみで扱い、未読み込みでも URL が取得できれば再読み込みを要求しない', async () => {
      const browserTabs = createChromeTabsHarness()
      const source = selectedTab(1, undefined, { discarded: true })
      browserTabs.query.mockResolvedValueOnce([source])
      mocked.getUserSettings.mockResolvedValueOnce(
        buildSettings({ language: 'en' }),
      )

      await expect(handleSaveSelectedTabsOnly(10)).resolves.toEqual([
        { url: source.url, title: source.title },
      ])
      expect(browserTabs.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledWith(
        'Tab saved',
        'Saved 1 selected tab.\nThe tabs were left open.',
      )
    })

    it('0件は選択がないと通知し、保存も閉鎖もしない', async () => {
      const browserTabs = createChromeTabsHarness()
      mocked.getUserSettings.mockResolvedValueOnce(
        buildSettings({ language: 'en' }),
      )
      await expect(handleSaveSelectedTabs(10)).resolves.toEqual([])
      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(browserTabs.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'No tabs saved',
        expect.stringContaining('No tabs were selected'),
      )
    })

    it.each([
      ['highlighted がないタブ', { highlighted: undefined }],
      ['選択外のタブ', { highlighted: false }],
      ['別ウィンドウのタブ', { windowId: 20 }],
      ['ID がないタブ', { id: undefined }],
    ] as const)(
      '%s が返されたら選択 API を利用不可と扱う',
      async (_name, properties) => {
        const browserTabs = createChromeTabsHarness()
        browserTabs.query.mockResolvedValueOnce([
          selectedTab(1),
          { ...selectedTab(2), ...properties } as chrome.tabs.Tab,
        ])
        mocked.getUserSettings.mockResolvedValueOnce(
          buildSettings({ language: 'en' }),
        )
        await expect(handleSaveSelectedTabs(10)).resolves.toEqual([])
        expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
        expect(browserTabs.remove).not.toHaveBeenCalled()
        expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
          'No tabs saved',
          expect.stringContaining('could not read the selected tabs'),
        )
      },
    )

    it('選択元のウィンドウが不明な場合やクエリ失敗では対象を広げない', async () => {
      const browserTabs = createChromeTabsHarness()
      await expect(handleSaveSelectedTabsOnly()).resolves.toEqual([])
      expect(browserTabs.query).not.toHaveBeenCalled()
      browserTabs.query.mockRejectedValueOnce(
        new Error('Selected tabs unavailable'),
      )
      await expect(handleSaveSelectedTabsOnly(10)).resolves.toEqual([])
      expect(browserTabs.query).toHaveBeenCalledOnce()
      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(browserTabs.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledTimes(2)
    })

    it('URL にアクセスできない選択タブは保存も閉鎖もしない', async () => {
      const browserTabs = createChromeTabsHarness()
      browserTabs.query.mockResolvedValueOnce([
        selectedTab(1, undefined, { url: undefined }),
      ])
      mocked.getUserSettings.mockResolvedValueOnce(
        buildSettings({ language: 'en' }),
      )
      await expect(handleSaveSelectedTabs(10)).resolves.toEqual([])
      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(browserTabs.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'No tabs saved',
        expect.stringContaining('URL'),
      )
    })

    it('保存に失敗した場合は一切閉じない', async () => {
      const browserTabs = createChromeTabsHarness()
      browserTabs.query.mockResolvedValueOnce([selectedTab(1)])
      mocked.getUserSettings.mockResolvedValueOnce(
        buildSettings({ language: 'en' }),
      )
      const error = new Error('storage unavailable')
      mocked.dataPlaneSaveTabs.mockRejectedValueOnce(error)
      await expect(handleSaveSelectedTabs(10)).rejects.toBe(error)
      expect(browserTabs.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'Could not complete saving tabs',
        expect.any(String),
      )
    })

    it('移動した選択タブと閉鎖に失敗したタブを残し、選択外のタブに触れない', async () => {
      const browserTabs = createChromeTabsHarness()
      const source = selectedTab(1)
      const moved = selectedTab(2)
      const pinned = selectedTab(3, undefined, { pinned: true })
      browserTabs.query.mockResolvedValueOnce([source, moved, pinned])
      browserTabs.setTabs([
        source,
        { ...moved, windowId: 20 },
        pinned,
        selectedTab(4, undefined, { highlighted: false }),
      ])
      browserTabs.remove.mockRejectedValueOnce(new Error('remove unavailable'))
      mocked.getUserSettings.mockResolvedValueOnce(
        buildSettings({ language: 'en', excludePinnedTabs: false }),
      )

      await expect(handleSaveSelectedTabs(10)).resolves.toHaveLength(3)
      expect(browserTabs.remove).toHaveBeenCalledExactlyOnceWith(1)
      expect(mocked.showNotification).toHaveBeenNthCalledWith(
        1,
        'Tab saved',
        'Saved 3 selected tabs.',
      )
      expect(mocked.showNotification.mock.invocationCallOrder[0]).toBeLessThan(
        browserTabs.remove.mock.invocationCallOrder[0] ?? 0,
      )
      expect(mocked.showNotification).toHaveBeenNthCalledWith(
        2,
        'Tab saved',
        expect.stringContaining('Could not close 2'),
      )
    })
  })

  describe('リンク先の保存', () => {
    it('リンク先を1回だけ保存し、タブを閉じずに成功通知する', async () => {
      const chromeTabs = createChromeTabsHarness()
      const url = 'https://example.test/docs/start?x=1#part'

      await expect(handleSaveLink(url)).resolves.toEqual([
        { title: 'example.test/docs/start?x=1', url },
      ])

      expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledExactlyOnceWith(
        [{ title: 'example.test/docs/start?x=1', url }],
        { preserveExistingTitle: true },
      )
      expect(chromeTabs.remove).not.toHaveBeenCalled()
      expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'リンク保存',
        'リンク先をTABBINに保存しました',
      )
    })

    it.each([
      undefined,
      '',
      'not a url',
      ['java', 'script:alert(1)'].join(''),
      'data:text/html,<h1>x</h1>',
      'file:///tmp/example.txt',
      'https://user:password@example.test/private',
    ])(
      '保存できないリンク (%s) は保存もタブ操作もせず通知する',
      async (url) => {
        const chromeTabs = createChromeTabsHarness()

        await expect(handleSaveLink(url)).resolves.toEqual([])

        expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
        expect(chromeTabs.remove).not.toHaveBeenCalled()
        expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
        expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
          'リンクを保存できません',
          'このリンクは保存できません。URLまたは除外パターンを確認してください。',
        )
      },
    )

    it('除外パターンに一致するリンクは保存しない', async () => {
      createChromeTabsHarness()

      await expect(
        handleSaveLink('https://ignore.example/article'),
      ).resolves.toEqual([])

      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'リンクを保存できません',
        'このリンクは保存できません。URLまたは除外パターンを確認してください。',
      )
    })

    it('保存失敗時はタブを閉じず、失敗を通知して reject する', async () => {
      const chromeTabs = createChromeTabsHarness()
      const error = new Error('private persistence detail')
      mocked.dataPlaneSaveTabs.mockRejectedValueOnce(error)

      await expect(handleSaveLink('https://example.test/a')).rejects.toThrow(
        error,
      )

      expect(chromeTabs.remove).not.toHaveBeenCalled()
      expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'リンク保存に失敗しました',
        '今回のリンク保存を完了できませんでした。もう一度お試しください。',
      )
    })

    it('通知の言語判定に失敗しても見出しと本文を同じ言語で表示する', async () => {
      createChromeTabsHarness()
      mocked.getUserSettings
        .mockResolvedValue(buildSettings({ language: 'en' }))
        .mockResolvedValueOnce(buildSettings({ language: 'en' }))
        .mockRejectedValueOnce(new UserSettingsReadError('unavailable'))

      await expect(handleSaveLink('not a url')).resolves.toEqual([])

      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'リンクを保存できません',
        'このリンクは保存できません。URLまたは除外パターンを確認してください。',
      )
    })

    it('設定を読めない場合は保存せず安全に中止する', async () => {
      const chromeTabs = createChromeTabsHarness()
      mocked.getUserSettings.mockRejectedValueOnce(
        new UserSettingsReadError('unavailable'),
      )

      await expect(handleSaveLink('https://example.test/a')).rejects.toThrow(
        UserSettingsReadError,
      )

      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(chromeTabs.remove).not.toHaveBeenCalled()
    })
  })

  const captureActions = [
    ['current', handleSaveCurrentTab],
    ['window', handleSaveWindowTabs],
    ['domain', handleSaveSameDomainTabs],
    ['all windows', handleSaveAllWindowsTabs],
  ] as const

  describe.each(captureActions)(
    '%s capture failure boundary',
    (_name, save) => {
      it.each(['query', 'persistence'] as const)(
        '%s failure rejects, keeps source tabs and gives retry feedback',
        async (failure) => {
          const chromeTabs = createChromeTabsHarness()
          const source = tab({ id: 10, url: 'https://example.test/article' })
          chromeTabs.setTabs([source])
          const error = new Error('private failure detail')
          if (failure === 'query') {
            chromeTabs.getAllWindows.mockRejectedValueOnce(error)
            chromeTabs.query.mockRejectedValueOnce(error)
          } else {
            mocked.dataPlaneSaveTabs.mockRejectedValueOnce(error)
          }

          await expect(save()).rejects.toThrow(error)
          expect(chromeTabs.remove).not.toHaveBeenCalled()
          expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledTimes(
            failure === 'persistence' ? 1 : 0,
          )
          expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
          expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
            'タブの保存を完了できませんでした',
            'タブは閉じていません。保存状態を確認してから、もう一度保存してください。',
          )
        },
      )

      it('保存が完了するまで成功通知もタブ閉鎖もしない', async () => {
        const chromeTabs = createChromeTabsHarness()
        const source = tab({ id: 10, url: 'https://example.test/article' })
        chromeTabs.setTabs([source])
        const completion = Promise.withResolvers<{ savedUrls: string[] }>()
        mocked.dataPlaneSaveTabs.mockReturnValueOnce(completion.promise)
        const saving = save()
        await vi.waitFor(() =>
          expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledOnce(),
        )
        expect(chromeTabs.remove).not.toHaveBeenCalled()
        expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
        expect(mocked.showNotification).not.toHaveBeenCalled()
        completion.resolve({ savedUrls: [source.url ?? ''] })
        await saving
        expect(chromeTabs.remove).toHaveBeenCalledOnce()
      })
    },
  )

  describe('保存のみモード (#1011)', () => {
    const saveOnlyActions = [
      ['current', handleSaveCurrentTabOnly, 1],
      ['window', handleSaveWindowTabsOnly, 2],
      ['domain', handleSaveSameDomainTabsOnly, 2],
      ['all windows', handleSaveAllWindowsTabsOnly, 2],
    ] as const

    it.each(saveOnlyActions)(
      '%s: 保存してもタブを1枚も閉じず、閉じていない旨を通知する',
      async (_name, save, savedCount) => {
        const chromeTabs = createChromeTabsHarness()
        chromeTabs.setTabs([
          tab({ id: 10, title: 'A', url: 'https://example.test/a' }),
          tab({
            active: false,
            id: 11,
            title: 'B',
            url: 'https://example.test/b',
          }),
        ])

        const result = await save()

        expect(result).toHaveLength(savedCount)
        expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledOnce()
        expect(chromeTabs.remove).not.toHaveBeenCalled()
        const [, message] = mocked.showNotification.mock.calls.at(-1) ?? []
        expect(message).toContain('タブは閉じていません。')
        expect(message).not.toContain('タブを閉じます')
      },
    )

    it('window: 保存のみの通知本文は閉鎖を示唆しない', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([
        tab({ id: 10, title: 'A', url: 'https://example.test/a' }),
        tab({
          active: false,
          id: 11,
          title: 'B',
          url: 'https://example.test/b',
        }),
      ])

      await handleSaveWindowTabsOnly()

      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブ保存',
        '2個のタブが保存されました。\nタブは閉じていません。',
      )
      expect(chromeTabs.remove).not.toHaveBeenCalled()
    })

    it('永続化に失敗した場合は拒否し、タブを閉じずに再試行を促す', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([tab({ id: 10, url: 'https://example.test/a' })])
      const error = new Error('private failure detail')
      mocked.dataPlaneSaveTabs.mockRejectedValueOnce(error)

      await expect(handleSaveCurrentTabOnly()).rejects.toThrow(error)
      expect(chromeTabs.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブの保存を完了できませんでした',
        'タブは閉じていません。保存状態を確認してから、もう一度保存してください。',
      )
    })

    it('対象がすべて除外URLの場合は保存せず、タブも閉じない', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([tab({ id: 10, url: 'https://ignore.example/a' })])

      await expect(handleSaveWindowTabsOnly()).resolves.toEqual([])
      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(chromeTabs.remove).not.toHaveBeenCalled()
    })
  })

  it.each([
    ['window', handleSaveWindowTabs],
    ['all windows', handleSaveAllWindowsTabs],
  ])(
    '%s: 保存画面IDが不明なら保存結果を返して全タブを保全する',
    async (_name, save) => {
      const chromeTabs = createChromeTabsHarness()
      const source = tab({
        id: 10,
        url: 'https://example.test/article',
        title: 'Article',
      })
      chromeTabs.setTabs([source])
      mocked.openSavedTabsPage.mockResolvedValueOnce(null)

      await expect(save()).resolves.toEqual([
        { url: source.url, title: source.title },
      ])

      expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledWith([source])
      expect(chromeTabs.remove).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['current', handleSaveCurrentTab],
    ['window', handleSaveWindowTabs],
    ['domain', handleSaveSameDomainTabs],
    ['all windows', handleSaveAllWindowsTabs],
  ])(
    '保存前の元タイトルを保存結果と返却結果で共有する: %s',
    async (_name, save) => {
      const chromeTabs = createChromeTabsHarness()
      const markedTab = {
        ...tab({
          id: 10,
          url: 'https://example.test/article',
          title: '✓ ✓ Site-owned title',
        }),
        incognito: false,
      }
      chromeTabs.setTabs([markedTab])
      chromeTabs.sendMessage.mockResolvedValue({
        baseTitle: '✓ Site-owned title',
        displayTitle: markedTab.title,
        url: markedTab.url,
      })

      expect(await save()).toStrictEqual([
        { url: markedTab.url, title: '✓ Site-owned title' },
      ])
      expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledExactlyOnceWith([
        { ...markedTab, title: '✓ Site-owned title' },
      ])
      expect(chromeTabs.sendMessage).toHaveBeenCalledExactlyOnceWith(
        10,
        { action: 'tabbinNativeSavedTitle', command: 'read' },
        { frameId: 0 },
      )
      expect(markedTab.title).toBe('✓ ✓ Site-owned title')
      expect(chromeTabs.remove).toHaveBeenCalledOnce()
    },
  )

  it('保存対象から除外されたタブのタイトルは問い合わせない', async () => {
    const chromeTabs = createChromeTabsHarness()
    chromeTabs.setTabs([
      { ...tab({ id: 10, url: 'https://example.test' }), incognito: false },
    ])
    mocked.getUserSettings.mockResolvedValueOnce(
      buildSettings({
        excludePatterns: ['example.test'],
      }),
    )

    expect(await handleSaveWindowTabs()).toEqual([])
    expect(chromeTabs.sendMessage).not.toHaveBeenCalled()
  })

  describe('保存結果の通知 (#892)', () => {
    it('対象タブがすべてピン留めで除外された場合は理由を通知する', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([
        tab({ id: 10, pinned: true, url: 'https://example.test/a' }),
      ])

      await expect(handleSaveWindowTabs()).resolves.toEqual([])

      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブは保存されませんでした',
        'ピン留めタブを除外する設定が有効なため、対象のピン留めタブは保存されませんでした。',
      )
    })

    it('対象タブがすべて除外パターンに一致する場合は理由を通知する', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([tab({ id: 10, url: 'https://ignore.example/a' })])

      await expect(handleSaveWindowTabs()).resolves.toEqual([])

      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブは保存されませんでした',
        '対象のタブは保存できません。URLまたは除外パターンを確認してください。',
      )
    })

    it('一部スキップした場合は成功通知にスキップ件数を添える', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([
        tab({ id: 10, title: 'A', url: 'https://example.test/a' }),
        tab({ id: 11, pinned: true, url: 'https://example.test/b' }),
      ])

      await handleSaveWindowTabs()

      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブ保存',
        '1個のタブが保存されました。タブを閉じます。\n保存できない1個のタブをスキップしました。',
      )
    })

    it('開き直せない URL のタブは保存も閉じることもせず、件数と理由を通知する', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([
        tab({ id: 10, title: 'A', url: 'https://example.test/a' }),
        tab({ id: 11, title: 'notes', url: 'file:///tmp/notes.txt' }),
        tab({ id: 12, title: 'inline', url: 'data:text/html,inline' }),
        tab({ id: 13, pinned: true, url: 'https://example.test/b' }),
      ])

      await expect(handleSaveWindowTabs()).resolves.toEqual([
        { title: 'A', url: 'https://example.test/a' },
      ])

      expect(chromeTabs.remove).toHaveBeenCalledExactlyOnceWith(10)
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブ保存',
        '1個のタブが保存されました。タブを閉じます。\n保存できない1個のタブをスキップしました。\n2個のタブは、TABBINから開き直せないURL（file:// など）のため保存せず、開いたままにしました。',
      )
    })

    it('開き直せない URL のタブだけの場合は保存せず件数と理由を通知する', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([tab({ id: 11, url: 'file:///tmp/notes.txt' })])

      await expect(handleSaveCurrentTab()).resolves.toEqual([])

      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(chromeTabs.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブは保存されませんでした',
        '1個のタブは、TABBINから開き直せないURL（file:// など）のため保存せず、開いたままにしました。',
      )
    })

    it('開き直せないタブが主な理由で1件も保存できない場合も、その件数を通知する', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([
        tab({ id: 10, url: 'file:///tmp/a.txt' }),
        tab({ id: 11, url: 'file:///tmp/b.txt' }),
        tab({ id: 12, pinned: true, url: 'https://example.test/a' }),
      ])

      await expect(handleSaveWindowTabs()).resolves.toEqual([])

      expect(chromeTabs.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブは保存されませんでした',
        '2個のタブは、TABBINから開き直せないURL（file:// など）のため保存せず、開いたままにしました。',
      )
    })

    it('1件も保存できず理由が混在する場合も、開き直せないタブの件数を通知する', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([
        tab({ id: 10, pinned: true, url: 'https://example.test/a' }),
        tab({ id: 11, pinned: true, url: 'https://example.test/b' }),
        tab({ id: 12, url: 'file:///tmp/notes.txt' }),
      ])

      await expect(handleSaveWindowTabs()).resolves.toEqual([])

      expect(chromeTabs.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブは保存されませんでした',
        'ピン留めタブを除外する設定が有効なため、対象のピン留めタブは保存されませんでした。\n1個のタブは、TABBINから開き直せないURL（file:// など）のため保存せず、開いたままにしました。',
      )
    })

    it('保存結果に含まれなかったタブは成功通知のスキップ件数に含める', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([
        tab({ id: 10, title: 'A', url: 'https://example.test/a' }),
        tab({ id: 11, title: 'B', url: 'https://example.test/b' }),
      ])
      mocked.dataPlaneSaveTabs.mockResolvedValueOnce({
        savedUrls: ['https://example.test/a'],
      })

      await expect(handleSaveWindowTabs()).resolves.toEqual([
        { title: 'A', url: 'https://example.test/a' },
      ])

      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブ保存',
        '1個のタブが保存されました。タブを閉じます。\n保存できない1個のタブをスキップしました。',
      )
    })

    it('保存結果から漏れた同一URLの複数タブはタブ単位でスキップ件数に数える', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([
        tab({ id: 10, title: 'A', url: 'https://example.test/a' }),
        tab({ id: 11, title: 'B', url: 'https://example.test/x' }),
        tab({ id: 12, title: 'C', url: 'https://example.test/x' }),
      ])
      mocked.dataPlaneSaveTabs.mockResolvedValueOnce({
        savedUrls: ['https://example.test/a'],
      })

      await expect(handleSaveWindowTabs()).resolves.toEqual([
        { title: 'A', url: 'https://example.test/a' },
      ])

      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブ保存',
        '1個のタブが保存されました。タブを閉じます。\n保存できない2個のタブをスキップしました。',
      )
    })

    it('保存対象があったのに1件も保存されなかった場合は失敗を通知する', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([tab({ id: 10, url: 'https://example.test/a' })])
      mocked.dataPlaneSaveTabs.mockResolvedValueOnce({ savedUrls: [] })

      await expect(handleSaveWindowTabs()).resolves.toEqual([])

      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブは保存されませんでした',
        '対象のタブは保存できません。URLまたは除外パターンを確認してください。',
      )
    })
  })

  describe('再保存時の明示 (#923)', () => {
    it('全件が再保存で保存先も変わらない場合はその旨を通知する', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([tab({ id: 10, url: 'https://example.test/a' })])
      mocked.dataPlaneSaveTabs.mockResolvedValueOnce({
        resavedMovedCount: 0,
        resavedRefreshedCount: 1,
        savedUrls: ['https://example.test/a'],
      })

      await handleSaveCurrentTab()

      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブ保存',
        'すでに保存済みの1個のタブです。保存日時を更新しました。',
      )
    })

    it('新規と再保存が混在する場合は内訳を添えて通知する', async () => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([
        tab({ id: 10, url: 'https://example.test/a' }),
        tab({ id: 11, url: 'https://example.test/b' }),
        tab({ id: 12, url: 'https://example.test/c' }),
      ])
      mocked.dataPlaneSaveTabs.mockResolvedValueOnce({
        resavedMovedCount: 1,
        resavedRefreshedCount: 1,
        savedUrls: [
          'https://example.test/a',
          'https://example.test/b',
          'https://example.test/c',
        ],
      })

      await handleSaveWindowTabs()

      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブ保存',
        '3個のタブが保存されました。タブを閉じます。\nうち1個は保存済みのため保存日時を更新しました。\nうち1個は保存済みのため、振り分け先を更新しました。',
      )
    })

    it('保存済みリンクの再保存は保存済みであることを通知する', async () => {
      createChromeTabsHarness()
      mocked.dataPlaneSaveTabs.mockResolvedValueOnce({
        resavedMovedCount: 0,
        resavedRefreshedCount: 1,
        savedUrls: ['https://example.test/docs'],
      })

      await handleSaveLink('https://example.test/docs')

      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        '保存済み',
        'このリンクはすでに保存済みです。保存日時を更新しました。',
      )
    })
  })

  it.each([
    ['current', handleSaveCurrentTab],
    ['window', handleSaveWindowTabs],
    ['domain', handleSaveSameDomainTabs],
    ['all windows', handleSaveAllWindowsTabs],
  ])(
    '元タイトルが確認できないcaptureは保存もcloseも成功通知もしない: %s',
    async (_name, save) => {
      const chromeTabs = createChromeTabsHarness()
      const marked = {
        ...tab({
          id: 10,
          url: 'https://example.test/old',
          title: '✓ Old document',
        }),
        incognito: false,
      }
      chromeTabs.setTabs([marked])
      chromeTabs.sendMessage.mockRejectedValue(new Error('closed private URL'))
      await save().catch(() => undefined)
      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(chromeTabs.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブを保存できませんでした',
        'タブのタイトルを確認できませんでした。タブの保存やクローズは行っていません。もう一度保存してください。',
      )
    },
  )

  it.each([
    ['current', handleSaveCurrentTab],
    ['window', handleSaveWindowTabs],
    ['domain', handleSaveSameDomainTabs],
    ['all windows', handleSaveAllWindowsTabs],
  ])(
    '移動先のowned titleを別URLへ保存せずcloseも成功通知もしない: %s',
    async (_name, save) => {
      const chromeTabs = createChromeTabsHarness()
      const marked = {
        ...tab({
          id: 10,
          url: 'https://example.test/old',
          title: '✓ Old document',
        }),
        incognito: false,
      }
      chromeTabs.setTabs([marked])
      chromeTabs.sendMessage.mockResolvedValue({
        baseTitle: 'New document',
        displayTitle: '✓ New document',
        url: 'https://example.test/new',
      })
      await save().catch(() => undefined)
      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(chromeTabs.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブを保存できませんでした',
        'タブのタイトルを確認できませんでした。タブの保存やクローズは行っていません。もう一度保存してください。',
      )
    },
  )

  it.each([
    'saveCurrentTab',
    'saveWindowTabs',
    'saveSameDomainTabs',
    'saveAllWindowsTabs',
  ] as const)(
    'toolbar capture failure gives one localized retry notification without saving or closing: %s',
    async (clickBehavior) => {
      mocked.getUserSettings.mockResolvedValue(
        buildSettings({ language: 'en', clickBehavior }),
      )
      const tabs = createChromeTabsHarness()
      const marked = {
        ...tab({
          id: 10,
          url: 'https://example.test/old',
          title: '✓ Private title',
        }),
        incognito: false,
      }
      tabs.setTabs([marked])
      tabs.sendMessage.mockRejectedValue(
        new Error('private browser diagnostic'),
      )
      await handleExtensionActionClick()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'Tabs were not saved',
        'Could not confirm a tab title. No tabs were saved or closed by TABBIN. Retry saving the tab.',
      )
      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(tabs.remove).not.toHaveBeenCalled()
      expect(JSON.stringify(mocked.showNotification.mock.calls)).not.toContain(
        'Private title',
      )
      expect(JSON.stringify(mocked.showNotification.mock.calls)).not.toContain(
        'https:',
      )
    },
  )

  it('one uncertain title is left open with its count while the rest is saved, and a later retry can save it', async () => {
    mocked.getUserSettings.mockResolvedValue(buildSettings({ language: 'en' }))
    const tabs = createChromeTabsHarness()
    const captures = [
      {
        ...tab({
          id: 10,
          url: 'https://example.test/first',
          title: 'First document',
        }),
        incognito: false,
      },
      {
        ...tab({
          id: 11,
          url: 'https://example.test/second',
          title: '✓ Second document',
        }),
        incognito: false,
      },
    ]
    tabs.setTabs(captures)
    tabs.sendMessage.mockImplementation(async (id: number) =>
      id === 10
        ? {
            baseTitle: 'First document',
            displayTitle: 'First document',
            url: captures[0]?.url,
          }
        : undefined,
    )
    expect(await handleSaveWindowTabs()).toEqual([
      { url: captures[0]?.url, title: 'First document' },
    ])
    expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
      'Tab saved',
      [
        'Saved 1 tabs. Closing the tabs now.',
        'Not saved and left open: 1. TABBIN could not confirm the original titles, for example because the tabs are inactive. Open those tabs, then save again.',
      ].join('\n'),
    )
    expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ id: 10 }),
    ])
    expect(tabs.remove).toHaveBeenCalledExactlyOnceWith(10)
    tabs.sendMessage.mockImplementation(async (id: number) => ({
      baseTitle: id === 10 ? 'First document' : 'Second document',
      displayTitle: captures[id === 10 ? 0 : 1]?.title,
      url: captures[id === 10 ? 0 : 1]?.url,
    }))
    expect(await handleSaveWindowTabs()).toEqual([
      { url: captures[0]?.url, title: 'First document' },
      { url: captures[1]?.url, title: 'Second document' },
    ])
    expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledTimes(2)
    expect(tabs.remove.mock.calls.flat()).toEqual([10, 10, 11])
    expect(mocked.showNotification).toHaveBeenCalledTimes(2)
  })

  describe('元のタイトルを確認できない休止中のタブ (#1276)', () => {
    const setup = (sleepingIds: readonly number[]) => {
      const harness = createChromeTabsHarness()
      const sources = [1, 2, 3].map((id) => ({
        ...tab({
          title: sleepingIds.includes(id) ? `✓ Page ${id}` : `Page ${id}`,
        }),
        id,
        url: `https://example.test/${id}`,
        discarded: sleepingIds.includes(id),
        highlighted: true,
        incognito: false,
        windowId: 10,
      }))
      harness.setTabs(sources)
      harness.sendMessage.mockRejectedValue(
        new Error('Receiving end does not exist.'),
      )
      return { harness, sources }
    }
    const summary = (count: number) =>
      `${count}個のタブは、休止中などの理由で元のタイトルを確認できないため保存せず、開いたままにしました。タブを表示してから、もう一度保存してください。`

    it.each([
      ['window', handleSaveWindowTabs, [1, 3]],
      ['all windows', handleSaveAllWindowsTabs, [1, 3]],
      ['domain', handleSaveSameDomainTabs, [1, 3]],
      ['selected', async () => handleSaveSelectedTabs(10), [1, 3]],
      ['window (keep open)', handleSaveWindowTabsOnly, []],
    ] as const)(
      'ほかのタブは保存し、確認できないタブだけ閉じずに件数を通知する: %s',
      async (_name, save, closedIds) => {
        const { harness } = setup([2])

        expect((await save()).map(({ url }) => url)).toEqual([
          'https://example.test/1',
          'https://example.test/3',
        ])

        expect(harness.remove.mock.calls.flat()).toEqual(closedIds)
        expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
          'タブ保存',
          expect.stringContaining(summary(1)),
        )
      },
    )

    it('同じURLの確認済みタブを保存しても、確認できないタブは閉じない', async () => {
      const { harness, sources } = setup([2])
      harness.setTabs(
        sources.map((source) => ({ ...source, url: 'https://example.test/' })),
      )

      await handleSaveWindowTabs()

      expect(harness.remove.mock.calls.flat()).toEqual([1, 3])
    })

    it('1件も確認できない場合は何も保存せず、件数を通知する', async () => {
      const { harness } = setup([1, 2, 3])

      await expect(handleSaveWindowTabs()).rejects.toThrow(
        'Retry saving the tab',
      )

      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(harness.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブを保存できませんでした',
        expect.stringContaining(summary(3)),
      )
    })

    it('残りのタブも保存結果に含まれない場合は、確認できない件数も通知する', async () => {
      const { harness } = setup([2])
      mocked.dataPlaneSaveTabs.mockResolvedValueOnce({ savedUrls: [] })

      expect(await handleSaveWindowTabs()).toEqual([])

      expect(harness.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブは保存されませんでした',
        expect.stringContaining(summary(1)),
      )
    })

    it('確認画面からの保存では、確認できないタブを失敗件数に数えて閉じない', async () => {
      const { harness } = setup([2])
      await handleSaveWindowTabs({ windowId: 10, preview: 'always' })

      expect(await handleCapturePreview('saveAndClose', 9998)).toEqual({
        status: 'done',
        result: {
          saved: 2,
          failed: 1,
          unverifiedTitle: 1,
          skipped: 0,
          closed: 2,
        },
      })
      expect(harness.remove.mock.calls.flat()).toEqual([1, 3])
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブ保存',
        `保存 2 件 · 失敗 1 件 · 未処理 0 件 · 閉鎖 2 件\n${summary(1)}`,
      )
    })

    it('確認画面から1件も保存できない場合も、確認できない件数を返して理由を通知する', async () => {
      const { harness, sources } = setup([2])
      harness.setTabs(sources.filter(({ id }) => id === 2))
      await handleSaveWindowTabs({ windowId: 10, preview: 'always' })

      expect(await handleCapturePreview('saveAndClose', 9998)).toEqual({
        status: 'done',
        result: {
          saved: 0,
          failed: 1,
          unverifiedTitle: 1,
          skipped: 0,
          closed: 0,
        },
      })
      expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
      expect(harness.remove).not.toHaveBeenCalled()
      expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
        'タブ保存',
        `保存 0 件 · 失敗 1 件 · 未処理 0 件 · 閉鎖 0 件\n${summary(1)}`,
      )
    })

    it.each([
      [
        'ja',
        'タブを保存できませんでした',
        '対象のタブは休止中のため、元のタイトルを確認できません。保存せず、開いたままにしました。タブを表示してから、もう一度保存してください。',
      ],
      [
        'en',
        'Tabs were not saved',
        'The tab is inactive, so TABBIN could not confirm its original title. It was not saved and was left open. Open the tab, then save again.',
      ],
    ] as const)(
      '休止中の1件だけを保存できないときは、休止中であることと次の操作を通知する: %s',
      async (language, title, message) => {
        mocked.getUserSettings.mockResolvedValue(buildSettings({ language }))
        const { harness, sources } = setup([2])
        harness.setTabs(sources.filter(({ id }) => id === 2))

        await expect(handleSaveSelectedTabs(10)).rejects.toThrow(
          'Retry saving the tab',
        )

        expect(mocked.dataPlaneSaveTabs).not.toHaveBeenCalled()
        expect(harness.remove).not.toHaveBeenCalled()
        expect(mocked.showNotification).toHaveBeenCalledExactlyOnceWith(
          title,
          message,
        )
      },
    )

    it('開いているタブ画面からの保存でも、確認できないタブだけ残す', async () => {
      const { harness, sources } = setup([2])

      expect(await saveOpenTabs(sources, true)).toEqual({
        saved: 2,
        failed: 1,
        unverifiedTitle: 1,
        skipped: 0,
        closed: 2,
      })
      expect(harness.remove.mock.calls.flat()).toEqual([1, 3])
    })
  })

  describe('最後のウィンドウの全タブを閉じる保存 (#1336)', () => {
    const source = (
      id: number,
      properties: Partial<chrome.tabs.Tab> = {},
    ): chrome.tabs.Tab => ({
      ...tab({ id, url: `https://example.test/${id}`, active: id === 10 }),
      highlighted: true,
      windowId: 1,
      ...properties,
    })
    const other = source(20, { url: 'https://other.test/', highlighted: false })
    const narrowCaptures = [
      ['current', handleSaveCurrentTab, [source(10)]],
      ['domain', handleSaveSameDomainTabs, [source(10), source(11)]],
      [
        'selected',
        async () => handleSaveSelectedTabs(1),
        [source(10), source(11)],
      ],
    ] as const

    /** 保存対象の取得では sources、閉じる直前の確認では live を返す。 */
    const setup = (
      sources: readonly chrome.tabs.Tab[],
      live: readonly chrome.tabs.Tab[] = sources,
    ) => {
      const chromeTabs = createChromeTabsHarness()
      chromeTabs.setTabs([...live])
      chromeTabs.query.mockResolvedValueOnce([...sources])
      return chromeTabs
    }

    it.each(narrowCaptures)(
      '%s: 保存一覧を開き終えてから閉じる',
      async (_name, save, sources) => {
        const chromeTabs = setup(sources)
        const opening = Promise.withResolvers<number | null>()
        mocked.openSavedTabsPage.mockReturnValueOnce(opening.promise)

        const saving = save()
        await vi.waitFor(() =>
          expect(mocked.openSavedTabsPage).toHaveBeenCalledExactlyOnceWith({
            closeDuplicates: false,
          }),
        )
        expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledOnce()
        expect(chromeTabs.remove).not.toHaveBeenCalled()

        opening.resolve(9999)
        await expect(saving).resolves.toHaveLength(sources.length)
        expect(chromeTabs.remove.mock.calls.flat()).toEqual(
          sources.map(({ id }) => id),
        )
      },
    )

    it.each(narrowCaptures)(
      '%s: 保存一覧を開けなければ、保存結果を返してタブを残す',
      async (_name, save, sources) => {
        const chromeTabs = setup(sources)
        mocked.openSavedTabsPage.mockResolvedValueOnce(null)

        await expect(save()).resolves.toHaveLength(sources.length)
        expect(chromeTabs.remove).not.toHaveBeenCalled()
      },
    )

    it('選択したタブの保存で一覧を開けなければ、閉じなかった件数を通知する', async () => {
      setup([source(10), source(11)])
      mocked.openSavedTabsPage.mockResolvedValueOnce(null)

      await handleSaveSelectedTabs(1)
      expect(mocked.showNotification).toHaveBeenLastCalledWith(
        'タブ保存',
        '保存したタブのうち2個を閉じられませんでした。',
      )
    })

    it.each([
      ['同じウィンドウの別タブ', other],
      ['別ウィンドウのタブ', { ...other, windowId: 2 }],
      ['同じサイトの固定タブ', source(20, { pinned: true })],
    ])('%sが残る場合は保存一覧を開かない', async (_name, remaining) => {
      const sources = [source(10), source(11)]
      const chromeTabs = setup(sources, [...sources, remaining])

      await handleSaveSameDomainTabs()
      expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
      expect(chromeTabs.remove.mock.calls).toEqual([[10], [11]])
    })

    it('保存中に移動して閉じられないタブが残る場合は保存一覧を開かない', async () => {
      const chromeTabs = setup(
        [source(10), source(11)],
        [source(10), source(11, { url: 'https://example.test/moved' })],
      )

      await handleSaveSameDomainTabs()
      expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
      expect(chromeTabs.remove).toHaveBeenCalledExactlyOnceWith(10)
    })

    it('残るタブを確認できない場合は、保存一覧を開いてから閉じる', async () => {
      const chromeTabs = setup([source(10)])
      chromeTabs.query.mockRejectedValueOnce(new Error('query unavailable'))

      await handleSaveSameDomainTabs()
      expect(mocked.openSavedTabsPage).toHaveBeenCalledOnce()
      expect(chromeTabs.remove).toHaveBeenCalledExactlyOnceWith(10)
    })

    it('保存のみでは保存一覧を開かない', async () => {
      const chromeTabs = setup([source(10)])

      await handleSaveSameDomainTabsOnly()
      expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
      expect(chromeTabs.remove).not.toHaveBeenCalled()
    })
  })

  it.each(['empty', 'unavailable'] as const)(
    'all windows keeps the initial candidate boundary when windows are %s',
    async (state) => {
      const chromeTabs = createChromeTabsHarness()
      const source = tab({ id: 10, url: 'https://example.test/article' })
      const primary = Promise.withResolvers<{ tabs?: chrome.tabs.Tab[] }[]>()
      chromeTabs.setTabs([source])
      chromeTabs.getAllWindows.mockReturnValueOnce(primary.promise)
      const operation = handleSaveAllWindowsTabs()
      chromeTabs.setTabs([
        source,
        tab({ id: 11, url: 'https://example.test/added-later' }),
      ])
      if (state === 'empty') {
        primary.resolve([])
      } else {
        primary.reject(new Error('windows unavailable'))
      }

      await expect(operation).resolves.toEqual([{ url: source.url, title: '' }])
      expect(chromeTabs.query).toHaveBeenCalledExactlyOnceWith({})
      expect(chromeTabs.remove).toHaveBeenCalledExactlyOnceWith(10)
    },
  )

  it.each(['saveAllWindowsTabs', 'saveWindowTabs'] as const)(
    'toolbar %s uses its snapshots even if the other scope fails',
    async (clickBehavior) => {
      const chromeTabs = createChromeTabsHarness()
      const source = tab({ id: 10, url: 'https://example.test/article' })
      const otherWindow = tab({ id: 11, url: 'https://other.test/article' })
      const allWindows = clickBehavior === 'saveAllWindowsTabs'
      chromeTabs.setTabs([source, otherWindow])
      chromeTabs.query.mockImplementation(async ({ currentWindow }) => {
        if (Boolean(currentWindow) === allWindows) {
          throw new Error('Unneeded scope failed')
        }
        return allWindows ? [source, otherWindow] : [source]
      })
      if (!allWindows) {
        chromeTabs.getAllWindows.mockRejectedValueOnce(
          new Error('All windows unavailable'),
        )
      }
      mocked.getUserSettings.mockResolvedValue(buildSettings({ clickBehavior }))

      await handleExtensionActionClick()

      expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledExactlyOnceWith(
        allWindows ? [source, otherWindow] : [source],
      )
      expect(chromeTabs.remove.mock.calls.flat()).toEqual(
        allWindows ? [10, 11] : [10],
      )
    },
  )

  it('toolbar same-domain capture uses the clicked URL when activation changes', async () => {
    const chromeTabs = createChromeTabsHarness()
    const source = {
      ...tab({ id: 10, url: 'https://a.example/article', active: false }),
      windowId: 1,
    }
    const other = {
      ...tab({ id: 11, url: 'https://b.example/article', active: true }),
      windowId: 1,
    }
    chromeTabs.setTabs([source, other])
    mocked.getUserSettings.mockResolvedValue(
      buildSettings({ clickBehavior: 'saveSameDomainTabs' }),
    )

    await handleExtensionActionClick({ ...source, active: true })

    expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledExactlyOnceWith([source])
    expect(chromeTabs.remove).toHaveBeenCalledExactlyOnceWith(10)
  })

  it('toolbar window capture can finish before the all-windows query settles', async () => {
    const chromeTabs = createChromeTabsHarness()
    const source = tab({ id: 10, url: 'https://example.test/article' })
    const windows = Promise.withResolvers<{ tabs?: chrome.tabs.Tab[] }[]>()
    chromeTabs.setTabs([source])
    chromeTabs.getAllWindows.mockReturnValueOnce(windows.promise)

    const operation = handleExtensionActionClick()
    try {
      await vi.waitFor(() =>
        expect(chromeTabs.remove).toHaveBeenCalledExactlyOnceWith(10),
      )
    } finally {
      windows.resolve([{ tabs: [source] }])
      await operation
    }
  })

  it.each([handleSaveWindowTabs, handleSaveAllWindowsTabs])(
    '%p preserves saved source tabs until a Saved Tabs page is confirmed',
    async (save) => {
      const chromeTabs = createChromeTabsHarness()
      const source = tab({ id: 10, url: 'https://example.test/article' })
      chromeTabs.setTabs([source])
      mocked.openSavedTabsPage.mockResolvedValueOnce(null)
      await expect(save()).resolves.toEqual([{ title: '', url: source.url }])
      expect(chromeTabs.remove).not.toHaveBeenCalled()
    },
  )

  it('toolbar dispatches current-window capture and tolerates a close rejection', async () => {
    const chromeTabs = createChromeTabsHarness()
    const source = {
      ...tab({ id: 10, url: 'https://example.test/article' }),
      windowId: 1,
    }
    const otherWindow = { ...source, id: 11, windowId: 2 }
    chromeTabs.setTabs([source, otherWindow])
    chromeTabs.query.mockImplementation(async ({ windowId }) =>
      windowId === 1 ? [source] : [source, otherWindow],
    )
    chromeTabs.remove.mockRejectedValueOnce(new Error('Source tab closed'))
    mocked.getUserSettings.mockResolvedValue(
      buildSettings({ clickBehavior: 'saveWindowTabs' }),
    )
    await handleExtensionActionClick(source)
    expect(mocked.dataPlaneSaveTabs).toHaveBeenCalledExactlyOnceWith([source])
    expect(chromeTabs.query).toHaveBeenCalledWith({ windowId: 1 })
    expect(chromeTabs.remove).toHaveBeenCalledExactlyOnceWith(10)
    expect(console.error).toHaveBeenCalledWith(
      'タブを閉じる際にエラー:',
      expect.any(Error),
    )
  })
})
