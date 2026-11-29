import { describe, expect, it, vi } from 'vitest'

import { createChromeExistingTabActivationAdapter } from './ChromeExistingTabActivationAdapter'

type TestTab = {
  id?: number
  windowId?: number
  url?: string
  pendingUrl?: string
  active?: boolean
  incognito?: boolean
  lastAccessed?: number
}

const createApi = (tabs: TestTab[], currentWindowId = 10) => {
  const store = new Map(tabs.map((tab) => [tab.id, { ...tab }]))
  const updated: { id: number; active: boolean }[] = []
  const focusedWindows: number[] = []
  const api = {
    tabs: {
      query: async () => [...store.values()],
      get: async (id: number) => {
        const tab = store.get(id)
        if (!tab) {
          throw new Error('No tab with id')
        }
        return tab
      },
      update: async (id: number, props: { active: boolean }) => {
        updated.push({ id, ...props })
        return store.get(id)
      },
    },
    windows: {
      getCurrent: async () => ({ id: currentWindowId }),
      update: async (id: number) => {
        focusedWindows.push(id)
        return {}
      },
    },
  }
  return { api, focusedWindows, store, updated }
}

describe('createChromeExistingTabActivationAdapter', () => {
  it('incognito と URL 不明タブを候補から除外し現在ウィンドウを付与する', async () => {
    const { api } = createApi([
      {
        active: true,
        id: 1,
        incognito: false,
        lastAccessed: 5,
        url: 'https://example.com/a',
        windowId: 10,
      },
      { id: 2, incognito: true, url: 'https://example.com/b', windowId: 10 },
      { id: 3, incognito: false, windowId: 20 },
    ])
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => api,
    })
    await expect(port.listOpenTabs()).resolves.toEqual([
      {
        active: true,
        id: 1,
        isCurrentWindow: true,
        lastAccessed: 5,
        url: 'https://example.com/a',
        windowId: 10,
      },
    ])
  })

  it('活性化直前の再確認で URL が一致すればタブとウィンドウをフォーカスする', async () => {
    const { api, focusedWindows, updated } = createApi([
      { id: 7, incognito: false, url: 'https://example.com/a', windowId: 20 },
    ])
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => api,
    })
    await expect(
      port.activateTab({
        expectedUrl: 'https://example.com/a',
        tabId: 7,
        windowId: 20,
      }),
    ).resolves.toBe(true)
    expect(updated).toEqual([{ active: true, id: 7 }])
    expect(focusedWindows).toEqual([20])
  })

  it('タブが別 URL へ移動済みの場合は活性化しない', async () => {
    const { api, updated } = createApi([
      {
        id: 7,
        incognito: false,
        url: 'https://example.com/other',
        windowId: 20,
      },
    ])
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => api,
    })
    await expect(
      port.activateTab({
        expectedUrl: 'https://example.com/a',
        tabId: 7,
        windowId: 20,
      }),
    ).resolves.toBe(false)
    expect(updated).toEqual([])
  })

  it('タブが消失している場合は活性化しない', async () => {
    const { api, updated } = createApi([])
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => api,
    })
    await expect(
      port.activateTab({
        expectedUrl: 'https://example.com/a',
        tabId: 99,
        windowId: 20,
      }),
    ).resolves.toBe(false)
    expect(updated).toEqual([])
  })

  it('API が利用できない場合は候補取得で例外、活性化は false', async () => {
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => undefined,
    })
    await expect(port.listOpenTabs()).rejects.toThrow(
      'Browser tab activation unavailable',
    )
    await expect(
      port.activateTab({
        expectedUrl: 'https://example.com/a',
        tabId: 1,
        windowId: 1,
      }),
    ).resolves.toBe(false)
  })

  it('query が失敗した場合は例外を伝播する', async () => {
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => ({
        tabs: {
          query: vi.fn(async () => {
            throw new Error('query failed')
          }),
        },
      }),
    })
    await expect(port.listOpenTabs()).rejects.toThrow('query failed')
  })
})

