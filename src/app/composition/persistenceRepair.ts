import { getPersistenceBootstrapRuntime } from '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime'
import { repairSavedTabs } from '@/contexts/saved-tabs/infrastructure/composition/repairSavedTabs'

/**
 * 保存データを修復する。ブラウザーがファイルを保存し終えたかは検知できないため、
 * 書き出しと保存の確認を利用者が済ませてから呼ぶこと。
 */
export const repairSavedTabsData = async (): Promise<void> => {
  await repairSavedTabs(getPersistenceBootstrapRuntime())
}
