/**
 * メッセージハンドラーの配線モジュール。
 *
 * 実処理は Extension Runtime Context の用途別 handler と dispatcher
 * （`@/contexts/extension-runtime/public-api`）へ移行済みで、本ファイルは
 * 既存の background 実装と Chrome adapter を dispatcher へ接続するだけの
 * 役割を持つ。sender 検証は従来どおり
 * `isTrustedExtensionPageSender` / `linkCaptureSenderOrigin` を注入し、
 * trust boundary の判定条件は変更していない。
 */

import { createBackgroundMessageDispatcher } from '@/contexts/extension-runtime/application/BackgroundMessageDispatcher'
import { createAiChatMessageHandlers } from '@/contexts/extension-runtime/application/handlers/aiChatMessageHandler'
import { createCaptureMessageHandlers } from '@/contexts/extension-runtime/application/handlers/captureMessageHandler'
import { createDragMessageHandlers } from '@/contexts/extension-runtime/application/handlers/dragMessageHandler'
import { createExpiryMessageHandlers } from '@/contexts/extension-runtime/application/handlers/expiryMessageHandler'
import { createSavedTabsMessageHandlers } from '@/contexts/extension-runtime/application/handlers/savedTabsMessageHandler'
import { createChromeAlarmPort } from '@/contexts/extension-runtime/infrastructure/chrome/ChromeAlarmPort'
import { createChromeMessagingPort } from '@/contexts/extension-runtime/infrastructure/chrome/ChromeMessagingPort'
import { createSystemClockPort } from '@/contexts/extension-runtime/infrastructure/chrome/SystemClockPort'
import {
  listLocalOllamaModels,
  runAiChatRequest,
} from '@/lib/background/ai-chat'
import {
  checkAndRemoveExpiredTabs,
  getExpirationPeriodMs,
  isAutoDeletePeriod,
  updateTabTimestamps,
} from '@/lib/background/expired-tabs'
import {
  handleCapturePreview,
  handleSaveWindowTabs,
} from '@/lib/background/extension-actions'
import {
  handleLinkCaptureMessage,
  linkCaptureSenderOrigin,
} from '@/lib/background/link-capture'
import { refreshSavedTabTitleIndicator } from '@/lib/background/saved-tab-title-indicator'
import {
  handleUrlDragStarted,
  handleUrlDropped,
  removeUrlFromStorage,
  removeUrlRecordsFromStorage,
} from '@/lib/background/url-storage'
import { isTrustedExtensionPageSender } from '@/lib/browser/trusted-extension-sender'
import { logger } from '@/lib/logging/logger'

/**
 * メッセージリスナーを設定する。
 * dispatcher を MessagingPort（Chrome adapter）へ登録する配線のみを行う。
 */
const setupMessageListener = (): void => {
  const messagingPort = createChromeMessagingPort()
  const dispatcher = createBackgroundMessageDispatcher({
    aiChat: createAiChatMessageHandlers({
      listLocalOllamaModels,
      logger,
      // oxlint-disable-next-line typescript/promise-function-async -- 内側の Promise をそのまま返し、stream の abort 判定へ余分な microtask を挟まないため
      runAiChatRequest: (input, options) =>
        runAiChatRequest(
          {
            prompt: input.prompt,
            history: input.history.map((historyItem) => ({
              role: historyItem.role,
              content: historyItem.content,
              ...(historyItem.attachments !== undefined
                ? { attachments: [...historyItem.attachments] }
                : {}),
            })),
            ...(input.attachments !== undefined
              ? { attachments: [...input.attachments] }
              : {}),
          },
          {
            ...(options?.onStepUpdate
              ? {
                  onStepUpdate: (stepUpdate) => {
                    options.onStepUpdate?.({
                      reasoning: stepUpdate.reasoning,
                      toolTraces: stepUpdate.toolTraces,
                    })
                  },
                }
              : {}),
            ...(options?.signal ? { signal: options.signal } : {}),
          },
        ),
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
      alarmPort: createChromeAlarmPort(),
      checkAndRemoveExpiredTabs,
      clock: createSystemClockPort(),
      getExpirationPeriodMs,
      isAutoDeletePeriod,
      logger,
      updateTabTimestamps,
    }),
    handleLinkCaptureMessage,
    isTrustedExtensionPageSender: (sender, previewPath) =>
      isTrustedExtensionPageSender(sender, chrome.runtime, previewPath),
    linkCaptureSenderOrigin: (sender) =>
      linkCaptureSenderOrigin(sender, chrome.runtime.id),
    logger,
    savedTabs: createSavedTabsMessageHandlers({
      refreshSavedTabTitleIndicator,
    }),
  })
  messagingPort.onMessageAddListener(dispatcher.handleMessage)
  messagingPort.onConnectAddListener(dispatcher.handleConnect)
}

export { setupMessageListener }
