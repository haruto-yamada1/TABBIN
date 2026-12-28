/**
 * 保存済みタブ表示の更新用途の message handler。
 * タイトルインジケーター再計算の起動と応答への error mapping だけを担当する。
 */
import type { StatusResponse } from '@/types/background'
import { handlePromiseSettlement } from '@/utils/handlePromiseSettlement'

/** 保存済みタブ handler の依存。 */
export type SavedTabsMessageHandlerDeps = {
  readonly refreshSavedTabTitleIndicator: () => Promise<unknown>
}

/** 保存済みタブ用途の handler 集合。 */
export type SavedTabsMessageHandlers = {
  readonly refreshNativeSavedTabTitles: (
    sendResponse: (response: StatusResponse) => void,
  ) => void
}

/** 保存済みタブ handler を依存注入で生成する。 */
export const createSavedTabsMessageHandlers = (
  deps: SavedTabsMessageHandlerDeps,
): SavedTabsMessageHandlers => ({
  refreshNativeSavedTabTitles: (sendResponse) => {
    void handlePromiseSettlement(
      deps.refreshSavedTabTitleIndicator(),
      () => {
        sendResponse({ status: 'ok' })
      },
      () => {
        sendResponse({ status: 'error' })
      },
    )
  },
})
