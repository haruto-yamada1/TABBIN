import { browser } from 'wxt/browser'

import {
  createBackgroundOpenTabsSource,
  getBackgroundSavedTabsDataPlane,
} from '@/app/composition/backgroundSavedTabsDataPlane'
import { logger } from '@/lib/logging/logger'
import { requireUserSettings } from '@/lib/storage/settings'

const BATCH_DELAY_MS = 200
const MAX_RETRIES = 3

type Batch = {
  /** Match every open tab instead of only the tabs that changed. */
  readonly all: boolean
  /** Tabs that navigated or closed after this batch started. */
  readonly changed: Set<number>
  readonly tabs: Map<number, string>
  /** False once a settings change has made this batch obsolete. */
  valid: boolean
}

const enabled = (value: unknown): boolean =>
  typeof value === 'object' &&
  value !== null &&
  'autoRemoveOpenTabs' in value &&
  value.autoRemoveOpenTabs === true

// Register synchronously so a navigation can wake the MV3 worker. A worker
// restart alone is not a reason to delete tabs the user has saved again.
export const registerAutoRemoveOpenTabs = (): void => {
  const source = createBackgroundOpenTabsSource()
  const pending = new Map<number, string>()
  let scanAll = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let current: Batch | undefined
  let failures = 0

  const remove = async (batch: Batch) => {
    const settings = await requireUserSettings()
    if (settings.autoRemoveOpenTabs !== true) {
      return
    }
    if (batch.all) {
      for (const { id, url } of await source.query()) {
        if (url) {
          batch.tabs.set(id, url)
        }
      }
    }
    const getOpenUrls = () => {
      if (!batch.valid) {
        return new Set<string>()
      }
      for (const id of batch.changed) {
        batch.tabs.delete(id)
      }
      return new Set(batch.tabs.values())
    }
    if (getOpenUrls().size > 0) {
      await getBackgroundSavedTabsDataPlane().removeOpenUrls(getOpenUrls, {
        protectFavorite: settings.protectFavoriteFromAutoRemoval,
      })
    }
  }
  // A full scan reads the tabs again. Otherwise newer events already own the
  // tabs that changed, so only the untouched ones go back to the queue.
  const requeue = ({ all, changed, tabs }: Batch) => {
    if (all) {
      scanAll = true
      return
    }
    for (const [id, url] of tabs) {
      if (!changed.has(id)) {
        pending.set(id, url)
      }
    }
  }

  const flush = async () => {
    const batch: Batch = {
      all: scanAll,
      changed: new Set(),
      tabs: new Map(scanAll ? [] : pending),
      valid: true,
    }
    scanAll = false
    pending.clear()
    current = batch
    try {
      await remove(batch)
      failures = 0
    } catch {
      if (batch.valid && failures < MAX_RETRIES) {
        failures += 1
        requeue(batch)
      } else if (batch.valid) {
        failures = 0
        logger.warn('background_auto_remove_open_tabs_failed')
      }
    }
    current = undefined
    schedule()
  }

  const schedule = () => {
    if (timer !== undefined || current || (!scanAll && pending.size === 0)) {
      return
    }
    timer = setTimeout(
      () => {
        timer = undefined
        void flush()
      },
      BATCH_DELAY_MS * 2 ** failures,
    )
  }
  const scan = () => {
    scanAll = true
    schedule()
  }
  try {
    source.subscribe((change) => {
      const id = change.type === 'remove' ? change.tabId : change.tab.id
      current?.changed.add(id)
      if (change.type === 'upsert' && change.tab.url) {
        pending.set(id, change.tab.url)
        schedule()
      } else {
        pending.delete(id)
      }
    })
    browser.runtime.onStartup.addListener(scan)
    browser.storage.onChanged.addListener((changes, area) => {
      const settings = changes.userSettings
      if (area !== 'local' || !settings) {
        return
      }
      if (!enabled(settings.newValue)) {
        if (current) {
          current.valid = false
        }
        failures = 0
        pending.clear()
        scanAll = false
      } else if (!enabled(settings.oldValue)) {
        scan()
      } else if (current?.valid) {
        // The running batch read the old settings (e.g. favorite protection).
        current.valid = false
        failures = 0
        requeue(current)
      }
    })
  } catch {
    logger.warn('background_auto_remove_open_tabs_unavailable')
  }
}
