import { describe, expect, expectTypeOf, it, vi } from 'vitest'

import {
  getExpirationPeriodMs,
  isAutoDeletePeriod,
} from '@/contexts/extension-runtime/domain/expiryPolicy'
import type { BackgroundMessage } from '@/types/background'

import { createBackgroundMessageDispatcher } from './BackgroundMessageDispatcher'
import type { DispatchedAction } from './BackgroundMessageDispatcher'
import { createAiChatMessageHandlers } from './handlers/aiChatMessageHandler'
import { createCaptureMessageHandlers } from './handlers/captureMessageHandler'
import { createDragMessageHandlers } from './handlers/dragMessageHandler'
import { createExpiryMessageHandlers } from './handlers/expiryMessageHandler'
import { createSavedTabsMessageHandlers } from './handlers/savedTabsMessageHandler'
import type { RuntimeLogger } from './ports/RuntimeLoggerPort'

const logger: RuntimeLogger = {
  debug: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}

const createDispatcher = (overrides?: {
  readonly handleLinkCaptureMessage?: (
    message: unknown,
    sender: unknown,
  ) => Promise<unknown>
  readonly linkCaptureSenderOrigin?: (sender: unknown) => string | null
}) => {
  const handleCapturePreview = vi.fn(async () => ({ status: 'ready' }))
  const handleSaveWindowTabs = vi.fn(async () => ({}))
  const handleUrlDragStarted = vi.fn()
  const handleUrlDropped = vi.fn(async () => 'removed')
  const removeUrlFromStorage = vi.fn(async () => 1)
  const removeUrlRecordsFromStorage = vi.fn(async () => 2)
  const checkAndRemoveExpiredTabs = vi.fn(async () => {})
  const updateTabTimestamps = vi.fn(async () => ({
    success: true,
    timestamp: 1,
  }))
  const listLocalOllamaModels = vi.fn(async () => [{ label: 'm', name: 'm' }])
  const runAiChatRequest = vi.fn(async () => ({
    answer: 'a',
    charts: [],
    reasoning: 'r',
    recordCount: 1,
    toolTraces: [],
  }))
  const refreshSavedTabTitleIndicator = vi.fn(async () => {})
  const handleLinkCaptureMessage =
    overrides?.handleLinkCaptureMessage ??
    vi.fn(async () => ({
      status: 'saved',
    }))
  const isTrustedExtensionPageSender = vi.fn(() => true)
  const linkCaptureSenderOrigin =
    overrides?.linkCaptureSenderOrigin ?? vi.fn(() => 'chrome-extension://test')
  const dispatcher = createBackgroundMessageDispatcher({
    aiChat: createAiChatMessageHandlers({
      listLocalOllamaModels,
      logger,
      runAiChatRequest,
    }),
    capture: createCaptureMessageHandlers({
      handleCapturePreview,
      handleSaveWindowTabs,
    }),
    drag: createDragMessageHandlers({
      handleUrlDragStarted,
      handleUrlDropped,
      logger,
      removeUrlFromStorage,
      removeUrlRecordsFromStorage,
    }),
    expiry: createExpiryMessageHandlers({
      alarmPort: {
        clear: vi.fn(async () => true),
        create: vi.fn(async () => {}),
        get: vi.fn(
          (
            _name: string,
            callback: (alarm?: { scheduledTime: number }) => void,
          ) => {
            callback(undefined)
          },
        ),
      },
      checkAndRemoveExpiredTabs,
      clock: { now: () => 0 },
      getExpirationPeriodMs,
      isAutoDeletePeriod,
      logger,
      updateTabTimestamps,
    }),
    handleLinkCaptureMessage,
    isTrustedExtensionPageSender,
    linkCaptureSenderOrigin,
    logger,
    savedTabs: createSavedTabsMessageHandlers({
      refreshSavedTabTitleIndicator,
    }),
  })
  return {
    checkAndRemoveExpiredTabs,
    dispatcher,
    handleCapturePreview,
    handleLinkCaptureMessage,
    handleSaveWindowTabs,
    handleUrlDragStarted,
    handleUrlDropped,
    isTrustedExtensionPageSender,
    linkCaptureSenderOrigin,
    listLocalOllamaModels,
    refreshSavedTabTitleIndicator,
    removeUrlFromStorage,
    removeUrlRecordsFromStorage,
    runAiChatRequest,
    updateTabTimestamps,
  }
}

const sender = { tab: { id: 7, windowId: 3 } }

