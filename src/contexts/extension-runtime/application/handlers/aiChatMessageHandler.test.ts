import { describe, expect, it, vi } from 'vitest'

import type { RuntimeLogger } from '@/contexts/extension-runtime/application/ports/RuntimeLoggerPort'
import type { RuntimeStreamPort } from '@/contexts/extension-runtime/application/ports/RuntimePorts'

import {
  createAiChatMessageHandlers,
  normalizeAiChatRequest,
} from './aiChatMessageHandler'
import { createCaptureMessageHandlers } from './captureMessageHandler'
import { createDragMessageHandlers } from './dragMessageHandler'
import { createSavedTabsMessageHandlers } from './savedTabsMessageHandler'

const logger: RuntimeLogger = {
  debug: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}

describe('aiChatMessageHandler', () => {
  it('normalizeAiChatRequest は attachments の有無を保持する', () => {
    expect(normalizeAiChatRequest({ history: [], prompt: '質問' })).toEqual({
      history: [],
      prompt: '質問',
    })
    expect(
      normalizeAiChatRequest({
        attachments: [],
        history: [{ content: '履歴', role: 'user' }],
        prompt: '質問',
      }),
    ).toEqual({
      attachments: [],
      history: [{ content: '履歴', role: 'user' }],
      prompt: '質問',
    })
  })

  it('runAiChat の成功と Ollama 構造化エラーを写像する', async () => {
    const runAiChatRequest = vi.fn(async () => ({
      answer: '回答',
      charts: [],
      reasoning: '推論',
      recordCount: 2,
      toolTraces: [],
    }))
    const handlers = createAiChatMessageHandlers({
      listLocalOllamaModels: vi.fn(async () => []),
      logger,
      runAiChatRequest,
    })
    const ok = vi.fn()
    handlers.runAiChat({ history: [], prompt: '質問' }, ok)
    await vi.waitFor(() => {
      expect(ok).toHaveBeenCalledWith(
        expect.objectContaining({ answer: '回答', status: 'ok' }),
      )
    })
    const ollamaError = {
      baseUrl: 'http://localhost:11434',
      downloadUrl: 'https://ollama.com/download',
      faqUrl: 'https://docs.ollama.com/faq',
      kind: 'forbidden',
      tagsUrl: 'http://localhost:11434/api/tags',
    }
    runAiChatRequest.mockRejectedValueOnce(
      Object.assign(new Error('forbidden'), { ollamaError }),
    )
    const failed = vi.fn()
    handlers.runAiChat({ history: [], prompt: '質問' }, failed)
    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalledWith({
        error: 'forbidden',
        ollamaError,
        status: 'error',
      })
    })
  })

  it('listOllamaModels の失敗を error へ写像する', async () => {
    const handlers = createAiChatMessageHandlers({
      listLocalOllamaModels: vi.fn(async () => {
        throw new Error('down')
      }),
      logger,
      runAiChatRequest: vi.fn(async () => ({
        answer: '',
        charts: [],
        reasoning: '',
        recordCount: 0,
        toolTraces: [],
      })),
    })
    const sendResponse = vi.fn()
    handlers.listOllamaModels(sendResponse)
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        error: 'down',
        status: 'error',
      })
    })
  })

  it('stream port は run 以外を無視し、切断で中断する', async () => {
    const runAiChatRequest = vi.fn(
      async (_input: unknown, options?: { signal?: AbortSignal }) => {
        void options
        return {
          answer: '回答',
          charts: [],
          reasoning: '推論',
          recordCount: 0,
          toolTraces: [],
        }
      },
    )
    const handlers = createAiChatMessageHandlers({
      listLocalOllamaModels: vi.fn(async () => []),
      logger,
      runAiChatRequest,
    })
    const postMessage = vi.fn()
    let disconnectListener: (() => void) | undefined
    const port: RuntimeStreamPort = {
      disconnect: vi.fn(),
      name: 'ai-chat-stream',
      onDisconnect: {
        addListener: (listener) => {
          disconnectListener = listener
        },
      },
      onMessage: { addListener: vi.fn() },
      postMessage,
      sender: undefined,
    }
    handlers.handleStreamPortMessage(port, { type: 'stop' })
    expect(runAiChatRequest).not.toHaveBeenCalled()
    handlers.handleStreamPortMessage(port, {
      history: [],
      prompt: '質問',
      type: 'run',
    })
    await vi.waitFor(() => {
      expect(postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'complete' }),
      )
    })
    expect(disconnectListener).toBeTypeOf('function')
  })
})

describe('capture / drag / savedTabs handlers', () => {
  it('capture handler は失敗を error へ写像する', async () => {
    const handlers = createCaptureMessageHandlers({
      handleCapturePreview: vi.fn(async () => {
        throw new Error('no preview')
      }),
      handleSaveWindowTabs: vi.fn(async () => {
        throw new Error('save failed')
      }),
    })
    const preview = vi.fn()
    handlers.capturePreview(
      { action: 'capturePreview', command: 'read' },
      { id: 1 },
      preview,
    )
    await vi.waitFor(() => {
      expect(preview).toHaveBeenCalledWith({ status: 'error' })
    })
    const save = vi.fn()
    handlers.saveAllOpenTabs({ windowId: 2 }, save)
    await vi.waitFor(() => {
      expect(save).toHaveBeenCalledWith({ status: 'error' })
    })
  })

  it('drag handler は削除失敗を error へ写像する', async () => {
    const handlers = createDragMessageHandlers({
      handleUrlDragStarted: vi.fn(),
      handleUrlDropped: vi.fn(async () => 'removed'),
      logger,
      removeUrlFromStorage: vi.fn(async () => {
        throw new Error('remove failed')
      }),
      removeUrlRecordsFromStorage: vi.fn(async () => 0),
    })
    const sendResponse = vi.fn()
    handlers.removeUrlFromStorage(
      { action: 'removeUrlFromStorage', url: 'https://example.com' },
      sendResponse,
    )
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        error: 'remove failed',
        status: 'error',
      })
    })
    const records = vi.fn()
    handlers.removeUrlRecordsFromStorage(
      { action: 'removeUrlRecordsFromStorage', urlIds: ['a'] },
      records,
    )
    await vi.waitFor(() => {
      expect(records).toHaveBeenCalledWith({
        removedCount: 0,
        status: 'removed',
      })
    })
    const dropped = vi.fn()
    handlers.urlDropped(
      {
        action: 'urlDropped',
        fromExternal: true,
        url: 'https://example.com',
      },
      7,
      dropped,
    )
    await vi.waitFor(() => {
      expect(dropped).toHaveBeenCalledWith({ status: 'removed' })
    })
  })

  it('savedTabs handler は失敗を error へ写像する', async () => {
    const handlers = createSavedTabsMessageHandlers({
      refreshSavedTabTitleIndicator: vi.fn(async () => {
        throw new Error('refresh failed')
      }),
    })
    const sendResponse = vi.fn()
    handlers.refreshNativeSavedTabTitles(sendResponse)
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({ status: 'error' })
    })
  })
})
