import { describe, expect, it } from 'vitest'

import { formatCaptureResult } from './captureResultMessage'
import { getMessage } from './language'

const result = { closed: 1, failed: 2, saved: 3, skipped: 4 }

describe('formatCaptureResult (#1276)', () => {
  it.each([
    [
      'ja',
      '保存 3 件 · 失敗 2 件 · 未処理 4 件 · 閉鎖 1 件',
      '1個のタブは、休止中などの理由で元のタイトルを確認できないため保存せず、開いたままにしました。タブを表示してから、もう一度保存してください。',
    ],
    [
      'en',
      'Saved: 3 · Failed: 2 · Skipped: 4 · Closed: 1',
      'Not saved and left open: 1. TABBIN could not confirm the original titles, for example because the tabs are inactive. Open those tabs, then save again.',
    ],
  ] as const)(
    '確認できないタブがあるときだけ、件数の次の行に理由を添える: %s',
    (language, counts, reason) => {
      const translate = (key: string, values: Record<string, string>) =>
        getMessage(language, key, undefined, values)

      expect(
        formatCaptureResult(translate, { ...result, unverifiedTitle: 0 }),
      ).toBe(counts)
      expect(
        formatCaptureResult(translate, { ...result, unverifiedTitle: 1 }),
      ).toBe(`${counts}\n${reason}`)
    },
  )
})