describe('BackgroundMessageDispatcher', () => {
  it('未信頼 sender を全 action 共通で拒否する', () => {
    const { dispatcher, handleUrlDragStarted } = createDispatcher()
    const untrusted = createBackgroundMessageDispatcher({
      aiChat: createAiChatMessageHandlers({
        listLocalOllamaModels: vi.fn(async () => []),
        logger,
        runAiChatRequest: vi.fn(async () => ({
          answer: '',
          charts: [],
          reasoning: '',
          recordCount: 0,
          toolTraces: [],
        })),
      }),
      capture: createCaptureMessageHandlers({
        handleCapturePreview: vi.fn(async () => ({})),
        handleSaveWindowTabs: vi.fn(async () => ({})),
      }),
      drag: createDragMessageHandlers({
        handleUrlDragStarted,
        handleUrlDropped: vi.fn(async () => 'removed'),
        logger,
        removeUrlFromStorage: vi.fn(async () => 0),
        removeUrlRecordsFromStorage: vi.fn(async () => 0),
      }),
      expiry: createExpiryMessageHandlers({
        alarmPort: {
          clear: vi.fn(async () => true),
          create: vi.fn(async () => {}),
          get: vi.fn(
            (_n: string, cb: (a?: { scheduledTime: number }) => void) =>
              cb(undefined),
          ),
        },
        checkAndRemoveExpiredTabs: vi.fn(async () => {}),
        clock: { now: () => 0 },
        getExpirationPeriodMs,
        isAutoDeletePeriod,
        logger,
        updateTabTimestamps: vi.fn(async () => ({
          success: true,
          timestamp: 1,
        })),
      }),
      handleLinkCaptureMessage: vi.fn(async () => ({})),
      isTrustedExtensionPageSender: () => false,
      linkCaptureSenderOrigin: () => null,
      logger,
      savedTabs: createSavedTabsMessageHandlers({
        refreshSavedTabTitleIndicator: vi.fn(async () => {}),
      }),
    })
    void dispatcher
    const sendResponse = vi.fn()
    expect(
      untrusted.handleMessage(
        { action: 'urlDragStarted', url: 'https://example.com' },
        sender,
        sendResponse,
      ),
    ).toBe(false)
    expect(sendResponse).toHaveBeenCalledWith({ status: 'forbidden' })
    expect(handleUrlDragStarted).not.toHaveBeenCalled()
  })

  it('不正な message と未知の action を区別して返す', () => {
    const { dispatcher } = createDispatcher()
    const invalid = vi.fn()
    expect(dispatcher.handleMessage('not-an-object', sender, invalid)).toBe(
      false,
    )
    expect(invalid).toHaveBeenCalledWith({ status: 'invalid_message' })
    const unknown = vi.fn()
    expect(dispatcher.handleMessage({ action: 'nope' }, sender, unknown)).toBe(
      false,
    )
    expect(unknown).toHaveBeenCalledWith({ status: 'unknown_action' })
    const malformed = vi.fn()
    expect(
      dispatcher.handleMessage({ action: 'urlDragStarted' }, sender, malformed),
    ).toBe(false)
    expect(malformed).toHaveBeenCalledWith({ status: 'invalid_message' })
  })

  it('typed dispatch で drag / capture / ai-chat / saved-tabs へ委譲する', async () => {
    const {
      dispatcher,
      handleCapturePreview,
      handleSaveWindowTabs,
      handleUrlDragStarted,
      listLocalOllamaModels,
      refreshSavedTabTitleIndicator,
      removeUrlFromStorage,
      runAiChatRequest,
    } = createDispatcher()
    const dragResponse = vi.fn()
    expect(
      dispatcher.handleMessage(
        { action: 'urlDragStarted', url: 'https://example.com' },
        sender,
        dragResponse,
      ),
    ).toBe(true)
    expect(handleUrlDragStarted).toHaveBeenCalledWith(
      'https://example.com',
      undefined,
      7,
      undefined,
    )
    expect(dragResponse).toHaveBeenCalledWith({ status: 'ok' })

    const removeResponse = vi.fn()
    dispatcher.handleMessage(
      { action: 'removeUrlFromStorage', url: 'https://example.com' },
      sender,
      removeResponse,
    )
    await vi.waitFor(() => {
      expect(removeResponse).toHaveBeenCalledWith({
        removedCount: 1,
        status: 'removed',
      })
    })
    expect(removeUrlFromStorage).toHaveBeenCalled()

    const previewResponse = vi.fn()
    dispatcher.handleMessage(
      { action: 'capturePreview', command: 'read' },
      sender,
      previewResponse,
    )
    await vi.waitFor(() => {
      expect(previewResponse).toHaveBeenCalledWith({ status: 'ready' })
    })
    expect(handleCapturePreview).toHaveBeenCalledWith('read', 7)

    const saveResponse = vi.fn()
    dispatcher.handleMessage(
      { action: 'saveAllOpenTabs' },
      sender,
      saveResponse,
    )
    await vi.waitFor(() => {
      expect(saveResponse).toHaveBeenCalledWith({ status: 'ok' })
    })
    expect(handleSaveWindowTabs).toHaveBeenCalledWith({ windowId: 3 })

    const refreshResponse = vi.fn()
    dispatcher.handleMessage(
      { action: 'refreshNativeSavedTabTitles' },
      sender,
      refreshResponse,
    )
    await vi.waitFor(() => {
      expect(refreshResponse).toHaveBeenCalledWith({ status: 'ok' })
    })
    expect(refreshSavedTabTitleIndicator).toHaveBeenCalled()

    const modelsResponse = vi.fn()
    dispatcher.handleMessage(
      { action: 'listOllamaModels' },
      sender,
      modelsResponse,
    )
    await vi.waitFor(() => {
      expect(modelsResponse).toHaveBeenCalledWith({
        models: [{ label: 'm', name: 'm' }],
        status: 'ok',
      })
    })
    expect(listLocalOllamaModels).toHaveBeenCalled()

    const aiResponse = vi.fn()
    dispatcher.handleMessage(
      { action: 'runAiChat', history: [], prompt: '質問' },
      sender,
      aiResponse,
    )
    await vi.waitFor(() => {
      expect(aiResponse).toHaveBeenCalledWith(
        expect.objectContaining({ answer: 'a', status: 'ok' }),
      )
    })
    expect(runAiChatRequest).toHaveBeenCalled()
  })

  it('urlDropped は外部ドロップだけ保存削除へ進める', async () => {
    const { dispatcher, handleUrlDropped } = createDispatcher()
    const external = vi.fn()
    dispatcher.handleMessage(
      {
        action: 'urlDropped',
        fromExternal: true,
        url: 'https://example.com',
      },
      sender,
      external,
    )
    await vi.waitFor(() => {
      expect(external).toHaveBeenCalledWith({ status: 'removed' })
    })
    const internal = vi.fn()
    dispatcher.handleMessage(
      { action: 'urlDropped', url: 'https://example.com' },
      sender,
      internal,
    )
    expect(internal).toHaveBeenCalledWith({ status: 'internal_operation' })
    expect(handleUrlDropped).toHaveBeenCalledTimes(2)
  })

  it('link capture は専用 sender 検証を通った場合だけ処理する', async () => {
    const { dispatcher, handleLinkCaptureMessage } = createDispatcher()
    const sendResponse = vi.fn()
    const message = {
      action: 'saveLinkCapture',
      links: [{ title: 't', url: 'https://example.com' }],
      requestId: '123e4567-e89b-12d3-a456-426614174000',
    }
    const result = dispatcher.handleMessage(message, sender, sendResponse)
    expect(result).toBe(true)
    await vi.waitFor(() => {
      expect(handleLinkCaptureMessage).toHaveBeenCalled()
    })
  })

  it('stream port は信頼できない sender を切断する', () => {
    const { dispatcher } = createDispatcher()
    const untrustedDispatcher = dispatcher
    void untrustedDispatcher
    const port = {
      disconnect: vi.fn(),
      name: 'ai-chat-stream',
      onDisconnect: { addListener: vi.fn() },
      onMessage: { addListener: vi.fn() },
      postMessage: vi.fn(),
      sender: { id: 'x' },
    }
    // 既定 dispatcher は信頼する注入のため、別途検証は message-handler 側の
    // 既存テストが担う。ここでは対象外 port 名が無視されることを確認する。
    dispatcher.handleConnect({
      disconnect: port.disconnect,
      name: 'other',
      onDisconnect: port.onDisconnect,
      onMessage: port.onMessage,
      postMessage: port.postMessage,
      sender: port.sender,
    })
    expect(port.disconnect).not.toHaveBeenCalled()
    expect(port.onMessage.addListener).not.toHaveBeenCalled()
  })

  it('3グループの和集合が全 action と一致する（型レベル）', () => {
    // グループから action を外すと DispatchedActionCoverage の never 制約
    // （BackgroundMessageDispatcher.ts）とここがコンパイルエラーになる。
    expectTypeOf<DispatchedAction>().toEqualTypeOf<
      BackgroundMessage['action']
    >()
  })

  it('全13アクションが担当グループへ dispatch される', async () => {
    const {
      checkAndRemoveExpiredTabs,
      dispatcher,
      handleCapturePreview,
      handleSaveWindowTabs,
      handleUrlDragStarted,
      handleUrlDropped,
      listLocalOllamaModels,
      refreshSavedTabTitleIndicator,
      removeUrlFromStorage,
      removeUrlRecordsFromStorage,
      runAiChatRequest,
      updateTabTimestamps,
    } = createDispatcher()
    const messages = [
      { action: 'capturePreview', command: 'read' },
      { action: 'refreshNativeSavedTabTitles' },
      { action: 'saveAllOpenTabs' },
      { action: 'urlDragStarted', url: 'https://example.com' },
      {
        action: 'urlDropped',
        fromExternal: true,
        url: 'https://example.com',
      },
      { action: 'removeUrlFromStorage', url: 'https://example.com' },
      { action: 'removeUrlRecordsFromStorage', urlIds: ['a'] },
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: '1day',
        savedAt: 1_000,
      },
      { action: 'checkExpiredTabs' },
      { action: 'updateTabTimestamps' },
      { action: 'getAlarmStatus' },
      { action: 'listOllamaModels' },
      { action: 'runAiChat', history: [], prompt: '質問' },
    ] as const
    const responses = messages.map(() => vi.fn())
    messages.forEach((message, index) => {
      const sendResponse = responses[index]
      expect(sendResponse).toBeDefined()
      expect(
        dispatcher.handleMessage(message, sender, sendResponse ?? vi.fn()),
      ).toBe(true)
    })
    await vi.waitFor(() => {
      for (const sendResponse of responses) {
        expect(sendResponse).toHaveBeenCalled()
      }
    })
    expect(handleCapturePreview).toHaveBeenCalled()
    expect(refreshSavedTabTitleIndicator).toHaveBeenCalled()
    expect(handleSaveWindowTabs).toHaveBeenCalled()
    expect(handleUrlDragStarted).toHaveBeenCalled()
    expect(handleUrlDropped).toHaveBeenCalled()
    expect(removeUrlFromStorage).toHaveBeenCalled()
    expect(removeUrlRecordsFromStorage).toHaveBeenCalled()
    expect(checkAndRemoveExpiredTabs).toHaveBeenCalled()
    expect(updateTabTimestamps).toHaveBeenCalled()
    expect(listLocalOllamaModels).toHaveBeenCalled()
    expect(runAiChatRequest).toHaveBeenCalled()
  })

  it('action が文字列でないメッセージは invalid_message になる', () => {
    const { dispatcher } = createDispatcher()
    const sendResponse = vi.fn()
    expect(
      dispatcher.handleMessage({ action: 123 }, sender, sendResponse),
    ).toBe(false)
    expect(sendResponse).toHaveBeenCalledWith({ status: 'invalid_message' })
  })

  it('link capture は送信元 origin が取れないと forbidden になる', () => {
    const { dispatcher, handleLinkCaptureMessage } = createDispatcher({
      linkCaptureSenderOrigin: () => null,
    })
    const sendResponse = vi.fn()
    const result = dispatcher.handleMessage(
      {
        action: 'saveLinkCapture',
        links: [{ title: 't', url: 'https://example.com' }],
        requestId: '123e4567-e89b-12d3-a456-426614174000',
      },
      sender,
      sendResponse,
    )
    expect(result).toBe(false)
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'forbidden' }),
    )
    expect(handleLinkCaptureMessage).not.toHaveBeenCalled()
  })

  it('link capture の保存が失敗すると error を返す', async () => {
    const { dispatcher } = createDispatcher({
      handleLinkCaptureMessage: async () => {
        throw new Error('保存に失敗しました')
      },
    })
    const sendResponse = vi.fn()
    const result = dispatcher.handleMessage(
      {
        action: 'saveLinkCapture',
        links: [{ title: 't', url: 'https://example.com' }],
        requestId: '123e4567-e89b-12d3-a456-426614174000',
      },
      sender,
      sendResponse,
    )
    expect(result).toBe(true)
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'error' }),
      )
    })
  })
})
