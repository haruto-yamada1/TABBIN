import type { CapturePreviewResult } from '@/types/capture-preview'

/**
 * 保存結果の件数と、元のタイトルを確認できず保存しなかった理由を返す (#1276)。
 * 確認画面・開いているタブ画面・通知で同じ文面にする。
 */
export const formatCaptureResult = (
  translate: (key: string, values: Record<string, string>) => string,
  result: CapturePreviewResult,
): string => {
  const lines = [
    translate('capturePreview.result', {
      saved: String(result.saved),
      failed: String(result.failed),
      skipped: String(result.skipped),
      closed: String(result.closed),
    }),
  ]
  if (result.unverifiedTitle > 0) {
    lines.push(
      translate('background.saveTabs.unverifiedTitleSummary', {
        count: String(result.unverifiedTitle),
      }),
    )
  }
  return lines.join('\n')
}
