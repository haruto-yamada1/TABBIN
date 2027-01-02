import { browser } from 'wxt/browser'

import { getBackgroundSavedTabsDataPlane } from '@/app/composition/backgroundSavedTabsDataPlane'
import type { BackgroundSavedTabsDataPlane } from '@/app/composition/backgroundSavedTabsDataPlaneTypes'
import { formatCaptureResult } from '@/features/i18n/lib/captureResultMessage'
import {
  getBrowserUiLocale,
  getMessage,
  resolveLanguage,
} from '@/features/i18n/lib/language'
import type { AppLanguage, LanguageSetting } from '@/features/i18n/messages'
import {
  NativeSavedTabTitleCaptureError,
  normalizeSavedTabTitles,
} from '@/lib/browser/normalize-saved-tab-titles'
import { logger } from '@/lib/logging/logger'
import { UserSettingsReadError } from '@/lib/storage/settings'
import { toSavableLinkUrl } from '@/lib/url-filter'
import type {
  CapturePreviewMessage,
  CapturePreviewResponse,
  CapturePreviewResult,
} from '@/types/capture-preview'

import type { CapturePlan, CaptureScope } from './capture-plan'
import { createCapturePlan, TabFilteringError } from './capture-plan'
import {
  isBulkCaptureScope,
  openCapturePreview,
  readCapturePreview,
} from './capture-preview'
import { getBackgroundLanguage } from './i18n'
import { showNotification } from './notification'
import { openSavedTabsPage } from './saved-tabs-page'
import { requireOperationalUserSettings } from './settings-policy'

const BULK_PREVIEW_THRESHOLD = 10

type CaptureResult = { url: string; title: string }[]

/**
 * 保存後動作 (issue #1011)。保存対象の選択 (CaptureAction) とは独立した
 * 関心として分離し、`saveOnly` では保存後もタブを1枚も閉じない。
 */
type PostSaveAction = 'saveOnly' | 'saveAndClose'

const isBrowserId = (id: number | undefined): id is number =>
  id !== undefined && Number.isSafeInteger(id) && id >= 0

const querySelectedTabs = async (
  windowId: number | undefined,
): Promise<chrome.tabs.Tab[] | undefined> => {
  try {
    if (isBrowserId(windowId)) {
      const tabs = await browser.tabs.query({ highlighted: true, windowId })
      if (
        tabs.every(
          (tab) =>
            Object.is(tab.highlighted, true) &&
            tab.windowId === windowId &&
            isBrowserId(tab.id),
        )
      ) {
        return tabs
      }
    }
  } catch {
    // Selection APIs may be unavailable. Never broaden the capture scope.
  }
  return undefined
}

// Start the browser request now and observe failures even if the selected
// scope does not need this result.
const beginTabQuery = <T>(request: Promise<T>) => {
  const outcome = Promise.allSettled([request])
  return async (): Promise<T> => {
    const [result] = await outcome
    if (result.status === 'rejected') {
      throw result.reason
    }
    return result.value
  }
}

const getAllTabsAcrossWindows = async (): Promise<chrome.tabs.Tab[]> => {
  const readFallback = beginTabQuery(browser.tabs.query({}))
  try {
    const windows = await browser.windows.getAll({ populate: true })
    const tabs = windows.flatMap((window) => window.tabs ?? [])
    if (tabs.length > 0) {
      return tabs
    }
  } catch (error) {
    console.warn(
      'windows.getAll で全タブ取得に失敗したため tabs.query にフォールバックします',
      error,
    )
  }

  return readFallback()
}

const queryCaptureTabs = async (
  action: Exclude<CaptureScope, 'selectedTabs'>,
  windowId: number | undefined,
): Promise<chrome.tabs.Tab[]> =>
  action === 'saveAllWindowsTabs'
    ? getAllTabsAcrossWindows()
    : browser.tabs.query({
        ...(windowId === undefined ? { currentWindow: true } : { windowId }),
        ...(action === 'saveCurrentTab' ? { active: true } : {}),
      })

