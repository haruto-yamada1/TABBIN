/**
 * Background message dispatcher。
 * 役割は sender 検証 → runtime schema parse → typed dispatch → error mapping
 * のみに限定し、個別の業務処理は用途別 handler へ委譲する。sender 検証は
 * wiring 側が注入する既存の trust boundary 関数をそのまま使い、判定条件は
 * ここでは一切変更しない。
 */
import {
  AI_CHAT_STREAM_PORT_NAME,
  backgroundMessageSchema,
  messageActionSchema,
} from '@/types/background'
import type { BackgroundMessage } from '@/types/background'
import { CAPTURE_PREVIEW_PATH } from '@/types/capture-preview'
import {
  emptyLinkCaptureResponse,
  isLinkCaptureAction,
  linkCaptureMessageSchema,
} from '@/types/link-capture'
import type { LinkCaptureMessage } from '@/types/link-capture'
import { handlePromiseSettlement } from '@/utils/handlePromiseSettlement'

import type { AiChatMessageHandlers } from './handlers/aiChatMessageHandler'
import type { CaptureMessageHandlers } from './handlers/captureMessageHandler'
import type { DragMessageHandlers } from './handlers/dragMessageHandler'
import type { ExpiryMessageHandlers } from './handlers/expiryMessageHandler'
import type { SavedTabsMessageHandlers } from './handlers/savedTabsMessageHandler'
import type { RuntimeLogger } from './ports/RuntimeLoggerPort'
import type {
  RuntimeMessageListener,
  RuntimeMessageSender,
  RuntimeSendResponse,
  RuntimeStreamPort,
} from './ports/RuntimePorts'

/** dispatcher の依存。検証関数と用途別 handler を wiring 側が注入する。 */
export type BackgroundMessageDispatcherDeps = {
  readonly aiChat: AiChatMessageHandlers
  readonly capture: CaptureMessageHandlers
  readonly drag: DragMessageHandlers
  readonly expiry: ExpiryMessageHandlers
  readonly handleLinkCaptureMessage: (
    message: LinkCaptureMessage,
    sender: unknown,
  ) => Promise<unknown>
  readonly isTrustedExtensionPageSender: (
    sender: unknown,
    previewPath?: string,
  ) => boolean
  readonly linkCaptureSenderOrigin: (sender: unknown) => string | null
  readonly logger: RuntimeLogger
  readonly savedTabs: SavedTabsMessageHandlers
}

/** dispatcher 本体。message listener と stream port listener を提供する。 */
export type BackgroundMessageDispatcher = {
  readonly handleConnect: (port: RuntimeStreamPort) => void
  readonly handleMessage: RuntimeMessageListener
}

type ParseResult =
  | { readonly message: BackgroundMessage; readonly status: 'valid' }
  | { readonly action: string; readonly status: 'unknown_action' }
  | { readonly status: 'invalid_message' }

const parseBackgroundMessage = (message: unknown): ParseResult => {
  if (typeof message !== 'object' || message === null) {
    return { status: 'invalid_message' }
  }
  const action: unknown = Reflect.get(message, 'action')
  if (typeof action !== 'string') {
    return { status: 'invalid_message' }
  }
  if (!messageActionSchema.safeParse(action).success) {
    return { action, status: 'unknown_action' }
  }
  const result = backgroundMessageSchema.safeParse(message)
  if (!result.success) {
    return { status: 'invalid_message' }
  }
  return { message: result.data, status: 'valid' }
}

const handleLinkCapture = (
  deps: BackgroundMessageDispatcherDeps,
  message: unknown,
  sender: RuntimeMessageSender,
  sendResponse: RuntimeSendResponse,
): boolean => {
  const origin = deps.linkCaptureSenderOrigin(sender)
  if (origin === null || origin === '') {
    sendResponse(emptyLinkCaptureResponse('forbidden'))
    return false
  }
  const capture = linkCaptureMessageSchema.safeParse(message)
  if (!capture.success) {
    sendResponse(emptyLinkCaptureResponse('invalid_message'))
    return false
  }
  void handlePromiseSettlement(
    deps.handleLinkCaptureMessage(capture.data, sender),
    sendResponse,
    () => {
      sendResponse(emptyLinkCaptureResponse('error'))
    },
  )
  return true
}

