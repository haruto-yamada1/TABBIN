import type { RuntimeLogger } from '@/contexts/extension-runtime/application/ports/RuntimeLoggerPort'
import type {
  AlarmPort,
  ClockPort,
} from '@/contexts/extension-runtime/application/ports/RuntimePorts'
/**
 * Expiry / Alarm 用途の message handler。
 * 期間判定は domain の expiryPolicy、アラーム参照は AlarmPort、現在時刻は
 * ClockPort 経由とし、Chrome API と実時計へ直接依存しない。
 */
import type {
  AlarmStatusResponse,
  AutoDeletePeriod,
  BackgroundMessage,
  StatusResponse,
  TimeRemainingResponse,
} from '@/types/background'

/** Expiry handler の依存。保存済みタブの期限処理本体は wiring 側が注入する。 */
export type ExpiryMessageHandlerDeps = {
  readonly alarmPort: AlarmPort
  readonly checkAndRemoveExpiredTabs: (options?: {
    afterCurrent?: boolean
  }) => Promise<void>
  readonly clock: ClockPort
  readonly getExpirationPeriodMs: (period: AutoDeletePeriod) => number | null
  readonly isAutoDeletePeriod: (period: string) => period is AutoDeletePeriod
  readonly logger: RuntimeLogger
  readonly updateTabTimestamps: (
    period?: string,
  ) => Promise<{ readonly success: boolean; readonly timestamp: number }>
}

/** Expiry / Alarm 用途の handler 集合。 */
export type ExpiryMessageHandlers = {
  readonly calculateTimeRemaining: (
    message: Extract<BackgroundMessage, { action: 'calculateTimeRemaining' }>,
    sendResponse: (response: TimeRemainingResponse) => void,
  ) => void
  readonly checkExpiredTabs: (
    message: Extract<BackgroundMessage, { action: 'checkExpiredTabs' }>,
    sendResponse: (response: StatusResponse) => void,
  ) => void
  readonly getAlarmStatus: (
    sendResponse: (response: AlarmStatusResponse) => void,
  ) => void
  readonly updateTabTimestamps: (
    message: Extract<BackgroundMessage, { action: 'updateTabTimestamps' }>,
    sendResponse: (response: StatusResponse) => void,
  ) => void
}

const stringifyThrownValue = (value: unknown): string | undefined => {
  if (value === null || value === undefined) {
    return undefined
  }
  if (typeof value === 'string') {
    return value
  }
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint' ||
    typeof value === 'symbol'
  ) {
    return String(value)
  }
  try {
    const toStringMethod: unknown = Reflect.get(value, 'toString')
    if (typeof toStringMethod !== 'function') {
      return undefined
    }
    const result: unknown = Reflect.apply(toStringMethod, value, [])
    return typeof result === 'string' ? result : undefined
  } catch {
    // Untrusted thrown values may be Proxies or reject primitive coercion.
    return undefined
  }
}

/** Expiry handler を依存注入で生成する。 */
export const createExpiryMessageHandlers = (
  deps: ExpiryMessageHandlerDeps,
): ExpiryMessageHandlers => ({
  calculateTimeRemaining: (message, sendResponse) => {
    const { savedAt, autoDeletePeriod } = message
    if (!autoDeletePeriod || autoDeletePeriod === 'never' || !savedAt) {
      sendResponse({ timeRemaining: null })
      return
    }
    if (!deps.isAutoDeletePeriod(autoDeletePeriod)) {
      sendResponse({ timeRemaining: null })
      return
    }
    try {
      const expirationMs = deps.getExpirationPeriodMs(autoDeletePeriod)
      if (expirationMs === null || expirationMs === 0) {
        sendResponse({ timeRemaining: null })
        return
      }
      const expirationTime = savedAt + expirationMs
      sendResponse({
        expirationTime,
        timeRemaining: expirationTime - deps.clock.now(),
      })
    } catch (error) {
      deps.logger.error('background_time_remaining_calculation_failed', error)
      const errorMessage = stringifyThrownValue(error)
      sendResponse({
        timeRemaining: null,
        ...(errorMessage !== undefined ? { error: errorMessage } : {}),
      })
    }
  },
  checkExpiredTabs: (message, sendResponse) => {
    deps.logger.info('background_expired_tabs_check_requested', {
      action: 'checkExpiredTabs',
    })
    if (message.updateTimestamps === true) {
      deps.logger.debug('background_tab_timestamp_update_started')
      deps
        .updateTabTimestamps(message.period)
        .then(() => {
          deps.logger.debug('background_tab_timestamp_update_completed')
          // A check already in progress may have read the prior timestamps.
          deps
            .checkAndRemoveExpiredTabs({ afterCurrent: true })
            .then(() => {
              deps.logger.debug('background_expired_tabs_check_completed')
              sendResponse({ status: 'completed', success: true })
            })
            .catch((error: unknown) => {
              deps.logger.error('background_expired_tabs_check_failed', error)
              sendResponse({ error: String(error), status: 'error' })
            })
        })
        .catch((error: unknown) => {
          deps.logger.error('background_tab_timestamp_update_failed', error)
          sendResponse({ error: String(error), status: 'error' })
        })
    } else {
      deps
        .checkAndRemoveExpiredTabs({
          afterCurrent: message.forceReload === true,
        })
        .then(() => {
          deps.logger.debug('background_expired_tabs_check_completed')
          sendResponse({ status: 'completed' })
        })
        .catch((error: unknown) => {
          deps.logger.error('background_expired_tabs_check_failed', error)
          sendResponse({ error: String(error), status: 'error' })
        })
    }
  },
  getAlarmStatus: (sendResponse) => {
    try {
      deps.alarmPort.get('checkExpiredTabs', (alarm) => {
        deps.logger.debug('background_alarm_status_loaded', {
          action: 'getAlarmStatus',
        })
        sendResponse(
          alarm
            ? { exists: true, scheduledTime: alarm.scheduledTime }
            : { exists: false },
        )
      })
    } catch (error) {
      deps.logger.error('background_alarm_status_failed', error)
      sendResponse({ exists: false })
    }
  },
  updateTabTimestamps: (message, sendResponse) => {
    deps.logger.debug('background_tab_timestamp_force_update_started')
    deps
      .updateTabTimestamps(message.period)
      .then((result) => {
        if (result.success) {
          void deps.checkAndRemoveExpiredTabs({ afterCurrent: true })
        }
        sendResponse({ result, status: 'completed' })
      })
      .catch((error: unknown) => {
        deps.logger.error('background_tab_timestamp_force_update_failed', error)
        sendResponse({ error: String(error), status: 'error' })
      })
  },
})