const queryToolbarTabs = (clickedTab?: chrome.tabs.Tab) => {
  const readAllTabs = beginTabQuery(getAllTabsAcrossWindows())
  const readWindowTabs = beginTabQuery(
    browser.tabs.query(
      clickedTab ? { windowId: clickedTab.windowId } : { currentWindow: true },
    ),
  )
  return async (scope: CaptureScope): Promise<chrome.tabs.Tab[]> => {
    if (scope === 'saveAllWindowsTabs') {
      return readAllTabs()
    }
    const tabs = await readWindowTabs()
    return scope === 'saveCurrentTab'
      ? tabs.filter(({ id, active }) =>
          clickedTab ? id === clickedTab.id : active,
        )
      : tabs
  }
}

const beginCaptureTabQuery = (
  action: CaptureScope | undefined,
  clickedTab: chrome.tabs.Tab | undefined,
  selectedWindowId: number | undefined,
  windowId: number | undefined,
) => {
  if (action === 'selectedTabs') {
    return beginTabQuery(querySelectedTabs(selectedWindowId))
  }
  return action
    ? beginTabQuery(queryCaptureTabs(action, windowId))
    : queryToolbarTabs(clickedTab)
}

const resolveCaptureLanguage = (
  setting: LanguageSetting | undefined,
): AppLanguage => {
  if (setting && setting !== 'system') {
    return setting
  }
  try {
    return resolveLanguage('system', getBrowserUiLocale('ja'))
  } catch {
    return 'ja'
  }
}

const captureMessages: Record<CaptureScope, string> = {
  saveCurrentTab: 'background.saveTabs.currentTabSaved',
  saveSameDomainTabs: 'background.saveTabs.sameDomainSaved',
  saveWindowTabs: 'background.saveTabs.windowTabsSaved',
  saveAllWindowsTabs: 'background.saveTabs.allWindowsSaved',
  selectedTabs: 'background.saveTabs.selectedTabsSaved',
}

const noneSavedMessageKeys = {
  'extension-page': 'background.saveTabs.noneSavedExtensionPage',
  pinned: 'background.saveTabs.noneSavedPinned',
  'url-policy': 'background.saveTabs.noneSavedUrlPolicy',
} as const

type SkippedReason = keyof typeof noneSavedMessageKeys | 'not-reopenable'

const skippedReasonPriority: readonly SkippedReason[] = [
  'not-reopenable',
  'url-policy',
  'pinned',
  'extension-page',
]

type SkippedSummary = {
  count: number
  /** count のうち、TABBIN から開き直せない URL のため残したタブの件数 (#1269)。 */
  notReopenableCount: number
  primaryReason: SkippedReason
}

/**
 * 保存対象から外れたタブのうち、利用者に伝える理由（ピン留め・拡張機能
 * ページ・URLポリシー・開き直せない URL）だけを集計する。スコープ外は
 * 仕様どおりの除外なので通知には含めない。
 */
const summarizeSkippedTabs = (
  plan: CapturePlan,
): SkippedSummary | undefined => {
  const counts = new Map<SkippedReason, number>()
  for (const { reason } of plan.excludedReasons) {
    if (reason === 'outside-scope' || reason === 'changing') {
      continue
    }
    counts.set(reason, (counts.get(reason) ?? 0) + 1)
  }
  const count = [...counts.values()].reduce((sum, value) => sum + value, 0)
  if (count === 0) {
    return undefined
  }
  const primaryReason = skippedReasonPriority.reduce<SkippedReason>(
    (best, reason) =>
      (counts.get(reason) ?? 0) > (counts.get(best) ?? 0) ? reason : best,
    'extension-page',
  )
  return {
    count,
    notReopenableCount: counts.get('not-reopenable') ?? 0,
    primaryReason,
  }
}

const notReopenableSummary = (language: AppLanguage, count: number): string =>
  getMessage(language, 'background.saveTabs.notReopenableSummary', undefined, {
    count: String(count),
  })

/** 元のタイトルを確認できず、保存も閉鎖もしなかったタブの件数 (#1276)。 */
const unverifiedTitleSummary = (language: AppLanguage, count: number): string =>
  getMessage(
    language,
    'background.saveTabs.unverifiedTitleSummary',
    undefined,
    { count: String(count) },
  )

