import { openRequestedUrls } from '@/contexts/saved-tabs/application/use-cases/OpenAllSavedUrlsUseCase'

import { createSavedTabsPorts } from './createSavedTabsPorts'

/**
 * 分析画面の「すべて開く」。保存タブの「すべて開く」と同じ段階実行と
 * 開き方の設定で開き、保存データは変えない。
 * 中止した後の URL は失敗に数えず、開こうとした URL を全件開けたかを返す。
 */
export const openAnalyticsUrls = async (
  urls: readonly string[],
  {
    openInBackground,
    openInNewWindow,
    signal,
  }: {
    readonly openInBackground: boolean
    readonly openInNewWindow: boolean
    readonly signal: AbortSignal
  },
): Promise<boolean> => {
  const { failedUrls } = await openRequestedUrls(
    { mode: openInNewWindow ? 'newWindow' : 'backgroundTabs', urls },
    createSavedTabsPorts({ resolveActive: () => !openInBackground }),
    { signal },
  )
  return failedUrls.length === 0
}
