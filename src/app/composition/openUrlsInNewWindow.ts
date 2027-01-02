import { openRequestedUrls } from '@/contexts/saved-tabs/application/use-cases/OpenAllSavedUrlsUseCase'

import { createSavedTabsPorts } from './createSavedTabsPorts'

/**
 * URL を 1 つの新しいウィンドウでまとめて開き、全件開けたかを返す。
 * 開き方は保存タブの「すべて開く」と同じで、保存データは変えない。
 */
export const openUrlsInNewWindow = async (
  urls: readonly string[],
): Promise<boolean> => {
  const { failedUrls } = await openRequestedUrls(
    { mode: 'newWindow', urls },
    createSavedTabsPorts(),
  )
  return failedUrls.length === 0
}