const notifyNoneSaved = async (
  language: AppLanguage,
  messageKey: string | undefined,
  notReopenableCount = 0,
  unverifiedTitleCount = 0,
): Promise<void> => {
  const lines =
    messageKey === undefined ? [] : [getMessage(language, messageKey)]
  if (notReopenableCount > 0) {
    lines.push(notReopenableSummary(language, notReopenableCount))
  }
  if (unverifiedTitleCount > 0) {
    lines.push(unverifiedTitleSummary(language, unverifiedTitleCount))
  }
  await showNotification(
    getMessage(language, 'background.saveTabs.noneSavedTitle'),
    lines.join('\n'),
  )
}

const notifyEmptyCapture = async (
  language: AppLanguage,
  scope: CaptureScope,
  skipped: SkippedSummary | undefined,
): Promise<void> => {
  if (skipped) {
    await notifyNoneSaved(
      language,
      // 開き直せないタブの理由は、件数付きの行だけで伝わる。
      skipped.primaryReason === 'not-reopenable'
        ? undefined
        : noneSavedMessageKeys[skipped.primaryReason],
      skipped.notReopenableCount,
    )
  } else if (scope === 'selectedTabs') {
    await notifyNoneSaved(language, 'background.saveTabs.noneSelected')
  }
}

const notifyUnclosedSelectedTabs = async (
  language: AppLanguage,
  count: number,
): Promise<void> => {
  if (count > 0) {
    await showNotification(
      getMessage(language, 'background.saveTabs.notificationTitle'),
      getMessage(
        language,
        'background.saveTabs.selectedUnclosedSummary',
        undefined,
        { count: String(count) },
      ),
    )
  }
}

/** 保存しなかったタブの件数を、開いたまま残した理由とその他に分けて返す。 */
const buildSkippedLines = (
  language: AppLanguage,
  scope: CaptureScope,
  skipped: SkippedSummary | undefined,
): string[] => {
  if (!skipped) {
    return []
  }
  const lines: string[] = []
  const otherCount = skipped.count - skipped.notReopenableCount
  if (otherCount > 0) {
    lines.push(
      getMessage(
        language,
        scope === 'selectedTabs'
          ? 'background.saveTabs.selectedSkippedSummary'
          : 'background.saveTabs.skippedSummary',
        undefined,
        { count: String(otherCount) },
      ),
    )
  }
  if (skipped.notReopenableCount > 0) {
    lines.push(notReopenableSummary(language, skipped.notReopenableCount))
  }
  return lines
}

/**
 * 保存完了通知の本文を組み立てる (issue #892 / #923)。
 * 全件が再保存で保存先も変わらない場合はその旨を本文にし、それ以外は
 * 保存件数の本文に再保存（更新／保存先変更）とスキップの内訳を添える。
 */
const buildCaptureSavedMessage = ({
  hostname,
  language,
  outcome,
  postSaveAction,
  scope,
  skipped,
}: {
  hostname: string | undefined
  language: AppLanguage
  outcome: CaptureSaveOutcome
  postSaveAction: PostSaveAction
  scope: CaptureScope
  skipped: SkippedSummary | undefined
}): string => {
  const total = outcome.savedTabs.length
  const resavedCount = outcome.resavedRefreshedCount + outcome.resavedMovedCount
  const lines: string[] = []
  if (resavedCount === total && outcome.resavedMovedCount === 0) {
    lines.push(
      getMessage(language, 'background.saveTabs.allResaved', undefined, {
        count: String(total),
      }),
    )
  } else {
    // ウィンドウ保存の通常文言は「タブを閉じます」を含むため、保存のみでは
    // 閉じない旨と矛盾しない文言に差し替える (issue #1011)。
    let savedMessageKey = captureMessages[scope]
    if (scope === 'selectedTabs' && total === 1) {
      savedMessageKey = 'background.saveTabs.selectedTabSaved'
    } else if (postSaveAction === 'saveOnly' && scope === 'saveWindowTabs') {
      savedMessageKey = 'background.saveTabs.windowTabsSavedKeepOpen'
    }
    lines.push(
      getMessage(language, savedMessageKey, undefined, {
        count: String(total),
        domain: hostname ?? '',
      }),
    )
    if (outcome.resavedRefreshedCount > 0) {
      lines.push(
        getMessage(language, 'background.saveTabs.resavedSummary', undefined, {
          count: String(outcome.resavedRefreshedCount),
        }),
      )
    }
  }
  if (outcome.resavedMovedCount > 0) {
    lines.push(
      getMessage(
        language,
        'background.saveTabs.resavedMovedSummary',
        undefined,
        { count: String(outcome.resavedMovedCount) },
      ),
    )
  }
  lines.push(...buildSkippedLines(language, scope, skipped))
  if (outcome.unverifiedTitleCount > 0) {
    lines.push(unverifiedTitleSummary(language, outcome.unverifiedTitleCount))
  }
  if (postSaveAction === 'saveOnly') {
    lines.push(getMessage(language, 'background.saveTabs.keptOpen'))
  }
  return lines.join('\n')
}

