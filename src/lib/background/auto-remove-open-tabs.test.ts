import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { registerAutoRemoveOpenTabs } from './auto-remove-open-tabs'

type Tab = { id: number; url?: string }
type Change = { type: 'upsert'; tab: Tab } | { type: 'remove'; tabId: number }
type SettingsListener = (changes: Record<string, unknown>, area: string) => void
const mocks = vi.hoisted(() => ({
  query: vi.fn<() => Promise<Tab[]>>(),
  subscribe: vi.fn<(listener: (change: Change) => void) => void>(),
  settings: vi.fn<(listener: SettingsListener) => void>(),
  startup: vi.fn<(listener: () => void) => void>(),
  read: vi.fn(async () => ({
    autoRemoveOpenTabs: true,
    protectFavoriteFromAutoRemoval: true,
  })),
  remove: vi.fn(
    async (
      _urls: ReadonlySet<string>,
      _options: { protectFavorite: boolean },
    ) => 1,
  ),
  warn: vi.fn(),
}))
vi.mock('wxt/browser', () => ({
  browser: {
    storage: { onChanged: { addListener: mocks.settings } },
    runtime: { onStartup: { addListener: mocks.startup } },
  },
}))
vi.mock('@/lib/storage/settings', () => ({ requireUserSettings: mocks.read }))
vi.mock('@/app/composition/backgroundSavedTabsDataPlane', () => ({
  createBackgroundOpenTabsSource: () => ({
    query: mocks.query,
    subscribe: mocks.subscribe,
  }),
  getBackgroundSavedTabsDataPlane: () => ({
    removeOpenUrls: async (
      getOpenUrls: () => ReadonlySet<string>,
      options: { protectFavorite: boolean },
    ) => mocks.remove(getOpenUrls(), options),
  }),
}))
vi.mock('@/lib/logging/logger', () => ({ logger: { warn: mocks.warn } }))

const first = 'https://example.org/docs'
const second = `${first}#next`
const start = () => {
  registerAutoRemoveOpenTabs()
  const change = mocks.subscribe.mock.calls[0]?.[0]
  const settings = mocks.settings.mock.calls[0]?.[0]
  const startup = mocks.startup.mock.calls[0]?.[0]
  if (!change || !settings || !startup) {
    throw new Error('Missing synchronous background listener')
  }
  const toggle = (next: boolean, old = !next, area = 'local') =>
    settings(
      {
        userSettings: {
          newValue: { autoRemoveOpenTabs: next },
          oldValue: { autoRemoveOpenTabs: old },
        },
      },
      area,
    )
  return { change, toggle, startup }
}

describe('開いているタブの自動削除', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    mocks.query.mockResolvedValue([
      { id: 1, url: first },
      { id: 2, url: first },
      { id: 3 },
    ])
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('無効・読み込み失敗なら照合しない', async () => {
    const { startup, change } = start()
    mocks.read.mockResolvedValueOnce({
      autoRemoveOpenTabs: false,
      protectFavoriteFromAutoRemoval: true,
    })
    startup()
    await vi.runAllTimersAsync()
    mocks.read.mockRejectedValueOnce(new Error('invalid'))
    change({ type: 'upsert', tab: { id: 1, url: first } })
    await vi.runAllTimersAsync()
    expect(mocks.query).not.toHaveBeenCalled()
    expect(mocks.remove).not.toHaveBeenCalled()
    expect(mocks.warn).toHaveBeenCalledOnce()
  })

  it('有効化とブラウザ起動でだけ一括照合し、URL重複を除く', async () => {
    const { toggle, startup } = start()
    toggle(true, true)
    toggle(true, false, 'sync')
    await vi.runAllTimersAsync()
    expect(mocks.query).not.toHaveBeenCalled()
    toggle(true)
    await vi.runAllTimersAsync()
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(new Set([first]), {
      protectFavorite: true,
    })
    startup()
    await vi.runAllTimersAsync()
    expect(mocks.query).toHaveBeenCalledTimes(2)
  })

  it('遷移直後に閉じたタブを除き、変更されたタブの最後のURLだけを処理する', async () => {
    const { change } = start()
    mocks.read.mockResolvedValueOnce({
      autoRemoveOpenTabs: true,
      protectFavoriteFromAutoRemoval: false,
    })
    change({ type: 'upsert', tab: { id: 1, url: first } })
    change({ type: 'upsert', tab: { id: 1, url: second } })
    change({ type: 'upsert', tab: { id: 2, url: first } })
    change({ type: 'remove', tabId: 2 })
    await vi.runAllTimersAsync()
    expect(mocks.query).not.toHaveBeenCalled()
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(new Set([second]), {
      protectFavorite: false,
    })
  })

  it('照合中に閉じたタブの古い結果は捨て、新しいタブは次の処理へ回す', async () => {
    const { change, toggle } = start()
    mocks.query.mockImplementationOnce(async () => {
      change({ type: 'remove', tabId: 1 })
      change({ type: 'upsert', tab: { id: 2, url: second } })
      return [{ id: 1, url: first }]
    })
    toggle(true)
    await vi.runAllTimersAsync()
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(new Set([second]), {
      protectFavorite: true,
    })
  })

  it('取得中にオフにしたら削除しない', async () => {
    const { toggle } = start()
    mocks.query.mockImplementationOnce(async () => {
      toggle(false)
      return [{ id: 1, url: first }]
    })
    toggle(true)
    await vi.runAllTimersAsync()
    expect(mocks.remove).not.toHaveBeenCalled()
  })

  it('監視APIが使えなくても起動を妨げない', () => {
    mocks.subscribe.mockImplementationOnce(() => {
      throw new Error('unavailable')
    })
    registerAutoRemoveOpenTabs()
    expect(mocks.warn).toHaveBeenCalledOnce()
    expect(mocks.remove).not.toHaveBeenCalled()
  })
})