type DispatchFunction = (
  typedMessage: BackgroundMessage,
  sender: RuntimeMessageSender,
  sendResponse: RuntimeSendResponse,
) => boolean

const parseAndDispatch = (input: {
  deps: BackgroundMessageDispatcherDeps
  dispatch: DispatchFunction
  message: unknown
  sender: RuntimeMessageSender
  sendResponse: RuntimeSendResponse
}): boolean => {
  const { deps, dispatch, message, sender, sendResponse } = input
  const isPreviewRequest =
    typeof message === 'object' &&
    message !== null &&
    Reflect.get(message, 'action') === 'capturePreview'
  if (
    !deps.isTrustedExtensionPageSender(
      sender,
      isPreviewRequest ? CAPTURE_PREVIEW_PATH : undefined,
    )
  ) {
    deps.logger.warn('background_message_rejected', {
      errorCode: 'UNTRUSTED_SENDER',
    })
    sendResponse({ status: 'forbidden' })
    return false
  }
  const parsedMessage = parseBackgroundMessage(message)
  if (parsedMessage.status === 'invalid_message') {
    deps.logger.warn('background_message_rejected', {
      errorCode: 'INVALID_MESSAGE',
    })
    sendResponse({ status: 'invalid_message' })
    return false
  }
  if (parsedMessage.status === 'unknown_action') {
    deps.logger.warn('background_message_rejected', {
      errorCode: 'UNKNOWN_ACTION',
    })
    sendResponse({ status: 'unknown_action' })
    return false
  }
  const typedMessage = parsedMessage.message
  deps.logger.info('background_message_received', {
    action: typedMessage.action,
  })
  return dispatch(typedMessage, sender, sendResponse)
}

type GroupDispatchFunction = (
  deps: BackgroundMessageDispatcherDeps,
  typedMessage: BackgroundMessage,
  sender: RuntimeMessageSender,
  sendResponse: RuntimeSendResponse,
) => boolean | undefined

const dispatchCaptureAndSavedTabs: GroupDispatchFunction = (
  deps,
  typedMessage,
  sender,
  sendResponse,
) => {
  // oxlint-disable-next-line typescript/switch-exhaustiveness-check -- 用途別 group は担当 action だけを処理し、残りは default で次 group へ委ねる
  switch (typedMessage.action) {
    case 'capturePreview': {
      deps.capture.capturePreview(typedMessage, sender.tab, sendResponse)
      return true
    }
    case 'refreshNativeSavedTabTitles': {
      deps.savedTabs.refreshNativeSavedTabTitles(sendResponse)
      return true
    }
    case 'saveAllOpenTabs': {
      deps.capture.saveAllOpenTabs(sender.tab, sendResponse)
      return true
    }
    default: {
      return undefined
    }
  }
}

const dispatchDrag: GroupDispatchFunction = (
  deps,
  typedMessage,
  sender,
  sendResponse,
) => {
  // oxlint-disable-next-line typescript/switch-exhaustiveness-check -- 用途別 group は担当 action だけを処理し、残りは default で次 group へ委ねる
  switch (typedMessage.action) {
    case 'urlDragStarted': {
      deps.drag.urlDragStarted(typedMessage, sender.tab?.id, sendResponse)
      return true
    }
    case 'urlDropped': {
      deps.drag.urlDropped(typedMessage, sender.tab?.id, sendResponse)
      return true
    }
    case 'removeUrlFromStorage': {
      deps.drag.removeUrlFromStorage(typedMessage, sendResponse)
      return true
    }
    case 'removeUrlRecordsFromStorage': {
      deps.drag.removeUrlRecordsFromStorage(typedMessage, sendResponse)
      return true
    }
    default: {
      return undefined
    }
  }
}

