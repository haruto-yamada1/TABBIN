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
  // 削除処理が索引や snapshot の読み込みを待つ時間を再現する。
  wait: vi.fn(async () => {}),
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
    ) => {
      await mocks.wait()
      return mocks.remove(getOpenUrls(), options)
    },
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
  const protect = (next: boolean) => {
    mocks.read.mockResolvedValue({
      autoRemoveOpenTabs: true,
      protectFavoriteFromAutoRemoval: next,
    })
    settings(
      {
        userSettings: {
          newValue: {
            autoRemoveOpenTabs: true,
            protectFavoriteFromAutoRemoval: next,
          },
          oldValue: {
            autoRemoveOpenTabs: true,
            protectFavoriteFromAutoRemoval: !next,
          },
        },
      },
      'local',
    )
  }
  return { change, protect, toggle, startup }
}

const holdRemoval = () => {
  const held = Promise.withResolvers<undefined>()
  mocks.wait.mockImplementationOnce(async () => held.promise)
  return () => held.resolve(undefined)
}

describe('開いているタブの自動削除', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    mocks.read.mockResolvedValue({
      autoRemoveOpenTabs: true,
      protectFavoriteFromAutoRemoval: true,
    })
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
    mocks.read.mockRejectedValue(new Error('invalid'))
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

  it('削除処理の待機中にオフにしたら、削除直前の対象を空にする', async () => {
    const { change, toggle } = start()
    const release = holdRemoval()
    change({ type: 'upsert', tab: { id: 1, url: first } })
    await vi.runAllTimersAsync()
    expect(mocks.wait).toHaveBeenCalledOnce()
    toggle(false)
    release()
    await vi.runAllTimersAsync()
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(new Set(), {
      protectFavorite: true,
    })
  })

  it('削除処理の待機中に閉じたタブを、削除直前の対象から除く', async () => {
    const { change } = start()
    const release = holdRemoval()
    change({ type: 'upsert', tab: { id: 1, url: first } })
    await vi.runAllTimersAsync()
    expect(mocks.wait).toHaveBeenCalledOnce()
    change({ type: 'remove', tabId: 1 })
    release()
    await vi.runAllTimersAsync()
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(new Set(), {
      protectFavorite: true,
    })
  })

  it.each([true, false])(
    '待機中にお気に入り保護を %s へ変えたら、その対象だけを最新の設定で照合し直す',
    async (next) => {
      const { change, protect } = start()
      mocks.read.mockResolvedValue({
        autoRemoveOpenTabs: true,
        protectFavoriteFromAutoRemoval: !next,
      })
      const release = holdRemoval()
      change({ type: 'upsert', tab: { id: 1, url: first } })
      await vi.runAllTimersAsync()
      protect(next)
      release()
      await vi.runAllTimersAsync()
      expect(mocks.remove.mock.calls).toEqual([
        [new Set(), { protectFavorite: !next }],
        [new Set([first]), { protectFavorite: next }],
      ])
      expect(mocks.query).not.toHaveBeenCalled()
    },
  )

  it('一時的な失敗では、その間に変わったタブを除いて再試行する', async () => {
    const { change } = start()
    mocks.remove.mockImplementationOnce(async () => {
      change({ type: 'remove', tabId: 1 })
      change({ type: 'upsert', tab: { id: 2, url: second } })
      throw new Error('revision conflict')
    })
    change({ type: 'upsert', tab: { id: 1, url: first } })
    change({ type: 'upsert', tab: { id: 2, url: first } })
    change({ type: 'upsert', tab: { id: 3, url: `${first}#kept` } })
    await vi.runAllTimersAsync()
    expect(mocks.remove).toHaveBeenCalledTimes(2)
    expect(mocks.remove).toHaveBeenLastCalledWith(
      new Set([second, `${first}#kept`]),
      { protectFavorite: true },
    )
    expect(mocks.warn).not.toHaveBeenCalled()
  })

  it('一括照合の失敗では、最新のタブを取り直して再試行する', async () => {
    const { toggle } = start()
    mocks.remove.mockRejectedValueOnce(new Error('revision conflict'))
    toggle(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(mocks.remove).toHaveBeenCalledOnce()
    mocks.query.mockResolvedValue([{ id: 2, url: second }])
    await vi.runAllTimersAsync()
    expect(mocks.query).toHaveBeenCalledTimes(2)
    expect(mocks.remove).toHaveBeenLastCalledWith(new Set([second]), {
      protectFavorite: true,
    })
  })

  it('失敗が続いたら間隔を広げて3回で打ち切り、次の変化から再開する', async () => {
    const { change } = start()
    mocks.remove
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockRejectedValueOnce(new Error('unavailable'))
    change({ type: 'upsert', tab: { id: 1, url: first } })
    const expectAttemptAfter = async (delay: number, attempts: number) => {
      await vi.advanceTimersByTimeAsync(delay - 1)
      expect(mocks.remove).toHaveBeenCalledTimes(attempts - 1)
      await vi.advanceTimersByTimeAsync(1)
      expect(mocks.remove).toHaveBeenCalledTimes(attempts)
    }
    await expectAttemptAfter(200, 1)
    await expectAttemptAfter(400, 2)
    await expectAttemptAfter(800, 3)
    await expectAttemptAfter(1600, 4)
    expect(mocks.warn).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)

    change({ type: 'upsert', tab: { id: 2, url: second } })
    await vi.advanceTimersByTimeAsync(200)
    expect(mocks.remove).toHaveBeenCalledTimes(5)
    expect(mocks.remove).toHaveBeenLastCalledWith(new Set([second]), {
      protectFavorite: true,
    })
  })

  it('オフにした後の失敗は再試行も警告もしない', async () => {
    const { change, toggle } = start()
    mocks.remove.mockImplementationOnce(async () => {
      toggle(false)
      throw new Error('revision conflict')
    })
    change({ type: 'upsert', tab: { id: 1, url: first } })
    await vi.runAllTimersAsync()
    expect(mocks.remove).toHaveBeenCalledOnce()
    expect(mocks.warn).not.toHaveBeenCalled()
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
