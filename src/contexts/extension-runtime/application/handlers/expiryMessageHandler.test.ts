import { describe, expect, it, vi } from 'vitest'

import type { RuntimeLogger } from '@/contexts/extension-runtime/application/ports/RuntimeLoggerPort'
import {
  getExpirationPeriodMs,
  isAutoDeletePeriod,
} from '@/contexts/extension-runtime/domain/expiryPolicy'
import type { AutoDeletePeriod } from '@/types/background'

import { createExpiryMessageHandlers } from './expiryMessageHandler'

const logger: RuntimeLogger = {
  debug: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}

const createHandlers = (overrides?: {
  readonly alarmGet?: (
    name: string,
    callback: (alarm: { scheduledTime: number } | undefined) => void,
  ) => void
  readonly getExpirationPeriodMs?: (period: AutoDeletePeriod) => number | null
}) => {
  const defaultAlarmGet = (
    _name: string,
    callback: (alarm: { scheduledTime: number } | undefined) => void,
  ): void => {
    callback({ scheduledTime: 999 })
  }
  const alarmPort = {
    clear: vi.fn(async () => true),
    create: vi.fn(async () => {}),
    get: vi.fn(overrides?.alarmGet ?? defaultAlarmGet),
  }
  const checkAndRemoveExpiredTabs = vi.fn(async () => {})
  const updateTabTimestamps = vi.fn(async () => ({
    success: true,
    timestamp: 1,
  }))
  const handlers = createExpiryMessageHandlers({
    alarmPort,
    checkAndRemoveExpiredTabs,
    clock: { now: () => 1_000 },
    getExpirationPeriodMs:
      overrides?.getExpirationPeriodMs ?? getExpirationPeriodMs,
    isAutoDeletePeriod,
    logger,
    updateTabTimestamps,
  })
  return { alarmPort, checkAndRemoveExpiredTabs, handlers, updateTabTimestamps }
}

describe('expiryMessageHandler', () => {
  it('calculateTimeRemaining は ClockPort の時刻で残り時間を返す', () => {
    const { handlers } = createHandlers()
    const sendResponse = vi.fn()
    handlers.calculateTimeRemaining(
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: '1day',
        savedAt: 1_000,
      },
      sendResponse,
    )
    expect(sendResponse).toHaveBeenCalledWith({
      expirationTime: 86_401_000,
      timeRemaining: 86_400_000,
    })
  })

  it('calculateTimeRemaining は never / 不正期間で null を返す', () => {
    const { handlers } = createHandlers()
    const sendResponse = vi.fn()
    handlers.calculateTimeRemaining(
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: 'never',
        savedAt: 10,
      },
      sendResponse,
    )
    handlers.calculateTimeRemaining(
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: 'bogus',
        savedAt: 10,
      },
      sendResponse,
    )
    expect(sendResponse).toHaveBeenNthCalledWith(1, { timeRemaining: null })
    expect(sendResponse).toHaveBeenNthCalledWith(2, { timeRemaining: null })
  })

  it('getAlarmStatus は AlarmPort 経由で状態を返す', () => {
    const { alarmPort, handlers } = createHandlers()
    const sendResponse = vi.fn()
    handlers.getAlarmStatus(sendResponse)
    expect(alarmPort.get).toHaveBeenCalledWith(
      'checkExpiredTabs',
      expect.any(Function),
    )
    expect(sendResponse).toHaveBeenCalledWith({
      exists: true,
      scheduledTime: 999,
    })
  })

  it('checkExpiredTabs は updateTimestamps 指定時に更新後チェックする', async () => {
    const { checkAndRemoveExpiredTabs, handlers, updateTabTimestamps } =
      createHandlers()
    const sendResponse = vi.fn()
    handlers.checkExpiredTabs(
      { action: 'checkExpiredTabs', period: '1day', updateTimestamps: true },
      sendResponse,
    )
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        status: 'completed',
        success: true,
      })
    })
    expect(updateTabTimestamps).toHaveBeenCalledWith('1day')
    expect(checkAndRemoveExpiredTabs).toHaveBeenCalledWith({
      afterCurrent: true,
    })
  })

  it('checkExpiredTabs は失敗を error へ写像する', async () => {
    const { checkAndRemoveExpiredTabs, handlers } = createHandlers()
    checkAndRemoveExpiredTabs.mockRejectedValueOnce(new Error('boom'))
    const sendResponse = vi.fn()
    handlers.checkExpiredTabs({ action: 'checkExpiredTabs' }, sendResponse)
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        error: 'Error: boom',
        status: 'error',
      })
    })
  })

  it('calculateTimeRemaining は文字列の throw を error に含める', () => {
    const { handlers } = createHandlers({
      getExpirationPeriodMs: () => {
        // oxlint-disable-next-line eslint/no-throw-literal, typescript/only-throw-error -- 非 Error の throw を文字列化する分岐の検証が目的
        throw '期限の計算に失敗しました'
      },
    })
    const sendResponse = vi.fn()
    handlers.calculateTimeRemaining(
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: '1day',
        savedAt: 1_000,
      },
      sendResponse,
    )
    expect(sendResponse).toHaveBeenCalledWith({
      error: '期限の計算に失敗しました',
      timeRemaining: null,
    })
  })

  it('calculateTimeRemaining は文字列化できない throw では error を付けない', () => {
    const { handlers } = createHandlers({
      getExpirationPeriodMs: () => {
        // oxlint-disable-next-line eslint/no-throw-literal, typescript/only-throw-error -- 文字列化できない throw の分岐の検証が目的
        throw { toString: () => 42 }
      },
    })
    const sendResponse = vi.fn()
    handlers.calculateTimeRemaining(
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: '1day',
        savedAt: 1_000,
      },
      sendResponse,
    )
    expect(sendResponse).toHaveBeenCalledWith({ timeRemaining: null })
  })

  it('calculateTimeRemaining は toString を持たない throw では error を付けない', () => {
    const { handlers } = createHandlers({
      getExpirationPeriodMs: () => {
        throw Object.create(null)
      },
    })
    const sendResponse = vi.fn()
    handlers.calculateTimeRemaining(
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: '1day',
        savedAt: 1_000,
      },
      sendResponse,
    )
    expect(sendResponse).toHaveBeenCalledWith({ timeRemaining: null })
  })

  it('getAlarmStatus は AlarmPort の throw を error ログと exists:false へ写像する', () => {
    const { handlers } = createHandlers({
      alarmGet: () => {
        throw new Error('alarm failure')
      },
    })
    const sendResponse = vi.fn()
    handlers.getAlarmStatus(sendResponse)
    expect(sendResponse).toHaveBeenCalledWith({ exists: false })
    expect(logger.error).toHaveBeenCalledWith(
      'background_alarm_status_failed',
      expect.any(Error),
    )
  })

  it('updateTabTimestamps は成功時に後続チェックを起動する', async () => {
    const { checkAndRemoveExpiredTabs, handlers } = createHandlers()
    const sendResponse = vi.fn()
    handlers.updateTabTimestamps(
      { action: 'updateTabTimestamps' },
      sendResponse,
    )
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        result: { success: true, timestamp: 1 },
        status: 'completed',
      })
    })
    expect(checkAndRemoveExpiredTabs).toHaveBeenCalledWith({
      afterCurrent: true,
    })
  })
})