/** 1件も確認できず保存を止めたときの本文。休止中の1件は、表示すれば保存できる。 */
const titleCaptureErrorMessage = (
  language: AppLanguage,
  { allDiscarded, unverifiedCount }: NativeSavedTabTitleCaptureError,
): string => {
  if (unverifiedCount === 1 && allDiscarded) {
    return getMessage(language, 'background.saveTabs.discardedTabMessage')
  }
  const message = getMessage(
    language,
    'background.saveTabs.titleCaptureErrorMessage',
  )
  // 1件だけなら本文で足りる。複数のときは何件確認できなかったかを添える。
  return unverifiedCount > 1
    ? `${message}\n${unverifiedTitleSummary(language, unverifiedCount)}`
    : message
}

const notifyCaptureError = async (
  language: AppLanguage,
  error: unknown,
): Promise<void> => {
  if (error instanceof NativeSavedTabTitleCaptureError) {
    await showNotification(
      getMessage(language, 'background.saveTabs.titleCaptureErrorTitle'),
      titleCaptureErrorMessage(language, error),
    )
    return
  }
  const prefix =
    error instanceof TabFilteringError
      ? 'background.saveTabs.filterError'
      : 'background.saveTabs.captureError'
  await showNotification(
    getMessage(language, `${prefix}Title`),
    getMessage(language, `${prefix}Message`),
  )
}

type CaptureSavedTab = CapturePlan['includedTabs'][number]

type CaptureSaveOutcome = {
  savedTabs: CaptureSavedTab[]
  /** 既存 URL の再保存で保存先が変わらなかった件数 (issue #923)。 */
  resavedRefreshedCount: number
  /** 既存 URL の再保存で保存先プロジェクトが変わった件数 (issue #923)。 */
  resavedMovedCount: number
  /** savedUrls に含まれず保存されなかった対象タブの件数 (issue #892)。 */
  unsavedCount: number
  /** 元のタイトルを確認できず、保存対象から外したタブの件数 (#1276)。 */
  unverifiedTitleCount: number
}

const saveCaptureTabs = async (
  plan: CapturePlan,
): Promise<CaptureSaveOutcome> => {
  const tabs = await normalizeSavedTabTitles([...plan.includedTabs])
  const receipt = await getBackgroundSavedTabsDataPlane().saveTabs(
    tabs.map(({ title, ...tab }) => ({
      ...tab,
      ...(title !== undefined ? { title } : {}),
    })),
  )
  const savedUrls = new Set(
    receipt && 'savedUrls' in receipt ? receipt.savedUrls : [],
  )
  const savedTabs = tabs.filter(({ url }) => savedUrls.has(url))
  return {
    resavedMovedCount:
      receipt && 'resavedMovedCount' in receipt ? receipt.resavedMovedCount : 0,
    resavedRefreshedCount:
      receipt && 'resavedRefreshedCount' in receipt
        ? receipt.resavedRefreshedCount
        : 0,
    savedTabs,
    // savedUrls に含まれなかった対象タブ（無効URLなど）をタブ単位で数える。
    // savedTabs と同じ基準で、同一URLの複数タブも1タブずつ数える。
    unsavedCount: tabs.length - savedTabs.length,
    unverifiedTitleCount: plan.includedTabs.length - tabs.length,
  }
}

