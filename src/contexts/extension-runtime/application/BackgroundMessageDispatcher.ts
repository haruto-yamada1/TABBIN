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

/**
 * 用途別グループが担当する action。グループの switch はこの型に対して
 * 網羅的にし、default は置かない。グループから action を外すと、switch
 * の末尾へ到達できて boolean を返せなくなるためコンパイルエラーになる。
 * 旧実装は action 名の列挙だけの検査と default への委譲だったため、
 * グループから handler を消しても黙って未処理になっていた。
 */
export type CaptureAndSavedTabsAction =
  | 'capturePreview'
  | 'refreshNativeSavedTabTitles'
  | 'saveAllOpenTabs'
export type DragAction =
  | 'urlDragStarted'
  | 'urlDropped'
  | 'removeUrlFromStorage'
  | 'removeUrlRecordsFromStorage'
export type ExpiryAndAiChatAction =
  | 'calculateTimeRemaining'
  | 'checkExpiredTabs'
  | 'updateTabTimestamps'
  | 'getAlarmStatus'
  | 'listOllamaModels'
  | 'runAiChat'

/** 3グループの和集合。BackgroundMessage の全 action と一致する。 */
export type DispatchedAction =
  | CaptureAndSavedTabsAction
  | DragAction
  | ExpiryAndAiChatAction

type AssertNever<T extends never> = T
/**
 * 3グループの和集合が全 action を覆うことのコンパイル時検査。グループから
 * action を外すと Exclude が never ではなくなり、ここでコンパイルエラーになる。
 */
export type DispatchedActionCoverage = AssertNever<
  Exclude<BackgroundMessage['action'], DispatchedAction>
>

type CaptureAndSavedTabsMessage = Extract<
  BackgroundMessage,
  { action: CaptureAndSavedTabsAction }
>
type DragMessage = Extract<BackgroundMessage, { action: DragAction }>
type ExpiryAndAiChatMessage = Extract<
  BackgroundMessage,
  { action: ExpiryAndAiChatAction }
>

const dispatchCaptureAndSavedTabs = (
  deps: BackgroundMessageDispatcherDeps,
  typedMessage: CaptureAndSavedTabsMessage,
  sender: RuntimeMessageSender,
  sendResponse: RuntimeSendResponse,
): boolean => {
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
      // case を外すと typedMessage が never ではなくなり、satisfies で
      // コンパイルエラーになる。到達不能のはずだが、実行時は throw する。
      throw new Error(
        `Unhandled background message action: ${String(typedMessage satisfies never)}`,
      )
    }
  }
}

const dispatchDrag = (
  deps: BackgroundMessageDispatcherDeps,
  typedMessage: DragMessage,
  sender: RuntimeMessageSender,
  sendResponse: RuntimeSendResponse,
): boolean => {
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
      // case を外すと typedMessage が never ではなくなり、satisfies で
      // コンパイルエラーになる。到達不能のはずだが、実行時は throw する。
      throw new Error(
        `Unhandled background message action: ${String(typedMessage satisfies never)}`,
      )
    }
  }
}

const dispatchExpiryAndAiChat = (
  deps: BackgroundMessageDispatcherDeps,
  typedMessage: ExpiryAndAiChatMessage,
  sender: RuntimeMessageSender,
  sendResponse: RuntimeSendResponse,
): boolean => {
  void sender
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
      // case を外すと typedMessage が never ではなくなり、satisfies で
      // コンパイルエラーになる。到達不能のはずだが、実行時は throw する。
      throw new Error(
        `Unhandled background message action: ${String(typedMessage satisfies never)}`,
      )
    }
  }
}

/** dispatcher を依存注入で生成する。 */
export const createBackgroundMessageDispatcher = (
  deps: BackgroundMessageDispatcherDeps,
): BackgroundMessageDispatcher => {
  const dispatch: DispatchFunction = (typedMessage, sender, sendResponse) => {
    // 振り分け自体も全 action を網羅する switch で行う。各 case は担当
    // グループへ narrowed なメッセージを渡すため、グループから case を
    // 消すとグループ側の switch が、ここから case を消すとここの switch
    // が、それぞれ末尾到達でコンパイルエラーになる。default は置かない。
    switch (typedMessage.action) {
      case 'capturePreview':
      case 'refreshNativeSavedTabTitles':
      case 'saveAllOpenTabs': {
        return dispatchCaptureAndSavedTabs(
          deps,
          typedMessage,
          sender,
          sendResponse,
        )
      }
      case 'urlDragStarted':
      case 'urlDropped':
      case 'removeUrlFromStorage':
      case 'removeUrlRecordsFromStorage': {
        return dispatchDrag(deps, typedMessage, sender, sendResponse)
      }
      case 'calculateTimeRemaining':
      case 'checkExpiredTabs':
      case 'updateTabTimestamps':
      case 'getAlarmStatus':
      case 'listOllamaModels':
      case 'runAiChat': {
        return dispatchExpiryAndAiChat(deps, typedMessage, sender, sendResponse)
      }
      default: {
        throw new Error(
          `Unhandled background message action: ${String(typedMessage satisfies never)}`,
        )
      }
    }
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
