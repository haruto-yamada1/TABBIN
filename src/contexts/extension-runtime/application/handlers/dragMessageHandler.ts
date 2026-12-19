import type { RuntimeLogger } from '@/contexts/extension-runtime/application/ports/RuntimeLoggerPort'
/**
 * Drag / 保存済み URL 削除用途の message handler。
 * drag の同一性・TTL 判定は注入先（url-storage と domain dragPolicy）が担い、
 * ここは typed message から保存操作への変換と error mapping だけを行う。
 */
import type { BackgroundMessage, StatusResponse } from '@/types/background'

/** Drag handler の依存。 */
export type DragMessageHandlerDeps = {
  readonly handleUrlDragStarted: (
    url: string,
    urlRecordId?: string,
    sourceTabId?: number,
    dragId?: string,
  ) => void
  readonly handleUrlDropped: (
    url: string,
    fromExternal?: boolean,
    identity?: {
      dragId?: string | undefined
      sourceTabId?: number | undefined
      urlRecordId?: string | undefined
    },
  ) => Promise<string>
  readonly logger: RuntimeLogger
  readonly removeUrlFromStorage: (
    url: string,
    urlRecordId?: string,
  ) => Promise<number>
  readonly removeUrlRecordsFromStorage: (urlIds: string[]) => Promise<number>
}

/** Drag / 削除用途の handler 集合。 */
export type DragMessageHandlers = {
  readonly removeUrlFromStorage: (
    message: Extract<BackgroundMessage, { action: 'removeUrlFromStorage' }>,
    sendResponse: (response: StatusResponse) => void,
  ) => void
  readonly removeUrlRecordsFromStorage: (
    message: Extract<
      BackgroundMessage,
      { action: 'removeUrlRecordsFromStorage' }
    >,
    sendResponse: (response: StatusResponse) => void,
  ) => void
  readonly urlDragStarted: (
    message: Extract<BackgroundMessage, { action: 'urlDragStarted' }>,
    senderTabId: number | undefined,
    sendResponse: (response: StatusResponse) => void,
  ) => void
  readonly urlDropped: (
    message: Extract<BackgroundMessage, { action: 'urlDropped' }>,
    senderTabId: number | undefined,
    sendResponse: (response: StatusResponse) => void,
  ) => void
}

/** Drag handler を依存注入で生成する。 */
export const createDragMessageHandlers = (
  deps: DragMessageHandlerDeps,
): DragMessageHandlers => ({
  removeUrlFromStorage: (message, sendResponse) => {
    deps
      .removeUrlFromStorage(message.url, message.urlRecordId)
      .then((removedCount) => {
        sendResponse({
          removedCount,
          status: removedCount > 0 ? 'removed' : 'skipped',
        })
      })
      .catch((error: unknown) => {
        sendResponse({
          error: error instanceof Error ? error.message : String(error),
          status: 'error',
        })
      })
  },
  removeUrlRecordsFromStorage: (message, sendResponse) => {
    deps
      .removeUrlRecordsFromStorage(
        Array.isArray(message.urlIds) ? message.urlIds : [],
      )
      .then((removedCount) => {
        sendResponse({
          removedCount,
          status: 'removed',
        })
      })
      .catch((error: unknown) => {
        sendResponse({
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
        })
      })
  },
  urlDragStarted: (message, senderTabId, sendResponse) => {
    deps.handleUrlDragStarted(
      message.url,
      message.urlRecordId,
      senderTabId,
      message.dragId,
    )
    sendResponse({ status: 'ok' })
  },
  urlDropped: (message, senderTabId, sendResponse) => {
    deps.logger.debug('background_url_drop_received', { url: message.url })
    const identity = {
      urlRecordId: message.urlRecordId,
      sourceTabId: senderTabId,
      dragId: message.dragId,
    }
    if (message.fromExternal === true) {
      deps
        .handleUrlDropped(message.url, message.fromExternal, identity)
        .then((status) => {
          sendResponse({ status })
        })
        .catch((error: unknown) => {
          deps.logger.error('background_url_drop_removal_failed', error)
          sendResponse({
            error: error instanceof Error ? error.message : String(error),
            status: 'error',
          })
        })
    } else {
      void deps.handleUrlDropped(message.url, false, identity)
      deps.logger.debug('background_url_drop_internal_skipped')
      sendResponse({ status: 'internal_operation' })
    }
  },
})