describe('createChromeExistingTabActivationAdapter edge cases', () => {
  it('incognito コンテキストでは候補を返さず活性化もしない', async () => {
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => ({
        extension: { inIncognitoContext: true },
        tabs: {
          query: async () => [
            {
              id: 1,
              incognito: false,
              url: 'https://example.com/a',
              windowId: 1,
            },
          ],
          get: async (id: number) => ({
            id,
            incognito: false,
            url: 'https://example.com/a',
            windowId: 1,
          }),
          update: async () => undefined,
        },
      }),
    })
    await expect(port.listOpenTabs()).resolves.toEqual([])
    await expect(
      port.activateTab({
        expectedUrl: 'https://example.com/a',
        tabId: 1,
        windowId: 1,
      }),
    ).resolves.toBe(false)
  })

  it('現在ウィンドウの取得に失敗しても候補は返し isCurrentWindow は false', async () => {
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => ({
        tabs: {
          query: async () => [
            {
              id: 1,
              incognito: false,
              url: 'https://example.com/a',
              windowId: 1,
            },
          ],
        },
        windows: {
          getCurrent: async () => {
            throw new Error('windows unavailable')
          },
        },
      }),
    })
    await expect(port.listOpenTabs()).resolves.toEqual([
      {
        active: false,
        id: 1,
        isCurrentWindow: false,
        url: 'https://example.com/a',
        windowId: 1,
      },
    ])
  })

  it('別ウィンドウのフォーカスに失敗した場合は成功を返さない', async () => {
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => ({
        tabs: {
          get: async (id: number) => ({
            id,
            incognito: false,
            url: 'https://example.com/a',
            windowId: 2,
          }),
          update: async (id: number) => ({
            id,
            incognito: false,
            url: 'https://example.com/a',
            windowId: 2,
          }),
        },
        windows: {
          getCurrent: async () => ({ id: 10 }),
          update: async () => {
            throw new Error('cannot focus')
          },
        },
      }),
    })
    await expect(
      port.activateTab({
        expectedUrl: 'https://example.com/a',
        tabId: 1,
        windowId: 2,
      }),
    ).resolves.toBe(false)
  })

  it('同じウィンドウのタブはウィンドウフォーカスなしで成功する', async () => {
    const { api, focusedWindows } = createApi(
      [{ id: 7, incognito: false, url: 'https://example.com/a', windowId: 10 }],
      10,
    )
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => api,
    })
    await expect(
      port.activateTab({
        expectedUrl: 'https://example.com/a',
        tabId: 7,
        windowId: 10,
      }),
    ).resolves.toBe(true)
    expect(focusedWindows).toEqual([])
  })

  it('別 URL へ移動中 (pendingUrl) のタブは候補から除外し活性化もしない', async () => {
    const { api, updated } = createApi([
      {
        id: 7,
        incognito: false,
        pendingUrl: 'https://example.com/elsewhere',
        url: 'https://example.com/a',
        windowId: 10,
      },
    ])
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => api,
    })
    await expect(port.listOpenTabs()).resolves.toEqual([])
    await expect(
      port.activateTab({
        expectedUrl: 'https://example.com/a',
        tabId: 7,
        windowId: 10,
      }),
    ).resolves.toBe(false)
    expect(updated).toEqual([])
  })

  it('活性化直後にタブ URL が変わっていたら成功を返さない', async () => {
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => ({
        tabs: {
          get: async (id: number) => ({
            id,
            incognito: false,
            url: 'https://example.com/a',
            windowId: 10,
          }),
          update: async (id: number) => ({
            id,
            incognito: false,
            url: 'https://example.com/moved',
            windowId: 10,
          }),
        },
        windows: {
          getCurrent: async () => ({ id: 10 }),
          update: async () => ({}),
        },
      }),
    })
    await expect(
      port.activateTab({
        expectedUrl: 'https://example.com/a',
        tabId: 1,
        windowId: 10,
      }),
    ).resolves.toBe(false)
  })

  it('活性化後に別 URL への移動が始まっていたら成功を返さない', async () => {
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => ({
        tabs: {
          get: async (id: number) => ({
            id,
            incognito: false,
            url: 'https://example.com/a',
            windowId: 10,
          }),
          update: async (id: number) => ({
            id,
            incognito: false,
            pendingUrl: 'https://example.com/elsewhere',
            url: 'https://example.com/a',
            windowId: 10,
          }),
        },
        windows: {
          getCurrent: async () => ({ id: 10 }),
          update: async () => ({}),
        },
      }),
    })
    await expect(
      port.activateTab({
        expectedUrl: 'https://example.com/a',
        tabId: 1,
        windowId: 10,
      }),
    ).resolves.toBe(false)
  })

  it('再確認で URL が無効文字列の場合は活性化しない', async () => {
    const port = createChromeExistingTabActivationAdapter({
      getApi: () => ({
        tabs: {
          get: async (id: number) => ({
            id,
            incognito: false,
            url: 'not a url',
            windowId: 2,
          }),
          update: async () => undefined,
        },
      }),
    })
    await expect(
      port.activateTab({
        expectedUrl: 'https://example.com/a',
        tabId: 1,
        windowId: 2,
      }),
    ).resolves.toBe(false)
  })
})
