import { browser } from 'wxt/browser'

import {
  createBackgroundOpenTabsSource,
  getBackgroundSavedTabsDataPlane,
} from '@/app/composition/backgroundSavedTabsDataPlane'
import { logger } from '@/lib/logging/logger'
import { requireUserSettings } from '@/lib/storage/settings'

const BATCH_DELAY_MS = 200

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
  let running = false
  let invalidated: Set<number> | undefined
  let generation = 0

  const flush = async () => {
    const all = scanAll
    scanAll = false
    const batch = all ? new Map<number, string>() : new Map(pending)
    pending.clear()
    const version = generation
    const changed = new Set<number>()
    invalidated = changed
    const settings = await requireUserSettings()
    if (settings.autoRemoveOpenTabs !== true) {
      return
    }
    if (all) {
      for (const { id, url } of await source.query()) {
        if (url) {
          batch.set(id, url)
        }
      }
    }
    const getOpenUrls = () => {
      if (version !== generation) {
        return new Set<string>()
      }
      for (const id of changed) {
        batch.delete(id)
      }
      return new Set(batch.values())
    }
    if (getOpenUrls().size > 0) {
      await getBackgroundSavedTabsDataPlane().removeOpenUrls(getOpenUrls, {
        protectFavorite: settings.protectFavoriteFromAutoRemoval,
      })
    }
  }

  const schedule = () => {
    if (timer !== undefined || running || (!scanAll && pending.size === 0)) {
      return
    }
    timer = setTimeout(() => {
      timer = undefined
      running = true
      void flush()
        .catch(() => {
          logger.warn('background_auto_remove_open_tabs_failed')
        })
        .finally(() => {
          invalidated = undefined
          running = false
          schedule()
        })
    }, BATCH_DELAY_MS)
  }
  const scan = () => {
    scanAll = true
    schedule()
  }
  try {
    source.subscribe((change) => {
      const id = change.type === 'remove' ? change.tabId : change.tab.id
      invalidated?.add(id)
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
        generation += 1
        pending.clear()
        scanAll = false
      } else if (!enabled(settings.oldValue)) {
        scan()
      }
    })
  } catch {
    logger.warn('background_auto_remove_open_tabs_unavailable')
  }
}
