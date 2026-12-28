import { describe, expect, it, vi } from 'vitest'

import type { RuntimeLogger } from '@/contexts/extension-runtime/application/ports/RuntimeLoggerPort'

import { createDragMessageHandlers } from './dragMessageHandler'

const logger: RuntimeLogger = {
  debug: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}

const createHandlers = () => {
  const handleUrlDragStarted = vi.fn()
  const handleUrlDropped = vi.fn(async () => 'removed')
  const removeUrlFromStorage = vi.fn(async () => 1)
  const removeUrlRecordsFromStorage = vi.fn(async () => 2)
  const handlers = createDragMessageHandlers({
    handleUrlDragStarted,
    handleUrlDropped,
    logger,
    removeUrlFromStorage,
    removeUrlRecordsFromStorage,
  })
  return {
    handlers,
    handleUrlDragStarted,
    handleUrlDropped,
    removeUrlFromStorage,
    removeUrlRecordsFromStorage,
  }
}

describe('dragMessageHandler', () => {
  it('removeUrlRecordsFromStorage は urlIds が配列でないとき空配列で削除する', async () => {
    const { handlers, removeUrlRecordsFromStorage } = createHandlers()
    const sendResponse = vi.fn()
    // schema 検証を経ない直接呼び出しでのみ到達する防御分岐。
    handlers.removeUrlRecordsFromStorage(
      {
        action: 'removeUrlRecordsFromStorage',
        urlIds: 'not-an-array' as unknown as string[],
      },
      sendResponse,
    )
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        removedCount: 2,
        status: 'removed',
      })
    })
    expect(removeUrlRecordsFromStorage).toHaveBeenCalledWith([])
  })

  it('removeUrlFromStorage は Error の throw をメッセージへ写像する', async () => {
    const { handlers, removeUrlFromStorage } = createHandlers()
    removeUrlFromStorage.mockRejectedValueOnce(new Error('削除に失敗しました'))
    const sendResponse = vi.fn()
    handlers.removeUrlFromStorage(
      { action: 'removeUrlFromStorage', url: 'https://example.com' },
      sendResponse,
    )
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        error: '削除に失敗しました',
        status: 'error',
      })
    })
  })
})
