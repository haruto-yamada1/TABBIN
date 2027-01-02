import { afterEach, describe, expect, it, vi } from 'vitest'

import { openAnalyticsUrls } from './openAnalyticsUrls'

const urlsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => `https://example.test/${index}`)

const open = async (
  urls: readonly string[],
  options: {
    openInBackground?: boolean
    openInNewWindow?: boolean
    signal?: AbortSignal
  } = {},
) =>
  openAnalyticsUrls(urls, {
    openInBackground: true,
    openInNewWindow: true,
    signal: new AbortController().signal,
    ...options,
  })

const stubBrowser = () => {
  const createWindow = vi.fn(async ({ url }: { url: string[] }) => ({
    id: 7,
    tabs: url.map((_, index) => ({ id: index + 1, index })),
  }))
  const createTab = vi.fn(async ({ url }: { url: string }) => ({ id: 99, url }))
  vi.stubGlobal('chrome', {
    tabs: { create: createTab },
    windows: { create: createWindow },
  })
  return { createTab, createWindow }
}

describe('openAnalyticsUrls (#1342)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('すべての URL を 1 つの新しいウィンドウで開く', async () => {
    const { createTab, createWindow } = stubBrowser()
    const urls = urlsOf(7)

    await expect(open(urls)).resolves.toEqual({
      hasFailure: false,
      openedUrls: urls,
    })

    expect(createWindow).toHaveBeenCalledExactlyOnceWith({
      focused: true,
      url: urls.slice(0, 5),
    })
    expect(createTab.mock.calls.map(([input]) => input)).toEqual(
      urls
        .slice(5)
        .map((url) =>
          expect.objectContaining({ active: false, url, windowId: 7 }),
        ),
    )
  })

  it('ウィンドウを作れなければ失敗を返し、今のウィンドウには開かない', async () => {
    const { createTab, createWindow } = stubBrowser()
    createWindow.mockRejectedValueOnce(new Error('no window'))

    await expect(open(urlsOf(7))).resolves.toEqual({
      hasFailure: true,
      openedUrls: [],
    })

    expect(createTab).not.toHaveBeenCalled()
  })
})

describe('openAnalyticsUrls の段階実行 (#1279)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // 作成を保留し、同時に何件ブラウザへ依頼しているかを数える。
  const stubPendingTabs = () => {
    const pending: (() => void)[] = []
    const createTab = vi.fn(
      async ({ url }: { url: string }) =>
        new Promise<{ id: number; url: string }>((resolve) => {
          pending.push(() => {
            resolve({ id: 1, url })
          })
        }),
    )
    vi.stubGlobal('chrome', { tabs: { create: createTab } })
    return { createTab, pending }
  }

  it('多数の URL は同時に 5 件までしか開かない', async () => {
    const { createTab, pending } = stubPendingTabs()

    const result = open(urlsOf(30), { openInNewWindow: false })

    await vi.waitFor(() => {
      expect(createTab).toHaveBeenCalledTimes(5)
    })
    pending.shift()?.()
    await vi.waitFor(() => {
      expect(createTab).toHaveBeenCalledTimes(6)
    })
    while (createTab.mock.calls.length < 30 || pending.length > 0) {
      expect(pending.length).toBeLessThanOrEqual(5)
      pending.shift()?.()
      // eslint-disable-next-line eslint/no-await-in-loop
      await Promise.resolve()
    }
    await expect(result).resolves.toEqual({
      hasFailure: false,
      openedUrls: urlsOf(30),
    })
  })

  it('中止した後は、残りの URL を開かず、失敗にも数えない', async () => {
    const { createTab, pending } = stubPendingTabs()
    const controller = new AbortController()

    const result = open(urlsOf(30), {
      openInNewWindow: false,
      signal: controller.signal,
    })
    await vi.waitFor(() => {
      expect(createTab).toHaveBeenCalledTimes(5)
    })
    controller.abort()
    for (const resolve of pending.splice(0)) {
      resolve()
    }

    // 開けた分だけを返すので、残りは保存一覧からも削除されない。
    await expect(result).resolves.toEqual({
      hasFailure: false,
      openedUrls: urlsOf(5),
    })
    expect(createTab).toHaveBeenCalledTimes(5)
  })

  it.each([true, false])(
    '今のウィンドウでは「背景で開く」設定 %s に従う',
    async (openInBackground) => {
      const { createTab, createWindow } = stubBrowser()

      await open(urlsOf(7), { openInBackground, openInNewWindow: false })

      expect(createWindow).not.toHaveBeenCalled()
      expect(createTab.mock.calls.map(([input]) => input)).toEqual(
        urlsOf(7).map((url) =>
          expect.objectContaining({ active: !openInBackground, url }),
        ),
      )
    },
  )
})