/**
 * 保存時にデータプレーンから漏れたタブ（無効URLなど）を、成功通知の
 * スキップ件数に含める。保存結果に現れないタブを通知から消さないため。
 */
const includeUnsavedTabsInSkipped = (
  skipped: SkippedSummary | undefined,
  unsavedCount: number,
): SkippedSummary | undefined => {
  if (unsavedCount === 0) {
    return skipped
  }
  return {
    count: (skipped?.count ?? 0) + unsavedCount,
    notReopenableCount: skipped?.notReopenableCount ?? 0,
    primaryReason: skipped?.primaryReason ?? 'url-policy',
  }
}

/** 保存中に移動・固定・再読み込みされたタブは、保存済みとみなさず閉じない。 */
const isUnchangedSavedTab = (
  current: chrome.tabs.Tab,
  { id, url, windowId }: CaptureSavedTab,
): boolean =>
  current.id === id &&
  current.windowId === windowId &&
  !current.pinned &&
  current.status !== 'loading' &&
  current.url === url &&
  (current.pendingUrl === undefined || current.pendingUrl === url)

/** 保存できたタブのうち、保存後に閉じる対象だけをタブIDで引けるようにする。 */
const indexClosingTabs = (
  targetIds: readonly number[],
  savedTabs: readonly CaptureSavedTab[],
): ReadonlyMap<number, CaptureSavedTab> => {
  const targets = new Set(targetIds)
  return new Map(
    savedTabs.flatMap((tab) =>
      tab.id !== undefined && targets.has(tab.id) ? [[tab.id, tab]] : [],
    ),
  )
}

/**
 * 閉じるタブのほかに何も開いていないかを返す (#1336)。そのまま閉じると
 * 最後のウィンドウごと消えるため、先に保存一覧を開く必要がある。
 */
const closesEveryOpenTab = async (
  closingTabs: ReadonlyMap<number, CaptureSavedTab>,
): Promise<boolean> => {
  if (closingTabs.size === 0) {
    return false
  }
  try {
    return (await browser.tabs.query({})).every((current) => {
      const saved =
        current.id === undefined ? undefined : closingTabs.get(current.id)
      return saved !== undefined && isUnchangedSavedTab(current, saved)
    })
  } catch {
    // 残るタブを確認できないときは、ウィンドウが消えない側に倒す。
    return true
  }
}

const closeCaptureTabs = async (
  targetIds: readonly number[],
  savedTabs: CaptureSavedTab[],
  savedTabsPageId: number | undefined,
): Promise<number> => {
  const closeTargetIds = new Set(targetIds)
  const failures = await Promise.all(
    savedTabs.map(async (savedTab) => {
      const { id } = savedTab
      if (
        id === undefined ||
        id === savedTabsPageId ||
        !closeTargetIds.delete(id)
      ) {
        return false
      }
      // A source tab can disappear, navigate, or be pinned while saving.
      const current = await browser.tabs.get(id).catch(() => undefined)
      if (!current || !isUnchangedSavedTab(current, savedTab)) {
        return true
      }
      try {
        await browser.tabs.remove(id)
        return false
      } catch (error) {
        console.error('タブを閉じる際にエラー:', error)
        return true
      }
    }),
  )
  return failures.filter(Boolean).length
}

