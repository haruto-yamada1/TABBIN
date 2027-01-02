import { afterEach, describe, expect, it, vi } from 'vitest'

import { openUrlsInNewWindow } from './openUrlsInNewWindow'

const urlsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => `https://example.test/${index}`)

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

describe('openUrlsInNewWindow (#1342)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('すべての URL を 1 つの新しいウィンドウで開く', async () => {
    const { createTab, createWindow } = stubBrowser()
    const urls = urlsOf(7)

    await expect(openUrlsInNewWindow(urls)).resolves.toBe(true)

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

  it('ウィンドウを作れなければ false を返し、今のウィンドウには開かない', async () => {
    const { createTab, createWindow } = stubBrowser()
    createWindow.mockRejectedValueOnce(new Error('no window'))

    await expect(openUrlsInNewWindow(urlsOf(7))).resolves.toBe(false)

    expect(createTab).not.toHaveBeenCalled()
  })
})
