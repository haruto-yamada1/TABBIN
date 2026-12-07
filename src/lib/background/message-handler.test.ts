import { beforeEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/logging/logger'
import { backgroundMessageSchema } from '@/types/background'

const mocked = vi.hoisted(() => ({
  checkAndRemoveExpiredTabs: vi.fn(),
  getAlarm: vi.fn(),
  getExpirationPeriodMs: vi.fn(),
  handleCapturePreview: vi.fn(),
  handleSaveWindowTabs: vi.fn(),
  handleUrlDragStarted: vi.fn(),
  handleUrlDropped: vi.fn(),
  isAutoDeletePeriod: vi.fn(),
  listLocalOllamaModels: vi.fn(),
  removeUrlRecordsFromStorage: vi.fn(),
  removeUrlFromStorage: vi.fn(),
  refreshSavedTabTitleIndicator: vi.fn(),
  runAiChatRequest: vi.fn(),
  updateTabTimestamps: vi.fn(),
}))

vi.mock('./expired-tabs', () => ({
  checkAndRemoveExpiredTabs: mocked.checkAndRemoveExpiredTabs,
  getExpirationPeriodMs: mocked.getExpirationPeriodMs,
  isAutoDeletePeriod: mocked.isAutoDeletePeriod,
  updateTabTimestamps: mocked.updateTabTimestamps,
}))

vi.mock('./url-storage', () => ({
  handleUrlDragStarted: mocked.handleUrlDragStarted,
  handleUrlDropped: mocked.handleUrlDropped,
  removeUrlRecordsFromStorage: mocked.removeUrlRecordsFromStorage,
  removeUrlFromStorage: mocked.removeUrlFromStorage,
}))

vi.mock('./ai-chat', () => ({
  listLocalOllamaModels: mocked.listLocalOllamaModels,
  runAiChatRequest: mocked.runAiChatRequest,
}))

vi.mock('./extension-actions', () => ({
  handleCapturePreview: mocked.handleCapturePreview,
  handleSaveWindowTabs: mocked.handleSaveWindowTabs,
}))

vi.mock('./saved-tab-title-indicator', () => ({
  refreshSavedTabTitleIndicator: mocked.refreshSavedTabTitleIndicator,
}))

import { setupMessageListener } from './message-handler'

type ChromeMessageListener = (
  message: unknown,
  sender: unknown,
  sendResponse: (response: unknown) => void,
) => boolean

type ChromePortListener = (port: chrome.runtime.Port) => void

const trustedSender: chrome.runtime.MessageSender = {
  id: 'test-extension-id',
  url: 'chrome-extension://test-extension-id/app.html',
}

const rejectedSenders = [
  undefined,
  null,
  {},
  { id: 'test-extension-id' },
  { url: trustedSender.url },
  { ...trustedSender, id: 'foreign-extension-id' },
  { ...trustedSender, url: 'https://example.com/app.html' },
  { ...trustedSender, url: 'chrome-extension://foreign/app.html' },
  { ...trustedSender, url: 'chrome-extension://test-extension-id/frame.html' },
  { ...trustedSender, origin: 'https://example.com' },
  { ...trustedSender, frameId: 1 },
  { ...trustedSender, tab: { incognito: true } },
]

describe('setupMessageListener', () => {
  const setupListener = () => {
    let listener: ChromeMessageListener | undefined
    let portListener: ChromePortListener | undefined

    ;(
      globalThis as typeof globalThis & {
        chrome?: typeof chrome
      }
    ).chrome = {
      alarms: {
        get: vi.fn((_name, callback) => callback?.(null)),
      },
      runtime: {
        getURL: (path: string) =>
          `chrome-extension://test-extension-id/${path}`,
        id: 'test-extension-id',
        onConnect: {
          addListener: vi.fn((callback) => {
            portListener = callback
          }),
        },
        onMessage: {
          addListener: vi.fn((callback) => {
            listener = callback
          }),
        },
      },
      storage: {
        local: {
          get: vi.fn((_keys, callback) => callback?.({ userSettings: {} })),
        },
      },
    } as unknown as typeof chrome

    setupMessageListener()

    if (!listener) {
      throw new Error('listener not registered')
    }

    if (!portListener) {
      throw new Error('port listener not registered')
    }

    return {
      listener,
      portListener,
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('validates bounded capture input from a top-frame content script without admitting privileged messages', () => {
    const { listener } = setupListener()
    const sender = {
      id: 'test-extension-id',
      frameId: 0,
      url: 'https://example.com/',
      tab: { id: 7, url: 'https://example.com/', incognito: false },
    }
    const sendResponse = vi.fn()
    expect(
      listener(
        {
          action: 'saveLinkCapture',
          requestId: 'capture',
          links: 'not-an-array',
        },
        sender,
        sendResponse,
      ),
    ).toBe(false)
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'invalid_message' }),
    )
    sendResponse.mockClear()
    expect(
      listener(
        { action: 'removeUrlFromStorage', url: 'https://example.com/' },
        sender,
        sendResponse,
      ),
    ).toBe(false)
    expect(sendResponse).toHaveBeenCalledWith({ status: 'forbidden' })
  })

  it.each(rejectedSenders)(
    'rejects every privileged message from an untrusted sender: %j',
    (sender) => {
      const { listener } = setupListener()
      mocked.handleUrlDropped.mockResolvedValue('removed')
      mocked.removeUrlFromStorage.mockResolvedValue(1)
      mocked.removeUrlRecordsFromStorage.mockResolvedValue(1)
      mocked.checkAndRemoveExpiredTabs.mockResolvedValue(undefined)
      mocked.updateTabTimestamps.mockResolvedValue(undefined)
      mocked.listLocalOllamaModels.mockResolvedValue([])
      mocked.runAiChatRequest.mockResolvedValue({ answer: '', recordCount: 0 })

      const messages = [
        { action: 'urlDragStarted', url: 'https://example.com' },
        {
          action: 'urlDropped',
          url: 'https://example.com',
          fromExternal: true,
        },
        { action: 'removeUrlFromStorage', url: 'https://example.com' },
        { action: 'removeUrlRecordsFromStorage', urlIds: ['record'] },
        {
          action: 'calculateTimeRemaining',
          autoDeletePeriod: '1day',
          savedAt: 1,
        },
        { action: 'checkExpiredTabs' },
        { action: 'updateTabTimestamps' },
        { action: 'getAlarmStatus' },
        { action: 'listOllamaModels' },
        { action: 'runAiChat', history: [], prompt: 'private saved data' },
        { action: 'refreshNativeSavedTabTitles' },
        { action: 'saveAllOpenTabs' },
      ]

      for (const message of messages) {
        const sendResponse = vi.fn()
        expect(listener(message, sender, sendResponse)).toBe(false)
        expect(sendResponse).toHaveBeenCalledWith({ status: 'forbidden' })
      }

      expect(mocked.refreshSavedTabTitleIndicator).not.toHaveBeenCalled()
      expect(mocked.handleUrlDragStarted).not.toHaveBeenCalled()
      expect(mocked.handleUrlDropped).not.toHaveBeenCalled()
      expect(mocked.removeUrlFromStorage).not.toHaveBeenCalled()
      expect(mocked.removeUrlRecordsFromStorage).not.toHaveBeenCalled()
      expect(mocked.getExpirationPeriodMs).not.toHaveBeenCalled()
      expect(mocked.checkAndRemoveExpiredTabs).not.toHaveBeenCalled()
      expect(mocked.updateTabTimestamps).not.toHaveBeenCalled()
      expect(chrome.alarms.get).not.toHaveBeenCalled()
      expect(mocked.listLocalOllamaModels).not.toHaveBeenCalled()
      expect(mocked.runAiChatRequest).not.toHaveBeenCalled()
      expect(mocked.handleSaveWindowTabs).not.toHaveBeenCalled()
    },
  )

  it.each(rejectedSenders)(
    'disconnects untrusted streaming ports before registering a handler: %j',
    (sender) => {
      const { portListener } = setupListener()
      const port = {
        disconnect: vi.fn(),
        name: 'ai-chat-stream',
        onDisconnect: { addListener: vi.fn() },
        onMessage: { addListener: vi.fn() },
        postMessage: vi.fn(),
        sender,
      } as unknown as chrome.runtime.Port

      portListener(port)

      expect(port.disconnect).toHaveBeenCalledOnce()
      expect(port.onMessage.addListener).not.toHaveBeenCalled()
      expect(port.onDisconnect.addListener).not.toHaveBeenCalled()
      expect(port.postMessage).not.toHaveBeenCalled()
      expect(mocked.runAiChatRequest).not.toHaveBeenCalled()
    },
  )

  it('restricts capture preview requests to the dedicated extension page', async () => {
    const { listener } = setupListener()
    const sendResponse = vi.fn()
    const request = { action: 'capturePreview', command: 'saveAndClose' }
    const previewSender = {
      ...trustedSender,
      url: 'chrome-extension://test-extension-id/capture-preview.html',
      tab: { id: 42 },
    }

    expect(listener(request, trustedSender, sendResponse)).toBe(false)
    expect(sendResponse).toHaveBeenLastCalledWith({ status: 'forbidden' })
    expect(
      listener({ ...request, tabIds: [1] }, previewSender, sendResponse),
    ).toBe(false)
    expect(sendResponse).toHaveBeenLastCalledWith({ status: 'invalid_message' })
    expect(
      listener({ action: 'saveAllOpenTabs' }, previewSender, sendResponse),
    ).toBe(false)
    expect(mocked.handleCapturePreview).not.toHaveBeenCalled()

    mocked.handleCapturePreview.mockResolvedValue({ status: 'unavailable' })
    expect(listener(request, previewSender, sendResponse)).toBe(true)
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenLastCalledWith({ status: 'unavailable' })
    })
    expect(mocked.handleCapturePreview).toHaveBeenCalledExactlyOnceWith(
      'saveAndClose',
      42,
    )
  })

  it('accepts only the no-payload title refresh action', () => {
    expect(
      backgroundMessageSchema.safeParse({
        action: 'refreshNativeSavedTabTitles',
      }).success,
    ).toBe(true)
    expect(
      backgroundMessageSchema.safeParse({
        action: 'refreshNativeSavedTabTitles',
        url: 'https://private.example',
      }).success,
    ).toBe(false)
  })

  it('rejects title refresh messages carrying extra payload without refreshing', () => {
    const { listener } = setupListener()
    const sendResponse = vi.fn()
    expect(
      listener(
        {
          action: 'refreshNativeSavedTabTitles',
          url: 'https://private.example',
        },
        trustedSender,
        sendResponse,
      ),
    ).toBe(false)
    expect(sendResponse).toHaveBeenCalledWith({ status: 'invalid_message' })
    expect(mocked.refreshSavedTabTitleIndicator).not.toHaveBeenCalled()
  })

  it('waits for title refresh before replying with success', async () => {
    const { listener } = setupListener()
    let finish: (() => void) | undefined
    mocked.refreshSavedTabTitleIndicator.mockImplementationOnce(
      async () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    const sendResponse = vi.fn()
    expect(
      listener(
        { action: 'refreshNativeSavedTabTitles' },
        trustedSender,
        sendResponse,
      ),
    ).toBe(true)
    expect(mocked.refreshSavedTabTitleIndicator).toHaveBeenCalledOnce()
    expect(sendResponse).not.toHaveBeenCalled()
    finish?.()
    await vi.waitFor(() =>
      expect(sendResponse).toHaveBeenCalledWith({ status: 'ok' }),
    )
  })

  it('returns a fixed error when title refresh fails', async () => {
    const { listener } = setupListener()
    mocked.refreshSavedTabTitleIndicator.mockRejectedValueOnce(
      new Error('private saved URL'),
    )
    const sendResponse = vi.fn()
    expect(
      listener(
        { action: 'refreshNativeSavedTabTitles' },
        trustedSender,
        sendResponse,
      ),
    ).toBe(true)
    await vi.waitFor(() =>
      expect(sendResponse).toHaveBeenCalledWith({ status: 'error' }),
    )
  })

  it('listOllamaModels を受けたらモデル一覧を返す', async () => {
    const { listener } = setupListener()
    mocked.listLocalOllamaModels.mockResolvedValue([
      {
        label: 'llama3.2 (8B)',
        name: 'llama3.2',
      },
    ])

    const sendResponse = vi.fn()
    const shouldKeepChannel = listener(
      {
        action: 'listOllamaModels',
      },
      trustedSender,
      sendResponse,
    )

    expect(shouldKeepChannel).toBe(true)
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        models: [
          {
            label: 'llama3.2 (8B)',
            name: 'llama3.2',
          },
        ],
        status: 'ok',
      })
    })
  })

  it('accepts only the no-payload saveAllOpenTabs action', () => {
    expect(
      backgroundMessageSchema.safeParse({
        action: 'saveAllOpenTabs',
      }).success,
    ).toBe(true)
    expect(
      backgroundMessageSchema.safeParse({
        action: 'saveAllOpenTabs',
        url: 'https://private.example',
      }).success,
    ).toBe(false)
  })

  it('saveAllOpenTabs を受けたら既存のウィンドウ保存フローを実行して ok を返す', async () => {
    const { listener } = setupListener()
    mocked.handleSaveWindowTabs.mockResolvedValue([])

    const sendResponse = vi.fn()
    const shouldKeepChannel = listener(
      { action: 'saveAllOpenTabs' },
      trustedSender,
      sendResponse,
    )

    expect(shouldKeepChannel).toBe(true)
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({ status: 'ok' })
    })
    expect(mocked.handleSaveWindowTabs).toHaveBeenCalledTimes(1)
  })

  it('saveAllOpenTabs の保存が失敗したら error を返す', async () => {
    const { listener } = setupListener()
    mocked.handleSaveWindowTabs.mockRejectedValue(new Error('capture failed'))

    const sendResponse = vi.fn()
    expect(
      listener({ action: 'saveAllOpenTabs' }, trustedSender, sendResponse),
    ).toBe(true)
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({ status: 'error' })
    })
  })

  it('runAiChat を受けたら回答 payload を返す', async () => {
    const { listener } = setupListener()
    mocked.runAiChatRequest.mockResolvedValue({
      answer: 'assistant answer',
      charts: [
        {
          data: [{ count: 4, label: 'Frontend' }],
          series: [
            {
              colorToken: 'chart-1',
              dataKey: 'count',
              label: '保存数',
            },
          ],
          title: 'よく保存しているカテゴリ',
          type: 'pie',
        },
      ],
      recordCount: 4,
      reasoning: '- 使用ツール: 保存済み URL 一覧',
      toolTraces: [
        {
          input: {
            page: 1,
            pageSize: 10,
            sortDirection: 'desc',
          },
          output: [
            {
              url: 'https://example.com',
            },
          ],
          state: 'output-available',
          title: '保存済み URL 一覧',
          toolCallId: 'call-1',
          toolName: 'listSavedUrls',
          type: 'dynamic-tool',
        },
      ],
    })

    const sendResponse = vi.fn()
    const shouldKeepChannel = listener(
      {
        action: 'runAiChat',
        history: [],
        prompt: 'test',
      },
      trustedSender,
      sendResponse,
    )

    expect(shouldKeepChannel).toBe(true)
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        answer: 'assistant answer',
        charts: [
          {
            data: [{ count: 4, label: 'Frontend' }],
            series: [
              {
                colorToken: 'chart-1',
                dataKey: 'count',
                label: '保存数',
              },
            ],
            title: 'よく保存しているカテゴリ',
            type: 'pie',
          },
        ],
        recordCount: 4,
        reasoning: '- 使用ツール: 保存済み URL 一覧',
        status: 'ok',
        toolTraces: [
          {
            input: {
              page: 1,
              pageSize: 10,
              sortDirection: 'desc',
            },
            output: [
              {
                url: 'https://example.com',
              },
            ],
            state: 'output-available',
            title: '保存済み URL 一覧',
            toolCallId: 'call-1',
            toolName: 'listSavedUrls',
            type: 'dynamic-tool',
          },
        ],
      })
    })
  })

  it('runAiChat は履歴の添付ファイルをそのまま渡す', async () => {
    const { listener } = setupListener()
    mocked.runAiChatRequest.mockResolvedValue({
      answer: 'assistant answer',
      charts: [],
      recordCount: 0,
      reasoning: '',
      toolTraces: [],
    })
    const sendResponse = vi.fn()
    listener(
      {
        action: 'runAiChat',
        history: [
          {
            attachments: [
              {
                content: '添付内容',
                filename: 'a.txt',
                kind: 'text',
                mediaType: 'text/plain',
              },
            ],
            content: '質問',
            role: 'user',
          },
        ],
        prompt: 'test',
      },
      trustedSender,
      sendResponse,
    )
    await vi.waitFor(() => {
      expect(mocked.runAiChatRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          history: [
            expect.objectContaining({
              attachments: [
                {
                  content: '添付内容',
                  filename: 'a.txt',
                  kind: 'text',
                  mediaType: 'text/plain',
                },
              ],
            }),
          ],
        }),
        expect.anything(),
      )
    })
  })

  it('runAiChat の user content を log context に含めない', () => {
    const infoSpy = vi.spyOn(logger, 'info').mockImplementation(() => {})
    const { listener } = setupListener()
    mocked.runAiChatRequest.mockResolvedValue({
      answer: 'assistant answer',
      recordCount: 0,
    })

    try {
      listener(
        {
          action: 'runAiChat',
          attachments: [
            {
              content: 'secret attachment',
              filename: 'secret.txt',
              kind: 'text',
              mediaType: 'text/plain',
            },
          ],
          history: [
            {
              content: 'secret history',
              role: 'user',
            },
          ],
          prompt: 'secret prompt',
        },
        trustedSender,
        vi.fn(),
      )

      expect(infoSpy).toHaveBeenCalledWith('background_message_received', {
        action: 'runAiChat',
      })
      expect(JSON.stringify(infoSpy.mock.calls)).not.toMatch(
        /secret prompt|secret history|secret attachment/,
      )
    } finally {
      infoSpy.mockRestore()
    }
  })

  it('不正メッセージと未知 action を弾く', () => {
    const { listener } = setupListener()
    const invalidResponse = vi.fn()
    const invalidRemoveResponse = vi.fn()
    const invalidBulkRemoveResponse = vi.fn()
    const invalidAiChatPromptResponse = vi.fn()
    const invalidAiChatHistoryResponse = vi.fn()
    const unknownResponse = vi.fn()

    expect(listener(null, trustedSender, invalidResponse)).toBe(false)
    expect(invalidResponse).toHaveBeenCalledWith({
      status: 'invalid_message',
    })

    expect(
      listener(
        { action: 'removeUrlFromStorage', url: 1 },
        trustedSender,
        invalidRemoveResponse,
      ),
    ).toBe(false)
    expect(invalidRemoveResponse).toHaveBeenCalledWith({
      status: 'invalid_message',
    })
    expect(mocked.removeUrlFromStorage).not.toHaveBeenCalled()

    expect(
      listener(
        { action: 'removeUrlRecordsFromStorage', urlIds: 'invalid' },
        trustedSender,
        invalidBulkRemoveResponse,
      ),
    ).toBe(false)
    expect(invalidBulkRemoveResponse).toHaveBeenCalledWith({
      status: 'invalid_message',
    })
    expect(mocked.removeUrlRecordsFromStorage).not.toHaveBeenCalled()

    expect(
      listener(
        {
          action: 'runAiChat',
          history: [],
          prompt: 1,
        },
        trustedSender,
        invalidAiChatPromptResponse,
      ),
    ).toBe(false)
    expect(invalidAiChatPromptResponse).toHaveBeenCalledWith({
      status: 'invalid_message',
    })
    expect(mocked.runAiChatRequest).not.toHaveBeenCalled()

    expect(
      listener(
        {
          action: 'runAiChat',
          history: 'invalid',
          prompt: 'test',
        },
        trustedSender,
        invalidAiChatHistoryResponse,
      ),
    ).toBe(false)
    expect(invalidAiChatHistoryResponse).toHaveBeenCalledWith({
      status: 'invalid_message',
    })
    expect(mocked.runAiChatRequest).not.toHaveBeenCalled()

    expect(
      listener({ action: 'unknown' }, trustedSender, unknownResponse),
    ).toBe(false)
    expect(unknownResponse).toHaveBeenCalledWith({
      status: 'unknown_action',
    })
  })

  it('URL IDとsender tabを保持し旧URL-only契約も受け付ける', async () => {
    const { listener } = setupListener()
    const source = { ...trustedSender, tab: { id: 11 } }
    const response = vi.fn()
    mocked.handleUrlDropped.mockResolvedValue('removed')
    mocked.removeUrlFromStorage.mockResolvedValue(1)
    listener(
      {
        action: 'urlDragStarted',
        url: 'https://EXAMPLE.com',
        urlRecordId: 'url-1',
        dragId: 'drag-1',
      },
      source,
      response,
    )
    expect(mocked.handleUrlDragStarted).toHaveBeenCalledWith(
      'https://EXAMPLE.com',
      'url-1',
      11,
      'drag-1',
    )
    listener(
      {
        action: 'urlDropped',
        fromExternal: true,
        url: 'https://EXAMPLE.com',
        urlRecordId: 'url-1',
        dragId: 'drag-1',
      },
      source,
      response,
    )
    expect(mocked.handleUrlDropped).toHaveBeenCalledWith(
      'https://EXAMPLE.com',
      true,
      { urlRecordId: 'url-1', sourceTabId: 11, dragId: 'drag-1' },
    )
    listener(
      {
        action: 'removeUrlFromStorage',
        url: 'https://EXAMPLE.com',
        urlRecordId: 'url-1',
      },
      trustedSender,
      response,
    )
    expect(mocked.removeUrlFromStorage).toHaveBeenCalledWith(
      'https://EXAMPLE.com',
      'url-1',
    )
    await vi.waitFor(() =>
      expect(response).toHaveBeenCalledWith({
        status: 'removed',
        removedCount: 1,
      }),
    )
    expect(
      backgroundMessageSchema.safeParse({
        action: 'urlDragStarted',
        url: 'https://example.com',
        urlRecordId: '',
      }).success,
    ).toBe(false)
  })

  it('0件のURL削除はremovedを通知しない', async () => {
    const { listener } = setupListener()
    const response = vi.fn()
    mocked.removeUrlFromStorage.mockResolvedValueOnce(0)
    listener(
      {
        action: 'removeUrlFromStorage',
        url: 'https://example.com',
        urlRecordId: 'missing-id',
      },
      trustedSender,
      response,
    )
    await vi.waitFor(() =>
      expect(response).toHaveBeenCalledWith({
        status: 'skipped',
        removedCount: 0,
      }),
    )
  })

  it('urlDragStarted, urlDropped, removeUrlFromStorage を処理する', async () => {
    const { listener } = setupListener()
    const dragStartedResponse = vi.fn()
    const droppedResponse = vi.fn()
    const internalResponse = vi.fn()
    const removeResponse = vi.fn()
    mocked.handleUrlDropped.mockResolvedValue('removed')
    mocked.removeUrlFromStorage.mockResolvedValue(1)

    expect(
      listener(
        { action: 'urlDragStarted', url: 'https://example.com' },
        trustedSender,
        dragStartedResponse,
      ),
    ).toBe(true)
    expect(mocked.handleUrlDragStarted).toHaveBeenCalledWith(
      'https://example.com',
      undefined,
      undefined,
      undefined,
    )
    expect(dragStartedResponse).toHaveBeenCalledWith({ status: 'ok' })

    listener(
      {
        action: 'urlDropped',
        fromExternal: true,
        url: 'https://example.com',
      },
      trustedSender,
      droppedResponse,
    )
    await vi.waitFor(() => {
      expect(droppedResponse).toHaveBeenCalledWith({
        status: 'removed',
      })
    })

    listener(
      {
        action: 'urlDropped',
        fromExternal: false,
        url: 'https://example.com',
      },
      trustedSender,
      internalResponse,
    )
    expect(internalResponse).toHaveBeenCalledWith({
      status: 'internal_operation',
    })

    listener(
      {
        action: 'removeUrlFromStorage',
        url: 'https://example.com',
      },
      trustedSender,
      removeResponse,
    )
    await vi.waitFor(() => {
      expect(removeResponse).toHaveBeenCalledWith({
        removedCount: 1,
        status: 'removed',
      })
    })

    mocked.handleUrlDropped.mockRejectedValueOnce('drop failed')
    const dropErrorResponse = vi.fn()
    listener(
      {
        action: 'urlDropped',
        fromExternal: true,
        url: 'https://example.com',
      },
      trustedSender,
      dropErrorResponse,
    )
    await vi.waitFor(() => {
      expect(dropErrorResponse).toHaveBeenCalledWith({
        error: 'drop failed',
        status: 'error',
      })
    })

    mocked.removeUrlFromStorage.mockRejectedValueOnce('remove failed')
    const removeErrorResponse = vi.fn()
    listener(
      {
        action: 'removeUrlFromStorage',
        url: 'https://example.com',
      },
      trustedSender,
      removeErrorResponse,
    )
    await vi.waitFor(() => {
      expect(removeErrorResponse).toHaveBeenCalledWith({
        error: 'remove failed',
        status: 'error',
      })
    })
  })

  it('removeUrlRecordsFromStorage を処理する', async () => {
    const { listener } = setupListener()
    const bulkRemoveResponse = vi.fn()
    const emptyBulkRemoveResponse = vi.fn()
    const bulkRemoveErrorResponse = vi.fn()
    const errorObjectResponse = vi.fn()
    mocked.removeUrlRecordsFromStorage.mockResolvedValueOnce(2)
    mocked.removeUrlRecordsFromStorage.mockResolvedValueOnce(0)
    mocked.removeUrlRecordsFromStorage.mockRejectedValueOnce('bulk failed')
    mocked.removeUrlRecordsFromStorage.mockRejectedValueOnce(
      new Error('bulk object failed'),
    )

    listener(
      {
        action: 'removeUrlRecordsFromStorage',
        urlIds: ['url-1', 'url-2'],
      },
      trustedSender,
      bulkRemoveResponse,
    )
    await vi.waitFor(() => {
      expect(bulkRemoveResponse).toHaveBeenCalledWith({
        removedCount: 2,
        status: 'removed',
      })
    })
    expect(mocked.removeUrlRecordsFromStorage).toHaveBeenCalledWith([
      'url-1',
      'url-2',
    ])

    listener(
      {
        action: 'removeUrlRecordsFromStorage',
        urlIds: [],
      },
      trustedSender,
      emptyBulkRemoveResponse,
    )
    await vi.waitFor(() => {
      expect(emptyBulkRemoveResponse).toHaveBeenCalledWith({
        removedCount: 0,
        status: 'removed',
      })
    })

    listener(
      {
        action: 'removeUrlRecordsFromStorage',
        urlIds: ['url-1'],
      },
      trustedSender,
      bulkRemoveErrorResponse,
    )
    await vi.waitFor(() => {
      expect(bulkRemoveErrorResponse).toHaveBeenCalledWith({
        error: 'bulk failed',
        status: 'error',
      })
    })

    listener(
      {
        action: 'removeUrlRecordsFromStorage',
        urlIds: ['url-2'],
      },
      trustedSender,
      errorObjectResponse,
    )
    await vi.waitFor(() => {
      expect(errorObjectResponse).toHaveBeenCalledWith({
        error: 'bulk object failed',
        status: 'error',
      })
    })
  })

  it('calculateTimeRemaining の null/success/error 分岐を返す', () => {
    const { listener } = setupListener()
    const nullResponse = vi.fn()
    const invalidResponse = vi.fn()
    const successResponse = vi.fn()
    const errorResponse = vi.fn()

    listener(
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: 'never',
        savedAt: 10,
      },
      trustedSender,
      nullResponse,
    )
    expect(nullResponse).toHaveBeenCalledWith({
      timeRemaining: null,
    })

    mocked.isAutoDeletePeriod.mockReturnValue(false)
    listener(
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: 'custom',
        savedAt: 10,
      },
      trustedSender,
      invalidResponse,
    )
    expect(invalidResponse).toHaveBeenCalledWith({
      timeRemaining: null,
    })

    mocked.isAutoDeletePeriod.mockReturnValue(true)
    mocked.getExpirationPeriodMs.mockReturnValue(1_000)
    vi.spyOn(Date, 'now').mockReturnValue(100)
    listener(
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: '1day',
        savedAt: 10,
      },
      trustedSender,
      successResponse,
    )
    expect(successResponse).toHaveBeenCalledWith({
      expirationTime: 1010,
      timeRemaining: 910,
    })

    mocked.getExpirationPeriodMs.mockReturnValue(0)
    const zeroResponse = vi.fn()
    listener(
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: '1day',
        savedAt: 10,
      },
      trustedSender,
      zeroResponse,
    )
    expect(zeroResponse).toHaveBeenCalledWith({
      timeRemaining: null,
    })

    mocked.getExpirationPeriodMs.mockImplementation(() => {
      throw new Error('boom')
    })
    listener(
      {
        action: 'calculateTimeRemaining',
        autoDeletePeriod: '1day',
        savedAt: 10,
      },
      trustedSender,
      errorResponse,
    )
    expect(errorResponse).toHaveBeenCalledWith({
      error: 'Error: boom',
      timeRemaining: null,
    })

    const hostileThrownValue = Object.defineProperty({}, 'toString', {
      get: () => {
        throw new Error('hostile toString getter')
      },
    })
    const nonErrorCases: [thrown: unknown, expectedError?: string][] = [
      [42, '42'],
      [{ reason: 'boom' }, '[object Object]'],
      [Symbol('boom'), 'Symbol(boom)'],
      [null],
      [undefined],
      [hostileThrownValue],
    ]
    for (const [thrown, expectedError] of nonErrorCases) {
      mocked.getExpirationPeriodMs.mockImplementation(() => {
        throw thrown
      })
      const nonErrorResponse = vi.fn()
      listener(
        {
          action: 'calculateTimeRemaining',
          autoDeletePeriod: '1day',
          savedAt: 10,
        },
        trustedSender,
        nonErrorResponse,
      )
      expect(nonErrorResponse.mock.calls).toStrictEqual([
        [
          {
            timeRemaining: null,
            ...(expectedError === undefined ? {} : { error: expectedError }),
          },
        ],
      ])
    }
  })

  it('期限切れチェックと時刻更新の success/error を返す', async () => {
    const { listener } = setupListener()
    const checkResponse = vi.fn()
    const updateResponse = vi.fn()
    const checkErrorResponse = vi.fn()
    const updateErrorResponse = vi.fn()

    mocked.updateTabTimestamps.mockResolvedValue('updated')
    mocked.checkAndRemoveExpiredTabs.mockResolvedValue(undefined)

    listener(
      {
        action: 'checkExpiredTabs',
        updateTimestamps: true,
        period: '1day',
      },
      trustedSender,
      checkResponse,
    )
    await vi.waitFor(() => {
      expect(checkResponse).toHaveBeenCalledWith({
        status: 'completed',
        success: true,
      })
    })

    listener(
      {
        action: 'updateTabTimestamps',
        period: '1day',
      },
      trustedSender,
      updateResponse,
    )
    await vi.waitFor(() => {
      expect(updateResponse).toHaveBeenCalledWith({
        result: 'updated',
        status: 'completed',
      })
    })

    const checkOnlySuccessResponse = vi.fn()
    mocked.checkAndRemoveExpiredTabs.mockResolvedValueOnce(undefined)
    listener(
      {
        action: 'checkExpiredTabs',
      },
      trustedSender,
      checkOnlySuccessResponse,
    )
    await vi.waitFor(() => {
      expect(checkOnlySuccessResponse).toHaveBeenCalledWith({
        status: 'completed',
      })
    })

    const reloadResponse = vi.fn()
    listener(
      { action: 'checkExpiredTabs', forceReload: true },
      trustedSender,
      reloadResponse,
    )
    await vi.waitFor(() => {
      expect(reloadResponse).toHaveBeenCalledWith({ status: 'completed' })
      expect(mocked.checkAndRemoveExpiredTabs).toHaveBeenLastCalledWith({
        afterCurrent: true,
      })
    })

    const checkWithoutPeriodResponse = vi.fn()
    mocked.updateTabTimestamps.mockResolvedValueOnce('updated')
    mocked.checkAndRemoveExpiredTabs.mockResolvedValueOnce(undefined)
    listener(
      {
        action: 'checkExpiredTabs',
        updateTimestamps: true,
      },
      trustedSender,
      checkWithoutPeriodResponse,
    )
    await vi.waitFor(() => {
      expect(mocked.updateTabTimestamps).toHaveBeenCalledWith(undefined)
      expect(checkWithoutPeriodResponse).toHaveBeenCalledWith({
        status: 'completed',
        success: true,
      })
    })

    const checkNestedErrorResponse = vi.fn()
    mocked.updateTabTimestamps.mockResolvedValueOnce('updated')
    mocked.checkAndRemoveExpiredTabs.mockRejectedValueOnce(new Error('nested'))
    listener(
      {
        action: 'checkExpiredTabs',
        updateTimestamps: true,
        period: '1day',
      },
      trustedSender,
      checkNestedErrorResponse,
    )
    await vi.waitFor(() => {
      expect(checkNestedErrorResponse).toHaveBeenCalledWith({
        error: 'Error: nested',
        status: 'error',
      })
    })

    const updateTimestampsErrorResponse = vi.fn()
    mocked.updateTabTimestamps.mockRejectedValueOnce(new Error('timestamp'))
    listener(
      {
        action: 'checkExpiredTabs',
        updateTimestamps: true,
        period: '1day',
      },
      trustedSender,
      updateTimestampsErrorResponse,
    )
    await vi.waitFor(() => {
      expect(updateTimestampsErrorResponse).toHaveBeenCalledWith({
        error: 'Error: timestamp',
        status: 'error',
      })
    })

    const checkError = new Error('check failed')
    mocked.checkAndRemoveExpiredTabs.mockRejectedValue(checkError)
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
    try {
      listener(
        {
          action: 'checkExpiredTabs',
        },
        trustedSender,
        checkErrorResponse,
      )
      await vi.waitFor(() => {
        expect(checkErrorResponse).toHaveBeenCalledWith({
          error: 'Error: check failed',
          status: 'error',
        })
        expect(errorSpy).toHaveBeenCalledWith(
          'background_expired_tabs_check_failed',
          checkError,
        )
      })
    } finally {
      errorSpy.mockRestore()
    }

    mocked.updateTabTimestamps.mockRejectedValue(new Error('update failed'))
    listener(
      {
        action: 'updateTabTimestamps',
        period: '1day',
      },
      trustedSender,
      updateErrorResponse,
    )
    await vi.waitFor(() => {
      expect(updateErrorResponse).toHaveBeenCalledWith({
        error: 'Error: update failed',
        status: 'error',
      })
    })
  })

  it('アラーム状態と AI エラー系も返す', async () => {
    let listener: ChromeMessageListener | undefined

    ;(
      globalThis as typeof globalThis & {
        chrome?: typeof chrome
      }
    ).chrome = {
      alarms: {
        get: vi.fn((name, callback) =>
          callback?.({
            name,
            scheduledTime: 123,
          } as chrome.alarms.Alarm),
        ),
      },
      runtime: {
        getURL: (path: string) =>
          `chrome-extension://test-extension-id/${path}`,
        id: 'test-extension-id',
        onMessage: {
          addListener: vi.fn((callback) => {
            listener = callback
          }),
        },
      },
      storage: {
        local: {
          get: vi.fn(),
        },
      },
    } as unknown as typeof chrome

    setupMessageListener()

    if (!listener) {
      throw new Error('listener not registered')
    }

    mocked.listLocalOllamaModels.mockRejectedValue(new Error('ollama down'))
    mocked.runAiChatRequest.mockRejectedValue(new Error('ai down'))

    const alarmResponse = vi.fn()
    const listResponse = vi.fn()
    const aiResponse = vi.fn()

    listener({ action: 'getAlarmStatus' }, trustedSender, alarmResponse)
    expect(alarmResponse).toHaveBeenCalledWith({
      exists: true,
      scheduledTime: 123,
    })

    listener({ action: 'listOllamaModels' }, trustedSender, listResponse)
    listener(
      { action: 'runAiChat', history: [], prompt: 'test' },
      trustedSender,
      aiResponse,
    )

    await vi.waitFor(() => {
      expect(listResponse).toHaveBeenCalledWith({
        error: 'ollama down',
        status: 'error',
      })
      expect(aiResponse).toHaveBeenCalledWith({
        error: 'ai down',
        status: 'error',
      })
    })
  })

  it('アラーム未登録と非 Error の AI エラーも返す', async () => {
    const { listener } = setupListener()
    const alarmsGetMock = vi.fn(
      (_name?: string, callback?: (alarm?: chrome.alarms.Alarm) => void) =>
        callback?.(undefined),
    ) as unknown as typeof chrome.alarms.get

    ;(
      globalThis as typeof globalThis & {
        chrome?: typeof chrome
      }
    ).chrome.alarms.get = alarmsGetMock

    mocked.listLocalOllamaModels.mockRejectedValueOnce('plain-model-error')
    mocked.runAiChatRequest.mockRejectedValueOnce('plain-ai-error')

    const alarmResponse = vi.fn()
    const modelsResponse = vi.fn()
    const aiResponse = vi.fn()

    listener({ action: 'getAlarmStatus' }, trustedSender, alarmResponse)
    expect(alarmResponse).toHaveBeenCalledWith({
      exists: false,
    })

    listener({ action: 'listOllamaModels' }, trustedSender, modelsResponse)
    listener(
      { action: 'runAiChat', history: [], prompt: 'test' },
      trustedSender,
      aiResponse,
    )

    await vi.waitFor(() => {
      expect(modelsResponse).toHaveBeenCalledWith({
        error: 'plain-model-error',
        status: 'error',
      })
      expect(aiResponse).toHaveBeenCalledWith({
        error: 'plain-ai-error',
        status: 'error',
      })
    })
  })

  it('Ollama 構造化エラーを listOllamaModels と runAiChat の応答に含める', async () => {
    const { listener } = setupListener()
    const modelError = Object.assign(new Error('ollama down'), {
      ollamaError: {
        baseUrl: 'http://localhost:11434',
        downloadUrl: 'https://ollama.com/download',
        faqUrl: 'https://docs.ollama.com/faq#how-do-i-configure-ollama-server',
        kind: 'notInstalledOrNotRunning',
        tagsUrl: 'http://localhost:11434/api/tags',
      },
    })
    const chatError = Object.assign(new Error('forbidden'), {
      ollamaError: {
        allowedOrigins: 'chrome-extension://test-extension-id',
        baseUrl: 'http://localhost:11434',
        downloadUrl: 'https://ollama.com/download',
        faqUrl: 'https://docs.ollama.com/faq#how-do-i-configure-ollama-server',
        kind: 'forbidden',
        tagsUrl: 'http://localhost:11434/api/tags',
      },
    })

    mocked.listLocalOllamaModels.mockRejectedValueOnce(modelError)
    mocked.runAiChatRequest.mockRejectedValueOnce(chatError)

    const modelsResponse = vi.fn()
    const aiResponse = vi.fn()

    listener({ action: 'listOllamaModels' }, trustedSender, modelsResponse)
    listener(
      { action: 'runAiChat', history: [], prompt: 'test' },
      trustedSender,
      aiResponse,
    )

    await vi.waitFor(() => {
      expect(modelsResponse).toHaveBeenCalledWith({
        error: 'ollama down',
        ollamaError: {
          baseUrl: 'http://localhost:11434',
          downloadUrl: 'https://ollama.com/download',
          faqUrl:
            'https://docs.ollama.com/faq#how-do-i-configure-ollama-server',
          kind: 'notInstalledOrNotRunning',
          tagsUrl: 'http://localhost:11434/api/tags',
        },
        status: 'error',
      })
      expect(aiResponse).toHaveBeenCalledWith({
        error: 'forbidden',
        ollamaError: {
          allowedOrigins: 'chrome-extension://test-extension-id',
          baseUrl: 'http://localhost:11434',
          downloadUrl: 'https://ollama.com/download',
          faqUrl:
            'https://docs.ollama.com/faq#how-do-i-configure-ollama-server',
          kind: 'forbidden',
          tagsUrl: 'http://localhost:11434/api/tags',
        },
        status: 'error',
      })
    })
  })

  it('ai-chat-stream port では step ごとに進捗を返してから完了を返す', async () => {
    const { portListener } = setupListener()
    let onPortMessage: ((message: unknown) => void) | undefined
    const port = {
      disconnect: vi.fn(),
      name: 'ai-chat-stream',
      sender: trustedSender,
      onDisconnect: {
        addListener: vi.fn(),
      },
      onMessage: {
        addListener: vi.fn((listener) => {
          onPortMessage = listener
        }),
      },
      postMessage: vi.fn(),
    } as unknown as chrome.runtime.Port

    mocked.runAiChatRequest.mockImplementation(
      async (
        _request: unknown,
        options?: {
          onStepUpdate?: (step: {
            reasoning: string
            toolTraces: unknown[]
          }) => void
        },
      ) => {
        options?.onStepUpdate?.({
          reasoning: '- 使用ツール: 保存済み URL 一覧',
          toolTraces: [
            {
              input: {
                page: 1,
                pageSize: 10,
                sortDirection: 'desc',
              },
              output: [
                {
                  url: 'https://example.com',
                },
              ],
              state: 'output-available',
              title: '保存済み URL 一覧',
              toolCallId: 'call-1',
              toolName: 'listSavedUrls',
              type: 'dynamic-tool',
            },
          ],
        })

        return {
          answer: 'assistant answer',
          recordCount: 4,
          reasoning: '- 使用ツール: 保存済み URL 一覧',
          toolTraces: [
            {
              input: {
                page: 1,
                pageSize: 10,
                sortDirection: 'desc',
              },
              output: [
                {
                  url: 'https://example.com',
                },
              ],
              state: 'output-available',
              title: '保存済み URL 一覧',
              toolCallId: 'call-1',
              toolName: 'listSavedUrls',
              type: 'dynamic-tool',
            },
          ],
        }
      },
    )

    portListener(port)
    onPortMessage?.({
      history: [],
      prompt: 'test',
      type: 'run',
    })

    await vi.waitFor(() => {
      expect(port.postMessage).toHaveBeenNthCalledWith(1, {
        reasoning: '- 使用ツール: 保存済み URL 一覧',
        toolTraces: [
          {
            input: {
              page: 1,
              pageSize: 10,
              sortDirection: 'desc',
            },
            output: [
              {
                url: 'https://example.com',
              },
            ],
            state: 'output-available',
            title: '保存済み URL 一覧',
            toolCallId: 'call-1',
            toolName: 'listSavedUrls',
            type: 'dynamic-tool',
          },
        ],
        type: 'step',
      })
      expect(port.postMessage).toHaveBeenNthCalledWith(2, {
        answer: 'assistant answer',
        reasoning: '- 使用ツール: 保存済み URL 一覧',
        recordCount: 4,
        toolTraces: [
          {
            input: {
              page: 1,
              pageSize: 10,
              sortDirection: 'desc',
            },
            output: [
              {
                url: 'https://example.com',
              },
            ],
            state: 'output-available',
            title: '保存済み URL 一覧',
            toolCallId: 'call-1',
            toolName: 'listSavedUrls',
            type: 'dynamic-tool',
          },
        ],
        type: 'complete',
      })
    })
  })

  it('ai-chat-stream port 切断時は request を abort して遅延した step と完了を送らない', async () => {
    const { portListener } = setupListener()
    let onPortDisconnect: (() => void) | undefined
    let onPortMessage: ((message: unknown) => void) | undefined
    let resolveRequest:
      | ((result: {
          answer: string
          charts: never[]
          reasoning: string
          recordCount: number
          toolTraces: never[]
        }) => void)
      | undefined
    let requestOptions:
      | {
          onStepUpdate?: (step: {
            reasoning: string
            toolTraces: never[]
          }) => void
          signal?: AbortSignal
        }
      | undefined
    const port = {
      disconnect: vi.fn(),
      name: 'ai-chat-stream',
      sender: trustedSender,
      onDisconnect: {
        addListener: vi.fn((listener: () => void) => {
          onPortDisconnect = listener
        }),
      },
      onMessage: {
        addListener: vi.fn((listener: (message: unknown) => void) => {
          onPortMessage = listener
        }),
      },
      postMessage: vi.fn(),
    } as unknown as chrome.runtime.Port

    mocked.runAiChatRequest.mockImplementation(
      async (_request: unknown, options: typeof requestOptions) => {
        requestOptions = options
        return new Promise((resolve) => {
          resolveRequest = resolve
        })
      },
    )

    portListener(port)
    onPortMessage?.({ history: [], prompt: 'test', type: 'run' })

    expect(requestOptions?.signal?.aborted).toBe(false)
    onPortDisconnect?.()
    expect(requestOptions?.signal?.aborted).toBe(true)

    requestOptions?.onStepUpdate?.({
      reasoning: 'late step',
      toolTraces: [],
    })
    resolveRequest?.({
      answer: 'late answer',
      charts: [],
      reasoning: 'late completion',
      recordCount: 0,
      toolTraces: [],
    })
    await expect(
      mocked.runAiChatRequest.mock.results[0]?.value,
    ).resolves.toEqual(expect.objectContaining({ answer: 'late answer' }))

    expect(mocked.runAiChatRequest).toHaveBeenCalledOnce()
    expect(port.postMessage).not.toHaveBeenCalled()
  })

  it('ai-chat-stream port 切断後に request が失敗しても error を送らない', async () => {
    const { portListener } = setupListener()
    let onPortDisconnect: (() => void) | undefined
    let onPortMessage: ((message: unknown) => void) | undefined
    let rejectRequest: ((reason?: unknown) => void) | undefined
    const port = {
      disconnect: vi.fn(),
      name: 'ai-chat-stream',
      sender: trustedSender,
      onDisconnect: {
        addListener: vi.fn((listener: () => void) => {
          onPortDisconnect = listener
        }),
      },
      onMessage: {
        addListener: vi.fn((listener: (message: unknown) => void) => {
          onPortMessage = listener
        }),
      },
      postMessage: vi.fn(),
    } as unknown as chrome.runtime.Port

    mocked.runAiChatRequest.mockImplementation(async () => {
      return new Promise((_resolve, reject) => {
        rejectRequest = reject
      })
    })

    portListener(port)
    onPortMessage?.({ history: [], prompt: 'test', type: 'run' })
    onPortDisconnect?.()
    rejectRequest?.(new DOMException('aborted', 'AbortError'))
    await expect(
      mocked.runAiChatRequest.mock.results[0]?.value,
    ).rejects.toThrow('aborted')

    expect(mocked.runAiChatRequest).toHaveBeenCalledOnce()
    expect(port.postMessage).not.toHaveBeenCalled()
  })

  it('同時に実行する ai-chat-stream request は port ごとに独立した controller を持つ', async () => {
    const { portListener } = setupListener()
    let firstOnDisconnect: (() => void) | undefined
    let firstOnMessage: ((message: unknown) => void) | undefined
    let secondOnDisconnect: (() => void) | undefined
    let secondOnMessage: ((message: unknown) => void) | undefined
    const optionsList: { signal?: AbortSignal }[] = []
    const resolveList: ((result: {
      answer: string
      charts: never[]
      reasoning: string
      recordCount: number
      toolTraces: never[]
    }) => void)[] = []
    const firstPort = {
      disconnect: vi.fn(),
      name: 'ai-chat-stream',
      sender: trustedSender,
      onDisconnect: {
        addListener: vi.fn((listener: () => void) => {
          firstOnDisconnect = listener
        }),
      },
      onMessage: {
        addListener: vi.fn((listener: (message: unknown) => void) => {
          firstOnMessage = listener
        }),
      },
      postMessage: vi.fn(),
    } as unknown as chrome.runtime.Port
    const secondPort = {
      disconnect: vi.fn(),
      name: 'ai-chat-stream',
      sender: trustedSender,
      onDisconnect: {
        addListener: vi.fn((listener: () => void) => {
          secondOnDisconnect = listener
        }),
      },
      onMessage: {
        addListener: vi.fn((listener: (message: unknown) => void) => {
          secondOnMessage = listener
        }),
      },
      postMessage: vi.fn(),
    } as unknown as chrome.runtime.Port

    mocked.runAiChatRequest.mockImplementation(
      async (_request: unknown, options: { signal?: AbortSignal }) => {
        optionsList.push(options)
        return new Promise((resolve) => {
          resolveList.push(resolve)
        })
      },
    )

    portListener(firstPort)
    portListener(secondPort)
    firstOnMessage?.({ history: [], prompt: 'first', type: 'run' })
    secondOnMessage?.({ history: [], prompt: 'second', type: 'run' })

    expect(optionsList).toHaveLength(2)
    expect(optionsList[0]?.signal).not.toBe(optionsList[1]?.signal)
    expect(optionsList[0]?.signal?.aborted).toBe(false)
    expect(optionsList[1]?.signal?.aborted).toBe(false)

    firstOnDisconnect?.()

    expect(optionsList[0]?.signal?.aborted).toBe(true)
    expect(optionsList[1]?.signal?.aborted).toBe(false)

    resolveList[0]?.({
      answer: 'first answer',
      charts: [],
      reasoning: '',
      recordCount: 0,
      toolTraces: [],
    })
    resolveList[1]?.({
      answer: 'second answer',
      charts: [],
      reasoning: '',
      recordCount: 0,
      toolTraces: [],
    })
    await Promise.all(
      mocked.runAiChatRequest.mock.results.map((result) => result.value),
    )

    expect(firstPort.postMessage).not.toHaveBeenCalled()
    expect(secondPort.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        answer: 'second answer',
        type: 'complete',
      }),
    )
    secondOnDisconnect?.()
    expect(optionsList[1]?.signal?.aborted).toBe(true)
  })

  it('ai-chat-stream 以外の port は無視し、stream error は error payload を返す', async () => {
    const { portListener } = setupListener()
    const ignoredPort = {
      name: 'other-port',
      onMessage: {
        addListener: vi.fn(),
      },
    } as unknown as chrome.runtime.Port

    portListener(ignoredPort)

    expect(ignoredPort.onMessage.addListener).not.toHaveBeenCalled()

    let onPortMessage: ((message: unknown) => void) | undefined
    const streamPort = {
      disconnect: vi.fn(),
      name: 'ai-chat-stream',
      sender: trustedSender,
      onDisconnect: {
        addListener: vi.fn(),
      },
      onMessage: {
        addListener: vi.fn((listener) => {
          onPortMessage = listener
        }),
      },
      postMessage: vi.fn(),
    } as unknown as chrome.runtime.Port

    mocked.runAiChatRequest.mockRejectedValueOnce(new Error('stream failed'))

    portListener(streamPort)
    onPortMessage?.({
      type: 'noop',
    })
    expect(mocked.runAiChatRequest).not.toHaveBeenCalled()

    onPortMessage?.({
      history: [],
      prompt: 'test',
      type: 'run',
    })

    await vi.waitFor(() => {
      expect(streamPort.postMessage).toHaveBeenCalledWith({
        error: 'stream failed',
        type: 'error',
      })
    })
  })

  it('ai-chat-stream では非 Error の stream error も文字列化して返す', async () => {
    const { portListener } = setupListener()
    let onPortMessage: ((message: unknown) => void) | undefined
    const streamPort = {
      disconnect: vi.fn(),
      name: 'ai-chat-stream',
      sender: trustedSender,
      onDisconnect: {
        addListener: vi.fn(),
      },
      onMessage: {
        addListener: vi.fn((listener) => {
          onPortMessage = listener
        }),
      },
      postMessage: vi.fn(),
    } as unknown as chrome.runtime.Port

    mocked.runAiChatRequest.mockRejectedValueOnce('plain-stream-error')

    portListener(streamPort)
    onPortMessage?.({
      history: [],
      prompt: 'test',
      type: 'run',
    })

    await vi.waitFor(() => {
      expect(streamPort.postMessage).toHaveBeenCalledWith({
        error: 'plain-stream-error',
        type: 'error',
      })
    })
  })

  it('ai-chat-stream では構造化された Ollama エラーも error payload に含める', async () => {
    const { portListener } = setupListener()
    let onPortMessage: ((message: unknown) => void) | undefined
    const streamPort = {
      disconnect: vi.fn(),
      name: 'ai-chat-stream',
      sender: trustedSender,
      onDisconnect: {
        addListener: vi.fn(),
      },
      onMessage: {
        addListener: vi.fn((listener) => {
          onPortMessage = listener
        }),
      },
      postMessage: vi.fn(),
    } as unknown as chrome.runtime.Port

    mocked.runAiChatRequest.mockRejectedValueOnce(
      Object.assign(new Error('forbidden'), {
        ollamaError: {
          allowedOrigins: 'chrome-extension://test-extension-id',
          baseUrl: 'http://localhost:11434',
          downloadUrl: 'https://ollama.com/download',
          faqUrl:
            'https://docs.ollama.com/faq#how-do-i-configure-ollama-server',
          kind: 'forbidden',
          tagsUrl: 'http://localhost:11434/api/tags',
        },
      }),
    )

    portListener(streamPort)
    onPortMessage?.({
      history: [],
      prompt: 'test',
      type: 'run',
    })

    await vi.waitFor(() => {
      expect(streamPort.postMessage).toHaveBeenCalledWith({
        error: 'forbidden',
        ollamaError: {
          allowedOrigins: 'chrome-extension://test-extension-id',
          baseUrl: 'http://localhost:11434',
          downloadUrl: 'https://ollama.com/download',
          faqUrl:
            'https://docs.ollama.com/faq#how-do-i-configure-ollama-server',
          kind: 'forbidden',
          tagsUrl: 'http://localhost:11434/api/tags',
        },
        type: 'error',
      })
    })
  })
})