const executeImmediateCapture = async (
  plan: CapturePlan,
  language: AppLanguage,
  postSaveAction: PostSaveAction,
): Promise<CaptureResult> => {
  const { scope } = plan
  const skipped = summarizeSkippedTabs(plan)
  if (plan.includedTabs.length === 0) {
    await notifyEmptyCapture(language, scope, skipped)
    return []
  }

  const outcome = await saveCaptureTabs(plan)
  const savedTabs = outcome.savedTabs
  if (savedTabs.length === 0) {
    await notifyNoneSaved(
      language,
      'background.saveTabs.noneSavedUrlPolicy',
      skipped?.notReopenableCount,
      outcome.unverifiedTitleCount,
    )
    return []
  }
  const closingTabs = indexClosingTabs(plan.closeTargetIds, savedTabs)
  const needsSavedTabsPage =
    isBulkCaptureScope(scope) || (await closesEveryOpenTab(closingTabs))
  const savedTabsPageId = needsSavedTabsPage
    ? await openSavedTabsPage({ closeDuplicates: false })
    : undefined
  const effectiveSkipped = includeUnsavedTabsInSkipped(
    skipped,
    outcome.unsavedCount,
  )
  await showNotification(
    getMessage(language, 'background.saveTabs.notificationTitle'),
    buildCaptureSavedMessage({
      hostname: plan.hostname,
      language,
      outcome,
      postSaveAction,
      scope,
      skipped: effectiveSkipped,
    }),
  )
  // 保存一覧を開けなかったときは、ウィンドウを失わないよう1枚も閉じない。
  const unclosedCount =
    savedTabsPageId === null
      ? closingTabs.size
      : await closeCaptureTabs(plan.closeTargetIds, savedTabs, savedTabsPageId)
  if (scope === 'selectedTabs') {
    await notifyUnclosedSelectedTabs(language, unclosedCount)
  }
  return savedTabs.map(({ title, url }) => ({
    title: title ?? '',
    url: url.trim(),
  }))
}

const runTabCapture = async (
  action?: CaptureScope,
  {
    clickedTab,
    postSaveAction = 'saveAndClose',
    selectedWindowId,
    windowId,
    preview,
  }: {
    clickedTab?: chrome.tabs.Tab | undefined
    postSaveAction?: PostSaveAction
    selectedWindowId?: number | undefined
    windowId?: number | undefined
    preview?: 'always'
  } = {},
): Promise<CaptureResult> => {
  let language: AppLanguage = 'ja'
  try {
    // A toolbar click can select any scope. Start its browser snapshot before
    // waiting for storage so tabs created during that read stay out of capture.
    const readTabs = beginCaptureTabQuery(
      action,
      clickedTab,
      selectedWindowId,
      windowId,
    )
    const settings = await requireOperationalUserSettings()
    language = resolveCaptureLanguage(settings.language)
    const scope = action ?? settings.clickBehavior
    const tabs = await readTabs(scope)
    if (!tabs) {
      await notifyNoneSaved(
        language,
        'background.saveTabs.selectionUnavailable',
      )
      return []
    }
    const review =
      isBulkCaptureScope(scope) &&
      postSaveAction === 'saveAndClose' &&
      (preview === 'always' || tabs.length >= BULK_PREVIEW_THRESHOLD)
    const plan = createCapturePlan(scope, tabs, settings, {
      review,
      closeAfterSave: postSaveAction === 'saveAndClose',
      ...(clickedTab ? { sameDomainAnchor: clickedTab } : {}),
    })
    if (review) {
      await openCapturePreview(
        plan,
        scope,
        language,
        clickedTab?.windowId ?? windowId,
      )
      return []
    }
    return await executeImmediateCapture(plan, language, postSaveAction)
  } catch (error) {
    if (!(error instanceof UserSettingsReadError)) {
      await notifyCaptureError(language, error)
    }
    throw error
  }
}

type ReviewedTab = Pick<CaptureSavedTab, 'id' | 'windowId' | 'url' | 'pinned'>

