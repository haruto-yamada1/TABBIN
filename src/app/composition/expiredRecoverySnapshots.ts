import { getPersistenceBootstrapRuntime } from '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime'
import { purgeExpiredRecoverySnapshots } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/purgeExpiredRecoverySnapshots'

/** 取り込み前の控えのうち、保持期限を過ぎたものを端末から消す。 */
export const purgeExpiredImportRecoverySnapshots = async (): Promise<void> =>
  purgeExpiredRecoverySnapshots(getPersistenceBootstrapRuntime(), Date.now())
