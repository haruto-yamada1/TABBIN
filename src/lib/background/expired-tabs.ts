/**
 * 期限切れタブ管理モジュール
 */

import { getBackgroundSavedTabsDataPlane } from '@/app/composition/backgroundSavedTabsDataPlane'
import {
  isAutoDeletePeriod,
  resolveExpirationCutoff,
} from '@/contexts/extension-runtime/public-api'
import { logger } from '@/lib/logging/logger'

import { requireOperationalUserSettings } from './settings-policy'

export {
  getExpirationPeriodMs,
  isAutoDeletePeriod,
} from '@/contexts/extension-runtime/public-api'

const SECOND_MS = 1000
const THIRTY_SECONDS_TEST_OFFSET = 40
const ONE_MINUTE_TEST_OFFSET = 70

const scanExpiredTabs = async (): Promise<void> => {
  try {
    logger.debug('background_expired_tabs_check_started')
    const settings = await requireOperationalUserSettings()
    const autoDeletePeriod = settings.autoDeletePeriod ?? 'never'
    if (autoDeletePeriod === 'never') {
      logger.debug('background_expired_tabs_auto_delete_disabled')
      return
    }
    if (!isAutoDeletePeriod(autoDeletePeriod)) {
      logger.warn('background_expired_tabs_auto_delete_period_invalid')
      return
    }
    const currentTime = Date.now()
    const cutoff =
      resolveExpirationCutoff(autoDeletePeriod, currentTime) ?? currentTime
    const result = await getBackgroundSavedTabsDataPlane().removeExpiredUrls(
      cutoff,
      currentTime,
      {
        isPolicyCurrent: async () => {
          const latest = await requireOperationalUserSettings()
          return (
            latest.autoDeletePeriod === settings.autoDeletePeriod &&
            latest.protectFavoriteFromAutoRemoval ===
              settings.protectFavoriteFromAutoRemoval
          )
        },
        protectFavoriteFromAutoRemoval: settings.protectFavoriteFromAutoRemoval,
      },
    )
    if (result.sourceCount === 0) {
      logger.debug('background_expired_tabs_source_empty')
      return
    }
    logger.debug('background_expired_tabs_scan_started', {
      recordCount: result.sourceCount,
    })
    if (result.removedCount > 0) {
      logger.info('background_expired_tabs_removed', {
        recordCount: result.removedCount,
      })
    } else {
      logger.debug('background_expired_tabs_removal_not_required')
    }
  } catch (error: unknown) {
    logger.error('background_expired_tabs_check_failed', error)
  }
}

let checkInFlight: Promise<void> | undefined

export const checkAndRemoveExpiredTabs = async ({
  afterCurrent = false,
}: { readonly afterCurrent?: boolean } = {}): Promise<void> => {
  if (afterCurrent) {
    await checkInFlight
  }
  checkInFlight ??= scanExpiredTabs().finally(() => {
    checkInFlight = undefined
  })
  return checkInFlight
}

export const updateTabTimestamps = async (
  period?: string,
): Promise<{ readonly success: boolean; readonly timestamp: number }> => {
  try {
    await requireOperationalUserSettings()
    logger.debug('background_tab_timestamp_update_started')
    const now = Date.now()
    let timestamp = now
    if (period === '30sec') {
      timestamp = now - THIRTY_SECONDS_TEST_OFFSET * SECOND_MS
    } else if (period === '1min') {
      timestamp = now - ONE_MINUTE_TEST_OFFSET * SECOND_MS
    }
    const result =
      await getBackgroundSavedTabsDataPlane().updateTabTimestamps(timestamp)
    if (!result.success) {
      logger.debug('background_tab_timestamp_update_source_empty')
      return { success: false, timestamp: 0 }
    }
    logger.info('background_tab_timestamp_update_completed')
    return { success: true, timestamp }
  } catch (error) {
    logger.error('background_tab_timestamp_update_failed', error)
    throw error
  }
}
