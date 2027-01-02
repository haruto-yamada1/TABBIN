import {
  filterItemsByExcludePatterns,
  isReopenableUrl,
  toSafeSavedUrlHref,
} from '@/lib/url-filter'
import type {
  CaptureExclusionReason,
  CapturePreviewRow,
} from '@/types/capture-preview'

export type CaptureScope =
  | 'saveCurrentTab'
  | 'saveSameDomainTabs'
  | 'saveWindowTabs'
  | 'saveAllWindowsTabs'
  | 'selectedTabs'

/** Browser adapterから受け取る最小のcapture判定用DTO。 */
export type CaptureTabSnapshot = {
  readonly id?: number | undefined
  readonly windowId: number
  readonly url?: string | undefined
  readonly pendingUrl?: string | undefined
  readonly pinned: boolean
  readonly incognito: boolean
  readonly active: boolean
  /** ブラウザがメモリ節約のために休止したタブ。 */
  readonly discarded?: boolean | undefined
  readonly status?: string | undefined
  readonly title?: string | undefined
}

type CapturePolicy = {
  readonly excludePinnedTabs: boolean
  readonly excludePatterns: readonly string[]
}

type CapturePlanOptions = {
  readonly closeAfterSave?: boolean
  readonly review?: boolean
  readonly sameDomainAnchor?: Pick<CaptureTabSnapshot, 'url'>
}

type CapturedTab<T extends CaptureTabSnapshot> = Readonly<T & { url: string }>

export type CapturePlan<T extends CaptureTabSnapshot = CaptureTabSnapshot> =
  Readonly<{
    scope: CaptureScope
    hostname: string | undefined
    sourceTabIds: readonly number[]
    includedTabIds: readonly number[]
    includedTabs: readonly CapturedTab<T>[]
    excludedReasons: readonly Readonly<{
      tabId: number | undefined
      reason: CaptureExclusionReason
    }>[]
    reviewRows: readonly CapturePreviewRow[]
    settingsPolicy: CapturePolicy
    closeTargetIds: readonly number[]
  }>

export class TabFilteringError extends Error {
  public readonly reason: 'invalid-exclude-patterns' | 'evaluation-failed'

  public constructor(reason: 'invalid-exclude-patterns' | 'evaluation-failed') {
    super('Tab filtering could not be completed.')
    this.name = 'TabFilteringError'
    this.reason = reason
  }
}

const isTabId = (id: number | undefined): id is number =>
  id !== undefined && Number.isSafeInteger(id) && id >= 0

const isExtensionUrl = (url: string | undefined): boolean =>
  /^(?:chrome|moz)-extension:/i.test(url?.trim() ?? '')

const getHostname = (url: string | undefined): string | undefined => {
  try {
    return url !== undefined && url !== '' && !isExtensionUrl(url)
      ? new URL(url).hostname
      : undefined
  } catch {
    return undefined
  }
}

const isUnstableReviewTab = (tab: CaptureTabSnapshot): boolean =>
  !isTabId(tab.id) ||
  !isTabId(tab.windowId) ||
  tab.incognito ||
  tab.status === 'loading' ||
  (tab.pendingUrl !== undefined && tab.pendingUrl !== tab.url)

const tabIds = (tabs: readonly CaptureTabSnapshot[]): readonly number[] =>
  Object.freeze(tabs.map((tab) => tab.id).filter(isTabId))

const snapshotCapturePolicy = (settings: CapturePolicy): CapturePolicy => {
  if (
    !Array.isArray(settings.excludePatterns) ||
    !settings.excludePatterns.every((pattern) => typeof pattern === 'string')
  ) {
    throw new TabFilteringError('invalid-exclude-patterns')
  }
  return Object.freeze({
    excludePinnedTabs: settings.excludePinnedTabs,
    excludePatterns: Object.freeze([...settings.excludePatterns]),
  })
}

/** 除外パターンへの一致を先に報告し、URL の種類による理由はその後に判定する。 */
const getUrlExclusionReason = (
  tab: CaptureTabSnapshot,
  passesExcludePatterns: boolean,
  requiresWebUrl: boolean,
): CaptureExclusionReason | undefined => {
  if (!passesExcludePatterns) {
    return 'url-policy'
  }
  if (!isReopenableUrl(tab.url)) {
    return 'not-reopenable'
  }
  return requiresWebUrl && toSafeSavedUrlHref(tab.url) === null
    ? 'url-policy'
    : undefined
}

