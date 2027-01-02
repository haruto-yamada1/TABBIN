import { getPersistenceBootstrapRuntime } from '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime'
import { repairSavedTabs } from '@/contexts/saved-tabs/infrastructure/composition/repairSavedTabs'
import { repairSavedTabsOrder } from '@/contexts/saved-tabs/infrastructure/composition/repairSavedTabsOrder'

/**
 * 保存データを修復する。ブラウザーがファイルを保存し終えたかは検知できないため、
 * 書き出しと保存の確認を利用者が済ませてから呼ぶこと。
 */
export const repairSavedTabsData = async (): Promise<void> => {
  await repairSavedTabs(getPersistenceBootstrapRuntime())
}

/**
 * 拡張機能の更新時に、番号が重なった並び順を直す (#1316)。並び順のほかは
 * 変えないため、利用者の確認は要らない。保存データを使える状態になってから始める。
 */
export const repairSavedTabsOrderAfterUpdate = async (): Promise<boolean> => {
  const runtime = getPersistenceBootstrapRuntime()
  await runtime.bootstrap.ready()
  return repairSavedTabsOrder(runtime)
}
