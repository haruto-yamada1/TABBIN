import { useMemo, useState } from 'react'

import { countImmediatelyExpiringUrls } from '@/contexts/backup/public-api'
import type { BackupImportSelection } from '@/contexts/backup/public-api'

import type { PreviewData } from './importFileDialog.helpers'

/** 取り込み直後に自動削除される URL の件数と、利用者の選択を扱う。 */
export const useImportAutoDeleteChoice = (
  comparison: PreviewData['comparison'],
  selection: BackupImportSelection,
) => {
  const [allowImmediateExpiry, setAllowImmediateExpiry] = useState(false)
  const expiringCount = useMemo(
    () =>
      comparison
        ? countImmediatelyExpiringUrls(
            {
              current: comparison.current.data,
              incoming: comparison.incoming,
              selection,
            },
            comparison.checkedAt,
          )
        : 0,
    [comparison, selection],
  )
  return {
    // 件数を表示したうえで選ばれた場合だけ、直後の自動削除を許可する。
    allowImmediateExpiry: expiringCount > 0 && allowImmediateExpiry,
    expiringCount,
    setAllowImmediateExpiry,
  }
}
