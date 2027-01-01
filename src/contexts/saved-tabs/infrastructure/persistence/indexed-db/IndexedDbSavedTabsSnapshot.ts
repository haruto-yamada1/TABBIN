import type { PersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'

import { PERSISTENCE_STORE_NAMES } from './persistenceDatabaseSchema'
import {
  decodePersistenceRecords,
  isPersistenceV2Category,
  isPersistenceV2Collection,
  isPersistenceV2Group,
  isPersistenceV2Membership,
  isPersistenceV2Url,
  readIndexedDbRequestResult,
} from './PersistenceRecordDecoders'

/** 整合性検査の対象になる store。 */
export const SAVED_TABS_DOMAIN_STORE_NAMES = [
  PERSISTENCE_STORE_NAMES.urls,
  PERSISTENCE_STORE_NAMES.collections,
  PERSISTENCE_STORE_NAMES.memberships,
  PERSISTENCE_STORE_NAMES.categories,
  PERSISTENCE_STORE_NAMES.groups,
] as const

export const queueSavedTabsRequests = (transaction: IDBTransaction) => ({
  categories: transaction
    .objectStore(PERSISTENCE_STORE_NAMES.categories)
    .getAll(),
  collections: transaction
    .objectStore(PERSISTENCE_STORE_NAMES.collections)
    .getAll(),
  groups: transaction.objectStore(PERSISTENCE_STORE_NAMES.groups).getAll(),
  memberships: transaction
    .objectStore(PERSISTENCE_STORE_NAMES.memberships)
    .getAll(),
  urls: transaction.objectStore(PERSISTENCE_STORE_NAMES.urls).getAll(),
})

/** 記録の形だけを検証する。記録どうしの整合性は呼び出し側で検査する。 */
export const materializeSavedTabsSnapshot = (
  requests: ReturnType<typeof queueSavedTabsRequests>,
): PersistenceV2Snapshot => ({
  categories: decodePersistenceRecords(
    readIndexedDbRequestResult(requests.categories),
    isPersistenceV2Category,
    PERSISTENCE_STORE_NAMES.categories,
  ),
  collections: decodePersistenceRecords(
    readIndexedDbRequestResult(requests.collections),
    isPersistenceV2Collection,
    PERSISTENCE_STORE_NAMES.collections,
  ),
  groups: decodePersistenceRecords(
    readIndexedDbRequestResult(requests.groups),
    isPersistenceV2Group,
    PERSISTENCE_STORE_NAMES.groups,
  ),
  memberships: decodePersistenceRecords(
    readIndexedDbRequestResult(requests.memberships),
    isPersistenceV2Membership,
    PERSISTENCE_STORE_NAMES.memberships,
  ),
  urls: decodePersistenceRecords(
    readIndexedDbRequestResult(requests.urls),
    isPersistenceV2Url,
    PERSISTENCE_STORE_NAMES.urls,
  ),
})
