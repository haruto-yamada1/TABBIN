import { getPersistenceBootstrapRuntime } from '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime'
import { repairSavedTabs } from '@/contexts/saved-tabs/infrastructure/composition/repairSavedTabs'

import { exportSavedTabsRecoveryData } from './persistenceRecoveryExport'

/** 修復前のデータを書き出してから修復する。書き出せなければ何も変更しない。 */
export const repairSavedTabsData = async (): Promise<void> => {
  await exportSavedTabsRecoveryData()
  await repairSavedTabs(getPersistenceBootstrapRuntime())
}
