import { isObjectLike } from './chrome-global'
import {
  proveCapturedTitleUnowned,
  recoverRecordedBaseTitle,
} from './prove-unmarked-tab-title'
import type { NativeSavedTabTitleResult } from './saved-tab-title'
import { NATIVE_SAVED_TAB_TITLE_ACTION } from './saved-tab-title'

type CapturedTitleTab = {
  readonly id?: number | undefined
  readonly url?: string | undefined
  readonly title?: string | undefined
  readonly incognito?: boolean | undefined
  readonly discarded?: boolean | undefined
}

type TabMessagingApi = {
  sendMessage: (
    tabId: number,
    message: { action: string; command: 'read' },
    options: { frameId: number },
  ) => Promise<unknown>
}

const isTabMessagingApi = (value: unknown): value is TabMessagingApi =>
  isObjectLike(value) && typeof Reflect.get(value, 'sendMessage') === 'function'

const getTabMessagingApi = (): TabMessagingApi | undefined => {
  for (const name of ['browser', 'chrome']) {
    const api: unknown = Reflect.get(globalThis, name)
    if (!isObjectLike(api)) {
      continue
    }
    const tabs: unknown = Reflect.get(api, 'tabs')
    if (isTabMessagingApi(tabs)) {
      return tabs
    }
  }
  return undefined
}

const isEligibleTab = (
  tab: CapturedTitleTab,
): tab is CapturedTitleTab & { id: number; url: string } => {
  if (
    tab.incognito !== false ||
    typeof tab.id !== 'number' ||
    !Number.isSafeInteger(tab.id) ||
    tab.id < 0 ||
    typeof tab.url !== 'string'
  ) {
    return false
  }
  try {
    const url = new URL(tab.url)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

const isTitleResult = (value: unknown): value is NativeSavedTabTitleResult => {
  const fields = ['baseTitle', 'displayTitle', 'url'] as const
  return (
    isObjectLike(value) &&
    Reflect.ownKeys(value).length === fields.length &&
    fields.every(
      (field) =>
        Object.hasOwn(value, field) &&
        typeof Reflect.get(value, field) === 'string',
    )
  )
}

export class NativeSavedTabTitleCaptureError extends Error {
  readonly code = 'NATIVE_SAVED_TAB_TITLE_CAPTURE_UNAVAILABLE'
  public readonly unverifiedCount: number
  /** 確認できなかったタブが、どれも休止中だったか。 */
  public readonly allDiscarded: boolean

  public constructor(tabs: readonly Pick<CapturedTitleTab, 'discarded'>[]) {
    super('Native saved-tab title could not be verified. Retry saving the tab.')
    this.name = 'NativeSavedTabTitleCaptureError'
    this.unverifiedCount = tabs.length
    this.allDiscarded = tabs.every(({ discarded }) => discarded === true)
  }
}

/**
 * Read only titles owned by our injected listener; never infer from a prefix.
 * 元タイトルを確認できないタブ（休止中など）は結果から外し、呼び出し元が
 * 保存も閉鎖もしないようにする。1件も確認できない場合だけ失敗にする (#1276)。
 */
export const normalizeSavedTabTitles = async <T extends CapturedTitleTab>(
  tabs: T[],
): Promise<T[]> => {
  const api = getTabMessagingApi()
  const normalized = await Promise.all(
    tabs.map(async (tab): Promise<T | undefined> => {
      if (!isEligibleTab(tab)) {
        return tab
      }
      let result: unknown
      try {
        result = await api?.sendMessage(
          tab.id,
          { action: NATIVE_SAVED_TAB_TITLE_ACTION, command: 'read' },
          { frameId: 0 },
        )
      } catch {
        // The captured title still needs ownership proof after a channel failure.
      }
      if (isTitleResult(result)) {
        return result.url === tab.url
          ? { ...tab, title: result.baseTitle }
          : undefined
      }
      const mayContainOwnedMark =
        tab.title === '✓' || tab.title?.startsWith('✓ ') === true
      if (!mayContainOwnedMark) {
        return tab
      }
      const recorded = await recoverRecordedBaseTitle(tab)
      if (recorded !== undefined) {
        return { ...tab, title: recorded }
      }
      if (!(await proveCapturedTitleUnowned(tab).catch(() => false))) {
        return undefined
      }
      return tab
    }),
  )
  const verified = normalized.filter((tab) => tab !== undefined)
  if (tabs.length > 0 && verified.length === 0) {
    throw new NativeSavedTabTitleCaptureError(tabs)
  }
  return verified.length === tabs.length &&
    verified.every((tab, index) => tab === tabs[index])
    ? tabs
    : verified
}
