import { assertReadableConversations } from '@/contexts/ai-chat/public-api'
import { assertReadableSavedTabs } from '@/contexts/saved-tabs/public-api'

import type { BackupDataV2 } from './BackupV2Schema'

/**
 * 取り込んだ後に、各画面が読み込めるデータかを、読み込み側と同じ関数で確かめる。
 *
 * ファイルの内容だけを検査する。`BackupDataV2Schema` に含めると、手元のデータが
 * すでに読み込めない利用者が控えを作れず、正しいバックアップも取り込めなくなる。
 */
export const assertReadableBackupData = (data: BackupDataV2): void => {
  assertReadableSavedTabs(data.savedTabs)
  assertReadableConversations(data)
}
