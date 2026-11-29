import type {
  ExistingTabActivationPort,
  OpenTabActivationCandidate,
} from '@/contexts/saved-tabs/application/ports/ExistingTabActivationPort'
import { hasSameUrlIdentity } from '@/contexts/saved-tabs/domain/services/UrlIdentityPolicy'
import { getChromeGlobal, isObjectLike } from '@/lib/browser/chrome-global'

type BrowserTab = {
  readonly id?: number
  readonly windowId?: number
  readonly url?: string | undefined
  readonly active?: boolean
  readonly incognito?: boolean | undefined
  readonly lastAccessed?: number | undefined
}

type BrowserExistingTabApi = {
  readonly extension?: { readonly inIncognitoContext?: boolean }
  readonly tabs?: {
    readonly query?: (query: object) => Promise<readonly BrowserTab[]>
    readonly get?: (id: number) => Promise<BrowserTab>
    readonly update?: (
      id: number,
      updateProperties: { readonly active: boolean },
    ) => Promise<BrowserTab | undefined>
  }
  readonly windows?: {
    readonly getCurrent?: () => Promise<{ readonly id?: number } | undefined>
    readonly update?: (
      id: number,
      updateInfo: { readonly focused: boolean },
    ) => Promise<unknown>
  }
}

const isExistingTabApi = (value: unknown): value is BrowserExistingTabApi =>
  isObjectLike(value)

const getBrowserApi = (): BrowserExistingTabApi | undefined => {
  const browserValue: unknown = Reflect.get(globalThis, 'browser')
  if (browserValue !== undefined) {
    return isExistingTabApi(browserValue) ? browserValue : undefined
  }
  return getChromeGlobal(isExistingTabApi)
}

const isTabId = (id: number | undefined): id is number =>
  typeof id === 'number' && Number.isInteger(id) && id >= 0

const isWindowId = (id: number | undefined): id is number =>
  typeof id === 'number' && Number.isInteger(id) && id >= 0

const toCandidate = (
  tab: BrowserTab,
  currentWindowId: number | undefined,
): OpenTabActivationCandidate | undefined => {
  // Private tabs and tabs whose URL cannot be read never become candidates.
  if (
    tab.incognito !== false ||
    !isTabId(tab.id) ||
    !isWindowId(tab.windowId)
  ) {
    return undefined
  }
  if (typeof tab.url !== 'string' || tab.url.length === 0) {
    return undefined
  }
  return {
    active: tab.active === true,
    id: tab.id,
    isCurrentWindow:
      currentWindowId !== undefined && tab.windowId === currentWindowId,
    ...(typeof tab.lastAccessed === 'number'
      ? { lastAccessed: tab.lastAccessed }
      : {}),
    url: tab.url,
    windowId: tab.windowId,
  }
}

/**
 * 活性化直前の再確認。タブが移動済み・消失・incognito 化・別ウィンドウ
 * へ移っている場合は一致とみなさない。
 */
const isActivatableTab = (
  tab: BrowserTab,
  tabId: number,
  windowId: number,
  expectedUrl: string,
): boolean => {
  if (
    tab.id !== tabId ||
    tab.incognito !== false ||
    !isWindowId(tab.windowId) ||
    tab.windowId !== windowId ||
    typeof tab.url !== 'string'
  ) {
    return false
  }
  try {
    return hasSameUrlIdentity(tab.url, expectedUrl)
  } catch {
    return false
  }
}

/**
 * `chrome.tabs` / `browser.tabs` を利用する `ExistingTabActivationPort`
 * 実装 (issue #1044)。Chrome / Firefox 双方の Promise ベース API を
 * 同じ境界で扱う。
 */
export const createChromeExistingTabActivationAdapter = (
  deps: { readonly getApi?: () => BrowserExistingTabApi | undefined } = {},
): ExistingTabActivationPort => {
  const getApi = deps.getApi ?? getBrowserApi
  return {
    listOpenTabs: async () => {
      const api = getApi()
      if (api?.extension?.inIncognitoContext === true) {
        return []
      }
      const tabs = api?.tabs
      if (!tabs?.query) {
        throw new Error('Browser tab activation unavailable')
      }
      let currentWindowId: number | undefined
      try {
        const currentWindow = await api?.windows?.getCurrent?.()
        currentWindowId = isWindowId(currentWindow?.id)
          ? currentWindow.id
          : undefined
      } catch {
        currentWindowId = undefined
      }
      const snapshot = await tabs.query({})
      return snapshot.flatMap((tab) => {
        const candidate = toCandidate(tab, currentWindowId)
        return candidate ? [candidate] : []
      })
    },
    activateTab: async ({ tabId, windowId, expectedUrl }) => {
      const api = getApi()
      if (api?.extension?.inIncognitoContext === true) {
        return false
      }
      const tabs = api?.tabs
      if (!tabs?.get || !tabs.update) {
        return false
      }
      try {
        // Re-verify immediately before activation: the tab may have
        // navigated away, been closed, or become private since listing.
        const tab = await tabs.get(tabId)
        if (!isActivatableTab(tab, tabId, windowId, expectedUrl)) {
          return false
        }
        await tabs.update(tabId, { active: true })
        // Focus the containing window when the tab lives elsewhere.
        // Window focus failure does not undo the tab activation.
        try {
          await api?.windows?.update?.(windowId, { focused: true })
        } catch {
          // The tab itself is already active in its window.
        }
        return true
      } catch {
        return false
      }
    },
  }
}