// Both surfaces commit only unchanged tab snapshots, then check the receipt
// and live browser state again before removing any tab.
const executeReviewedCapture = async ({
  tabs,
  scope,
  excluded,
  closeTargetIds,
  closeAfterSave,
  tabId,
}: {
  tabs: readonly ReviewedTab[]
  scope: 'selectedTabs' | 'saveWindowTabs' | 'saveAllWindowsTabs'
  excluded: number
  closeTargetIds: readonly number[]
  closeAfterSave: boolean
  tabId?: number | undefined
}): Promise<CapturePreviewResult> => {
  const result: CapturePreviewResult = {
    saved: 0,
    failed: 0,
    unverifiedTitle: 0,
    skipped: excluded,
    closed: 0,
  }
  let attempted = tabs.length
  try {
    if (attempted > 0) {
      const settings = await requireOperationalUserSettings()
      const snapshot = new Map(
        (await browser.tabs.query({})).map((tab) => [tab.id, tab]),
      )
      const unchanged = tabs.flatMap((original) => {
        const current = snapshot.get(original.id)
        return current &&
          (scope !== 'selectedTabs' || Object.is(current.incognito, false)) &&
          current.url === original.url &&
          current.windowId === original.windowId &&
          current.pinned === original.pinned
          ? [current]
          : []
      })
      const plan = createCapturePlan(scope, unchanged, settings, {
        closeAfterSave,
        review: true,
      })
      attempted = plan.includedTabs.length
      result.skipped += tabs.length - attempted
      if (attempted > 0) {
        const outcome = await saveCaptureTabs(plan)
        result.saved = outcome.savedTabs.length
        result.failed = outcome.unsavedCount + outcome.unverifiedTitleCount
        result.unverifiedTitle = outcome.unverifiedTitleCount
        const targetIds = new Set(closeTargetIds)
        const savedCloseTargets = plan.closeTargetIds.filter((id) =>
          targetIds.has(id),
        )
        const savedTargetIds = new Set(savedCloseTargets)
        const requestedClosures = outcome.savedTabs.filter(
          ({ id }) => id !== undefined && savedTargetIds.has(id),
        ).length
        result.closed =
          requestedClosures -
          (await closeCaptureTabs(savedCloseTargets, outcome.savedTabs, tabId))
      }
    }
  } catch (error) {
    logger.warn('background_capture_preview_execution_failed')
    result.failed = attempted - result.saved
    if (error instanceof NativeSavedTabTitleCaptureError) {
      result.unverifiedTitle = error.unverifiedCount
    }
  }
  return result
}

export const saveOpenTabs = async (
  tabs: readonly (ReviewedTab & { id: number })[],
  closeAfterSave: boolean,
) =>
  executeReviewedCapture({
    tabs,
    scope: 'selectedTabs',
    excluded: 0,
    closeTargetIds: tabs.filter((tab) => !tab.pinned).map((tab) => tab.id),
    closeAfterSave,
  })

export const handleCapturePreview = async (
  command: CapturePreviewMessage['command'],
  tabId: number | undefined,
): Promise<CapturePreviewResponse> => {
  const pending =
    tabId === undefined
      ? undefined
      : await readCapturePreview(tabId, command !== 'read')
  if (!pending) {
    return { status: 'unavailable' }
  }
  if (command === 'read') {
    return { status: 'ready', preview: pending.preview }
  }
  if (command === 'cancel') {
    return { status: 'cancelled' }
  }

  const result = await executeReviewedCapture({
    tabs: pending.tabs,
    scope: pending.preview.scope,
    excluded: pending.preview.excluded,
    closeTargetIds: pending.closeTargetIds,
    closeAfterSave: command === 'saveAndClose',
    tabId,
  })
  await showNotification(
    getMessage(pending.language, 'background.saveTabs.notificationTitle'),
    formatCaptureResult(
      (key, values) => getMessage(pending.language, key, undefined, values),
      result,
    ),
  )
  return { status: 'done', result }
}

export const handleExtensionActionClick = async (
  tab?: chrome.tabs.Tab,
): Promise<void> => {
  try {
    await runTabCapture(undefined, { clickedTab: tab })
  } catch (error: unknown) {
    console.error(
      'エラーが発生しました:',
      error instanceof Error ? error.message : error,
    )
  }
}

/**
 * リンク先の初期タイトルは、未訪問ページへアクセスせずURLから生成する。
 */
const deriveLinkTitle = (url: string): string => {
  const parsedUrl = new URL(url)
  const path = parsedUrl.pathname === '/' ? '' : parsedUrl.pathname
  return `${parsedUrl.host}${path}${parsedUrl.search}`
}

