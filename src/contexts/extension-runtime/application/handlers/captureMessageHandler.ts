import type { RuntimeSendResponse } from '@/contexts/extension-runtime/application/ports/RuntimePorts'
/**
 * Capture 用途の message handler。
 * capture preview と「開いているタブを全て保存」だけを担当し、
 * 保存本体は注入された関数へ委ねる。保存成功の確認より前にタブを閉じる
 * 判断はここでは行わない（closeTargetIds の契約は保存側が維持する）。
 */
import type { BackgroundMessage, StatusResponse } from '@/types/background'
import { handlePromiseSettlement } from '@/utils/handlePromiseSettlement'

/** Capture handler の依存。実装は wiring 側が既存 capture フローへ接続する。 */
export type CaptureMessageHandlerDeps = {
  readonly handleCapturePreview: (
    command: Extract<
      BackgroundMessage,
      { action: 'capturePreview' }
    >['command'],
    tabId: number | undefined,
  ) => Promise<unknown>
  readonly handleSaveWindowTabs: (options: {
    windowId?: number | undefined
  }) => Promise<unknown>
}

/** Capture 用途の handler 集合。 */
export type CaptureMessageHandlers = {
  readonly capturePreview: (
    message: Extract<BackgroundMessage, { action: 'capturePreview' }>,
    senderTab: { id?: number | undefined } | undefined,
    sendResponse: RuntimeSendResponse,
  ) => void
  readonly saveAllOpenTabs: (
    senderTab: { windowId?: number | undefined } | undefined,
    sendResponse: (response: StatusResponse) => void,
  ) => void
}

/** Capture handler を依存注入で生成する。 */
export const createCaptureMessageHandlers = (
  deps: CaptureMessageHandlerDeps,
): CaptureMessageHandlers => ({
  capturePreview: (message, senderTab, sendResponse) => {
    void handlePromiseSettlement(
      deps.handleCapturePreview(message.command, senderTab?.id),
      sendResponse,
      () => {
        sendResponse({ status: 'error' })
      },
    )
  },
  saveAllOpenTabs: (senderTab, sendResponse) => {
    void handlePromiseSettlement(
      deps.handleSaveWindowTabs({ windowId: senderTab?.windowId }),
      () => {
        sendResponse({ status: 'ok' })
      },
      () => {
        sendResponse({ status: 'error' })
      },
    )
  },
})
