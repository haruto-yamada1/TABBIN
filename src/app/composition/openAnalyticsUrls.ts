import { openRequestedUrls } from '@/contexts/saved-tabs/application/use-cases/OpenAllSavedUrlsUseCase'

import { createSavedTabsPorts } from './createSavedTabsPorts'

/**
 * 分析画面の「すべて開く」。保存タブの「すべて開く」と同じ段階実行と
 * 開き方の設定で開く。ここでは保存データを変えない。
 * 中止した後の URL は、開けた URL にも失敗にも数えない。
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
): Promise<{
  readonly hasFailure: boolean
  readonly openedUrls: readonly string[]
}> => {
  const { failedUrls, openedRequestedUrls } = await openRequestedUrls(
    { mode: openInNewWindow ? 'newWindow' : 'backgroundTabs', urls },
    createSavedTabsPorts({ resolveActive: () => !openInBackground }),
    { signal },
  )
  return { hasFailure: failedUrls.length > 0, openedUrls: openedRequestedUrls }
}
