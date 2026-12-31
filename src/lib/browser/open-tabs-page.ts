import { browser } from 'wxt/browser'

import { createCapturePlan } from '@/lib/background/capture-plan'
import { requireUserSettings } from '@/lib/storage/settings'
import type { CaptureExclusionReason } from '@/types/capture-preview'

export type OpenTab = {
  id: number
  windowId: number
  windowNumber: number
  url: string
  hostname: string
  title: string
  pinned: boolean
  excluded: CaptureExclusionReason | undefined
}

const REFRESH_DELAY_MS = 80

const isListed = (
  tab: chrome.tabs.Tab,
): tab is chrome.tabs.Tab & { id: number } =>
  Object.is(tab.incognito, false) &&
  tab.id !== undefined &&
  tab.id >= 0 &&
  !/^(?:chrome|moz)-extension:/i.test(tab.url ?? '') &&
  !/^(?:chrome|moz)-extension:/i.test(tab.pendingUrl ?? '')

const readOpenTabs = async (): Promise<OpenTab[]> => {
  if (browser.extension.inIncognitoContext) {
    return []
  }
  const [snapshot, settings] = await Promise.all([
    browser.tabs.query({}),
    requireUserSettings(),
  ])
  const tabs = snapshot.filter(isListed)
  const plan = createCapturePlan('selectedTabs', tabs, settings, {
    review: true,
  })
  const exclusions = new Map(
    plan.excludedReasons.map((item) => [item.tabId, item.reason]),
  )
  const windows = new Map<number, number>()
  return tabs.map((tab, index) => {
    const windowNumber = windows.get(tab.windowId) ?? windows.size + 1
    windows.set(tab.windowId, windowNumber)
    return {
      id: tab.id,
      windowId: tab.windowId,
      windowNumber,
      url: tab.url ?? '',
      hostname: plan.reviewRows[index]?.hostname ?? '',
      title: tab.title ?? '',
      pinned: tab.pinned,
      excluded: exclusions.get(tab.id),
    }
  })
}

export const focusOpenTab = async (tab: OpenTab) => {
  const current = await browser.tabs.get(tab.id)
  if (
    !isListed(current) ||
    current.url !== tab.url ||
    current.windowId !== tab.windowId
  ) {
    throw new Error('Tab has changed')
  }
  await browser.tabs.update(tab.id, { active: true })
  await browser.windows.update(tab.windowId, { focused: true })
}

// Coalesce bursts (e.g. closing many tabs) and discard reads invalidated by
// a newer browser event or by leaving the page.
export const observeOpenTabs = (publish: (tabs: OpenTab[] | null) => void) => {
  let revision = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const read = async () => {
    timer = undefined
    const version = revision
    const tabs = await readOpenTabs().catch(() => null)
    if (version === revision) {
      publish(tabs)
    }
  }
  const refresh = () => {
    revision += 1
    timer ??= setTimeout(() => {
      void read()
    }, REFRESH_DELAY_MS)
  }
  const onSettings = (changes: Record<string, unknown>, area: string) => {
    if (area === 'local' && 'userSettings' in changes) {
      refresh()
    }
  }
  const { tabs, storage } = browser
  const events: (
    | {
        addListener: (callback: () => void) => void
        removeListener: (callback: () => void) => void
      }
    | undefined
  )[] = [
    tabs.onCreated,
    tabs.onUpdated,
    tabs.onRemoved,
    tabs.onMoved,
    tabs.onAttached,
    tabs.onReplaced,
  ]
  for (const event of events) {
    event?.addListener(refresh)
  }
  storage.onChanged.addListener(onSettings)
  void read()
  return () => {
    revision += 1
    clearTimeout(timer)
    for (const event of events) {
      event?.removeListener(refresh)
    }
    storage.onChanged.removeListener(onSettings)
  }
}