const showLinkNotification = async (
  titleKey: string,
  messageKey: string,
): Promise<void> => {
  const language = await getBackgroundLanguage({ repairStoredSettings: false })
  await showNotification(
    getMessage(language, titleKey),
    getMessage(language, messageKey),
  )
}

/**
 * 右クリックされたリンク先だけを保存する。ページは開かず、タブも閉じない。
 */
export const handleSaveLink = async (
  linkUrl: string | undefined,
): Promise<
  {
    url: string
    title: string
  }[]
> => {
  const settings = await requireOperationalUserSettings()
  const url = toSavableLinkUrl(linkUrl, settings.excludePatterns)
  if (!url) {
    await showLinkNotification(
      'background.saveTabs.linkNotSavableTitle',
      'background.saveTabs.linkNotSavable',
    )
    return []
  }

  const title = deriveLinkTitle(url)
  let receipt: Awaited<ReturnType<BackgroundSavedTabsDataPlane['saveTabs']>>
  try {
    // Duplicate saves refresh the existing record; its edited title wins.
    receipt = await getBackgroundSavedTabsDataPlane().saveTabs(
      [{ title, url }],
      {
        preserveExistingTitle: true,
      },
    )
  } catch (error) {
    await showLinkNotification(
      'background.saveTabs.linkSaveFailedTitle',
      'background.saveTabs.linkSaveFailed',
    )
    throw error
  }

  // 再保存時は「保存済み」であることを明示する (issue #923)。
  const isResave =
    receipt !== undefined &&
    'resavedRefreshedCount' in receipt &&
    receipt.resavedRefreshedCount + receipt.resavedMovedCount > 0
  await showLinkNotification(
    isResave
      ? 'background.saveTabs.linkAlreadySavedTitle'
      : 'background.saveTabs.linkSavedTitle',
    isResave
      ? 'background.saveTabs.linkAlreadySaved'
      : 'background.saveTabs.linkSaved',
  )
  return [{ title, url }]
}
export const handleSaveCurrentTab = async (): Promise<CaptureResult> =>
  runTabCapture('saveCurrentTab')

export const handleSaveSameDomainTabs = async (): Promise<CaptureResult> =>
  runTabCapture('saveSameDomainTabs')

type WindowCaptureOptions = {
  windowId?: number | undefined
  preview?: 'always'
}

export const handleSaveAllWindowsTabs = async (
  options?: WindowCaptureOptions,
): Promise<CaptureResult> => runTabCapture('saveAllWindowsTabs', options)

export const handleSaveWindowTabs = async (
  options?: WindowCaptureOptions,
): Promise<CaptureResult> => runTabCapture('saveWindowTabs', options)

export const handleSaveSelectedTabs = async (
  windowId?: number,
): Promise<CaptureResult> =>
  runTabCapture('selectedTabs', { selectedWindowId: windowId })

/**
 * 保存のみ (issue #1011): 保存対象の選択は既存ハンドラと共通で、
 * 保存後にタブを閉じない導線。永続化に失敗した場合は保存自体が
 * 完了しないため、既存導線と同様にタブは閉じられない。
 */
export const handleSaveCurrentTabOnly = async (): Promise<CaptureResult> =>
  runTabCapture('saveCurrentTab', { postSaveAction: 'saveOnly' })

export const handleSaveSameDomainTabsOnly = async (): Promise<CaptureResult> =>
  runTabCapture('saveSameDomainTabs', { postSaveAction: 'saveOnly' })

export const handleSaveAllWindowsTabsOnly = async (): Promise<CaptureResult> =>
  runTabCapture('saveAllWindowsTabs', { postSaveAction: 'saveOnly' })

export const handleSaveWindowTabsOnly = async (
  windowId?: number,
): Promise<CaptureResult> =>
  runTabCapture('saveWindowTabs', { postSaveAction: 'saveOnly', windowId })

export const handleSaveSelectedTabsOnly = async (
  windowId?: number,
): Promise<CaptureResult> =>
  runTabCapture('selectedTabs', {
    postSaveAction: 'saveOnly',
    selectedWindowId: windowId,
  })
