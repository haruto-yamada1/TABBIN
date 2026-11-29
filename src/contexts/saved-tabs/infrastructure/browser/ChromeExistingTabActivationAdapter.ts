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
  readonly pendingUrl?: string | undefined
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

/**
 * `pendingUrl` が確定 URL と異なるタブは、別 URL へ移動中であり
 * 現在の URL で再利用してはいけない (CodeRabbit 指摘, PR #1184)。
 */
const isNavigatingElsewhere = (tab: BrowserTab): boolean =>
  typeof tab.pendingUrl === 'string' &&
  tab.pendingUrl.length > 0 &&
  tab.pendingUrl !== tab.url

const toCandidate = (
  tab: BrowserTab,
  currentWindowId: number | undefined,
): OpenTabActivationCandidate | undefined => {
  // Private tabs and tabs whose URL cannot be read never become candidates.
  if (
    tab.incognito !== false ||
    !isTabId(tab.id) ||
    !isWindowId(tab.windowId) ||
    isNavigatingElsewhere(tab)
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
    typeof tab.url !== 'string' ||
    isNavigatingElsewhere(tab)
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
 * タブを含むウィンドウを前面化する。既に現在のウィンドウなら不要。
 * 別ウィンドウではフォーカスが完了した場合だけ成功とし、API の欠落・
 * 失敗時は `false` を返して呼び出し側のフォールバックへ進める
 * (CodeRabbit 指摘, PR #1184)。
 */
const focusContainingWindow = async (
  api: BrowserExistingTabApi | undefined,
  windowId: number,
): Promise<boolean> => {
  let currentWindowId: number | undefined
  try {
    const currentWindow = await api?.windows?.getCurrent?.()
    currentWindowId = isWindowId(currentWindow?.id)
      ? currentWindow.id
      : undefined
  } catch {
    currentWindowId = undefined
  }
  if (currentWindowId === windowId) {
    return true
  }
  if (!api?.windows?.update) {
    return false
  }
  try {
    await api.windows.update(windowId, { focused: true })
    return true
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
        const updated = await tabs.update(tabId, { active: true })
        // The tab may have navigated between re-verification and
        // activation; only report success when the updated tab still
        // shows the expected URL (CodeRabbit 指摘, PR #1184).
        if (
          !updated ||
          typeof updated.url !== 'string' ||
          isNavigatingElsewhere(updated) ||
          !hasSameUrlIdentity(updated.url, expectedUrl)
        ) {
          return false
        }
        return await focusContainingWindow(api, windowId)
      } catch {
        return false
      }
    },
  }
}
