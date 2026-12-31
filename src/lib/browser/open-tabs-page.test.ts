import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { focusOpenTab, observeOpenTabs } from './open-tabs-page'
import type { OpenTab } from './open-tabs-page'

const api = vi.hoisted(() => {
  const event = () => ({
    addListener: vi.fn<(refresh: () => void) => void>(),
    removeListener: vi.fn(),
  })
  return {
    extension: { inIncognitoContext: false },
    tabs: {
      query: vi.fn(),
      get: vi.fn(),
      update: vi.fn(),
      onUpdated: event(),
      onAttached: event(),
    },
    storage: { onChanged: event() },
    windows: { update: vi.fn() },
  }
})
vi.mock('wxt/browser', () => ({ browser: api }))
vi.mock('@/lib/storage/settings', () => ({
  requireUserSettings: async () => ({
    excludePinnedTabs: true,
    excludePatterns: ['excluded.test'],
  }),
}))

const normal = {
  id: 1,
  windowId: 11,
  url: 'https://example.test/1',
  title: 'First',
  incognito: false,
  active: true,
  pinned: false,
}
const row: OpenTab = {
  ...normal,
  windowNumber: 1,
  hostname: 'example.test',
  excluded: undefined,
}

describe('open tabs page adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    api.extension.inIncognitoContext = false
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('excludes private and extension pages and preserves per-window duplicates and exclusion reasons', async () => {
    api.tabs.query.mockResolvedValueOnce([
      normal,
      { ...normal, id: 2, incognito: true },
      { ...normal, id: 3, incognito: undefined },
      { ...normal, id: 4, url: 'moz-extension://id/app.html' },
      { ...normal, id: 5, pendingUrl: 'chrome-extension://id/app.html' },
      { ...normal, id: 6, windowId: 21, pinned: true },
      { ...normal, id: 7, url: 'https://excluded.test/' },
      { ...normal, id: 8, status: 'loading' },
    ])
    const publish = vi.fn()
    const stop = observeOpenTabs(publish)
    await vi.runAllTimersAsync()
    expect(publish).toHaveBeenCalledWith([
      expect.objectContaining({
        id: 1,
        windowNumber: 1,
        hostname: 'example.test',
        excluded: undefined,
      }),
      expect.objectContaining({ id: 6, windowNumber: 2, excluded: 'pinned' }),
      expect.objectContaining({
        id: 7,
        windowNumber: 1,
        excluded: 'url-policy',
      }),
      expect.objectContaining({ id: 8, excluded: 'changing' }),
    ])
    stop()
  })

  it('never queries the browser in a private extension page', async () => {
    api.extension.inIncognitoContext = true
    const publish = vi.fn()
    const stop = observeOpenTabs(publish)
    await vi.runAllTimersAsync()
    expect(api.tabs.query).not.toHaveBeenCalled()
    expect(publish).toHaveBeenCalledWith([])
    stop()
  })

  it('coalesces multiple events, ignores an older response and cleans up on navigation', async () => {
    const pending = Promise.withResolvers<unknown[]>()
    api.tabs.query
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce([])
    const publish = vi.fn()
    const stop = observeOpenTabs(publish)
    const refresh = api.tabs.onAttached.addListener.mock.calls[0]?.[0]
    refresh?.()
    refresh?.()
    await vi.runAllTimersAsync()
    pending.resolve([normal])
    await vi.runAllTimersAsync()
    expect(publish).toHaveBeenCalledExactlyOnceWith([])
    refresh?.()
    stop()
    await vi.runAllTimersAsync()
    expect(api.tabs.query).toHaveBeenCalledTimes(2)
    expect(api.tabs.onUpdated.removeListener).toHaveBeenCalledWith(refresh)
    expect(api.storage.onChanged.removeListener).toHaveBeenCalledOnce()
  })

  it('does not activate a changed tab', async () => {
    api.tabs.get.mockResolvedValueOnce({
      ...normal,
      url: 'https://other.test/',
    })
    await expect(focusOpenTab(row)).rejects.toThrow('Tab has changed')
    expect(api.tabs.update).not.toHaveBeenCalled()
    api.tabs.get.mockResolvedValueOnce(normal)
    await focusOpenTab(row)
    expect(api.tabs.update).toHaveBeenCalledWith(1, { active: true })
    expect(api.windows.update).toHaveBeenCalledWith(11, { focused: true })
  })
})