const dispatchExpiryAndAiChat: GroupDispatchFunction = (
  deps,
  typedMessage,
  sender,
  sendResponse,
) => {
  void sender
  // oxlint-disable-next-line typescript/switch-exhaustiveness-check -- 用途別 group は担当 action だけを処理し、残りは default で次 group へ委ねる
  switch (typedMessage.action) {
    case 'calculateTimeRemaining': {
      deps.expiry.calculateTimeRemaining(typedMessage, sendResponse)
      return true
    }
    case 'checkExpiredTabs': {
      deps.expiry.checkExpiredTabs(typedMessage, sendResponse)
      return true
    }
    case 'updateTabTimestamps': {
      deps.expiry.updateTabTimestamps(
        typedMessage.period !== undefined
          ? { action: 'updateTabTimestamps', period: typedMessage.period }
          : { action: 'updateTabTimestamps' },
        sendResponse,
      )
      return true
    }
    case 'getAlarmStatus': {
      deps.expiry.getAlarmStatus(sendResponse)
      return true
    }
    case 'listOllamaModels': {
      deps.aiChat.listOllamaModels(sendResponse)
      return true
    }
    case 'runAiChat': {
      deps.aiChat.runAiChat(typedMessage, sendResponse)
      return true
    }
    default: {
      return undefined
    }
  }
}

const GROUP_DISPATCHERS: readonly GroupDispatchFunction[] = [
  dispatchCaptureAndSavedTabs,
  dispatchDrag,
  dispatchExpiryAndAiChat,
]

/**
 * 全 action がいずれかの用途別 group に割り当てられていることの
 * コンパイル時検査。スキーマに action が追加されたら、ここへ case を
 * 足すまでコンパイルエラーになる（never 検査）。
 */
const assertAllActionsDispatched = (
  action: BackgroundMessage['action'],
): void => {
  switch (action) {
    case 'calculateTimeRemaining':
    case 'capturePreview':
    case 'checkExpiredTabs':
    case 'getAlarmStatus':
    case 'listOllamaModels':
    case 'refreshNativeSavedTabTitles':
    case 'removeUrlFromStorage':
    case 'removeUrlRecordsFromStorage':
    case 'runAiChat':
    case 'saveAllOpenTabs':
    case 'updateTabTimestamps':
    case 'urlDragStarted':
    case 'urlDropped': {
      return
    }
    default: {
      const exhaustiveCheck: never = action
      throw new Error(
        `Unhandled background message action: ${String(exhaustiveCheck)}`,
      )
    }
  }
}

/** dispatcher を依存注入で生成する。 */
export const createBackgroundMessageDispatcher = (
  deps: BackgroundMessageDispatcherDeps,
): BackgroundMessageDispatcher => {
  const dispatch: DispatchFunction = (typedMessage, sender, sendResponse) => {
    assertAllActionsDispatched(typedMessage.action)
    for (const groupDispatch of GROUP_DISPATCHERS) {
      const result = groupDispatch(deps, typedMessage, sender, sendResponse)
      if (result !== undefined) {
        return result
      }
    }
    // 全 action はいずれかの用途別 group が処理する。到達した場合は
    // group 側の網羅性が崩れているため、応答せず false を返す。
    return false
  }

  return {
    handleConnect: (port) => {
      if (port.name !== AI_CHAT_STREAM_PORT_NAME) {
        return
      }
      if (!deps.isTrustedExtensionPageSender(port.sender)) {
        deps.logger.warn('background_port_rejected', {
          errorCode: 'UNTRUSTED_SENDER',
        })
        port.disconnect()
        return
      }
      port.onMessage.addListener((message: unknown) => {
        deps.aiChat.handleStreamPortMessage(port, message)
      })
    },
    handleMessage: (message, sender, sendResponse) => {
      if (isLinkCaptureAction(message)) {
        return handleLinkCapture(deps, message, sender, sendResponse)
      }
      return parseAndDispatch({
        deps,
        dispatch,
        message,
        sender,
        sendResponse,
      })
    },
  }
}