const getExclusionReason = (
  tab: CaptureTabSnapshot,
  inScope: boolean,
  excludePinnedTabs: boolean,
  urlExclusionReason: CaptureExclusionReason | undefined,
): CaptureExclusionReason | undefined => {
  if (!inScope) {
    return 'outside-scope'
  }
  if (isExtensionUrl(tab.pendingUrl) || isExtensionUrl(tab.url)) {
    return 'extension-page'
  }
  if (excludePinnedTabs && tab.pinned) {
    return 'pinned'
  }
  return urlExclusionReason
}

const isInCaptureScope = (
  scope: CaptureScope,
  index: number,
  url: string | undefined,
  hostname: string | undefined,
): boolean => {
  if (scope === 'saveCurrentTab') {
    return index === 0
  }
  if (scope === 'saveSameDomainTabs') {
    return hostname !== undefined && getHostname(url) === hostname
  }
  return true
}

type CaptureTabPolicy = {
  scope: CaptureScope
  hostname: string | undefined
  excludePinnedTabs: boolean
  notExcludedByPatterns: ReadonlySet<CaptureTabSnapshot>
  review: boolean
}

const classifyCaptureTab = (
  tab: CaptureTabSnapshot,
  index: number,
  {
    scope,
    hostname,
    excludePinnedTabs,
    notExcludedByPatterns,
    review,
  }: CaptureTabPolicy,
): CaptureExclusionReason | undefined =>
  getExclusionReason(
    tab,
    isInCaptureScope(scope, index, tab.url, hostname),
    excludePinnedTabs,
    getUrlExclusionReason(
      tab,
      notExcludedByPatterns.has(tab),
      scope === 'selectedTabs',
    ),
  ) ?? (review && isUnstableReviewTab(tab) ? 'changing' : undefined)

const projectReviewRow = (
  tab: CaptureTabSnapshot,
  index: number,
  reason: CaptureExclusionReason | undefined,
  closeAfterSave: boolean,
): CapturePreviewRow => ({
  key: isTabId(tab.id) ? `tab-${tab.id}` : `unavailable-${index}`,
  title: tab.title ?? '',
  hostname: getHostname(tab.url) ?? '',
  windowId: isTabId(tab.windowId) ? tab.windowId : null,
  state: reason ?? (closeAfterSave && !tab.pinned ? 'close' : 'keep'),
})

/**
 * The caller supplies a single browser snapshot for the requested scope.
 * Selected-tab capture supplies only its highlighted tabs. Save-only capture
 * can use the same scope and set closeAfterSave to false. The toolbar supplies
 * the clicked tab as its domain anchor even if another tab becomes active.
 */
export const createCapturePlan = <T extends CaptureTabSnapshot>(
  scope: CaptureScope,
  tabs: readonly T[],
  settings: CapturePolicy,
  {
    closeAfterSave = true,
    review = false,
    sameDomainAnchor,
  }: CapturePlanOptions = {},
): CapturePlan<T> => {
  try {
    const settingsPolicy = snapshotCapturePolicy(settings)
    const hostname =
      scope === 'saveSameDomainTabs'
        ? getHostname((sameDomainAnchor ?? tabs.find((tab) => tab.active))?.url)
        : undefined
    const notExcludedByPatterns = new Set(
      filterItemsByExcludePatterns([...tabs], settingsPolicy.excludePatterns),
    )
    const includedTabs: CapturedTab<T>[] = []
    const excludedReasons: CapturePlan['excludedReasons'][number][] = []
    const reviewRows: CapturePreviewRow[] = []
    const tabPolicy = {
      scope,
      hostname,
      excludePinnedTabs: settingsPolicy.excludePinnedTabs,
      notExcludedByPatterns,
      review,
    }

    for (const [index, tab] of tabs.entries()) {
      const reason = classifyCaptureTab(tab, index, tabPolicy)
      if (review) {
        reviewRows.push(projectReviewRow(tab, index, reason, closeAfterSave))
      }
      if (reason !== undefined || tab.url === undefined) {
        excludedReasons.push(
          Object.freeze({ tabId: tab.id, reason: reason ?? 'url-policy' }),
        )
      } else {
        includedTabs.push(Object.freeze({ ...tab, url: tab.url }))
      }
    }

    return Object.freeze({
      scope,
      hostname,
      settingsPolicy,
      reviewRows: Object.freeze(reviewRows),
      sourceTabIds: tabIds(tabs),
      includedTabIds: tabIds(includedTabs),
      includedTabs: Object.freeze(includedTabs),
      excludedReasons: Object.freeze(excludedReasons),
      closeTargetIds: tabIds(
        closeAfterSave ? includedTabs.filter((tab) => !tab.pinned) : [],
      ),
    })
  } catch (error) {
    throw error instanceof TabFilteringError
      ? error
      : new TabFilteringError('evaluation-failed')
  }
}
