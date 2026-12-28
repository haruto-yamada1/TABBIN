import { describe, expect, it, vi } from 'vitest'

import { createChromeAlarmPort } from './ChromeAlarmPort'
import { createChromeMessagingPort } from './ChromeMessagingPort'
import { createChromeNotificationPort } from './ChromeNotificationPort'
import { createSystemClockPort } from './SystemClockPort'

const installChrome = () => {
  const alarmGet = vi.fn(
    (
      _name: string,
      callback: (alarm: { scheduledTime: number } | undefined) => void,
    ) => {
      callback({ scheduledTime: 123 })
    },
  )
  const alarmCreate = vi.fn(
    (_name: string, _info: unknown, callback?: () => void) => {
      callback?.()
    },
  )
  const alarmClear = vi.fn(
    (_name: string, callback?: (cleared: boolean) => void) => {
      callback?.(true)
    },
  )
  const notificationCreate = vi.fn(async () => 'notification-id')
  const onMessageAddListener = vi.fn()
  const portListeners: ((port: unknown) => void)[] = []
  ;(globalThis as { chrome?: unknown }).chrome = {
    alarms: { clear: alarmClear, create: alarmCreate, get: alarmGet },
    notifications: { create: notificationCreate },
    runtime: {
      getURL: (path: string) => `chrome-extension://test/${path}`,
      id: 'test-runtime-id',
      onConnect: {
        addListener: (listener: (port: unknown) => void) => {
          portListeners.push(listener)
        },
      },
      onMessage: { addListener: onMessageAddListener },
    },
  }
  return {
    alarmClear,
    alarmCreate,
    alarmGet,
    notificationCreate,
    onMessageAddListener,
    portListeners,
  }
}

describe('ChromeAlarmPort', () => {
  it('get は scheduledTime だけの DTO を返す', () => {
    const harness = installChrome()
    const port = createChromeAlarmPort()
    const callback = vi.fn()
    port.get('checkExpiredTabs', callback)
    expect(harness.alarmGet).toHaveBeenCalledWith(
      'checkExpiredTabs',
      expect.any(Function),
    )
    expect(callback).toHaveBeenCalledWith({ scheduledTime: 123 })
  })

  it('create は period と delay を Chrome 形式へ変換する', async () => {
    const harness = installChrome()
    const port = createChromeAlarmPort()
    await port.create('periodic', { periodInMinutes: 30 })
    await port.create('delayed', { delayInMinutes: 5, periodInMinutes: 10 })
    await port.create('once', { delayInMinutes: 5 })
    expect(harness.alarmCreate).toHaveBeenCalledTimes(3)
    expect(harness.alarmCreate.mock.calls[0]?.[1]).toEqual({
      periodInMinutes: 30,
    })
    expect(harness.alarmCreate.mock.calls[1]?.[1]).toEqual({
      delayInMinutes: 5,
      periodInMinutes: 10,
    })
    expect(harness.alarmCreate.mock.calls[2]?.[1]).toEqual({
      delayInMinutes: 5,
    })
  })

  it('clear は結果をそのまま返す', async () => {
    installChrome()
    const port = createChromeAlarmPort()
    await expect(port.clear('periodic')).resolves.toBe(true)
  })
})

describe('ChromeNotificationPort', () => {
  it('show はアイコン付き basic 通知を作る', async () => {
    const harness = installChrome()
    const port = createChromeNotificationPort()
    await port.show({ message: '本文', title: '題名' })
    expect(harness.notificationCreate).toHaveBeenCalledWith({
      iconUrl: 'chrome-extension://test/icon/128.png',
      message: '本文',
      title: '題名',
      type: 'basic',
    })
  })

  it('show は通知失敗でも reject しない', async () => {
    const harness = installChrome()
    harness.notificationCreate.mockRejectedValueOnce(new Error('denied'))
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const port = createChromeNotificationPort()
    await expect(
      port.show({ message: '本文', title: '題名' }),
    ).resolves.toBeUndefined()
    expect(errorSpy).toHaveBeenCalledWith('通知表示エラー:', expect.any(Error))
    errorSpy.mockRestore()
    logSpy.mockRestore()
  })
})

describe('ChromeMessagingPort', () => {
  it('onMessage と onConnect を登録し Port を最小 DTO へ変換する', () => {
    const harness = installChrome()
    const port = createChromeMessagingPort()
    expect(port.runtimeId).toBe('test-runtime-id')
    const messageListener = vi.fn(() => true)
    port.onMessageAddListener(messageListener)
    expect(harness.onMessageAddListener).toHaveBeenCalledOnce()
    const connectListener = vi.fn()
    port.onConnectAddListener(connectListener)
    const postMessage = vi.fn()
    const onMessageAdd = vi.fn()
    const onDisconnectAdd = vi.fn()
    const rawPort = {
      disconnect: vi.fn(),
      name: 'ai-chat-stream',
      onDisconnect: { addListener: onDisconnectAdd },
      onMessage: { addListener: onMessageAdd },
      postMessage,
      sender: { id: 'test-runtime-id' },
    }
    harness.portListeners[0]?.(rawPort)
    expect(connectListener).toHaveBeenCalledOnce()
    const streamPort = connectListener.mock.calls[0]?.[0] as {
      name: string
      postMessage: (message: unknown) => void
      sender: unknown
    }
    expect(streamPort.name).toBe('ai-chat-stream')
    expect(streamPort.sender).toEqual({ id: 'test-runtime-id' })
    // RuntimeStreamPort の postMessage は Chrome Port の DTO であり、
    // Web の Window.postMessage ではないため targetOrigin は不要。
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Chrome Port の DTO で Window.postMessage ではない
    streamPort.postMessage({ type: 'complete' })
    expect(postMessage).toHaveBeenCalledWith({ type: 'complete' })
  })

  it('onConnect が無い環境では登録をスキップする', () => {
    installChrome()
    ;(globalThis as { chrome: { runtime: object } }).chrome.runtime = {
      id: 'x',
      onMessage: { addListener: vi.fn() },
    }
    const port = createChromeMessagingPort()
    expect(() => {
      port.onConnectAddListener(vi.fn())
    }).not.toThrow()
  })
})

describe('SystemClockPort', () => {
  it('now は現在時刻を返す', () => {
    const port = createSystemClockPort()
    const before = Date.now()
    const now = port.now()
    expect(now).toBeGreaterThanOrEqual(before)
    expect(now).toBeLessThanOrEqual(Date.now())
  })
})
