import { PersistenceUnavailableError } from '@/contexts/saved-tabs/application/errors/PersistenceUnavailableError'
import type { PersistenceOperationGatePort } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import type {
  OwnedPersistenceSnapshotReader,
  PersistenceLogicalSnapshot,
  PersistenceVersionedExpiredUrlsSnapshot,
  PersistenceV2SnapshotReaderPort,
  PersistenceVersionedSavedTabsSnapshot,
} from '@/contexts/saved-tabs/application/ports/PersistenceV2SnapshotReaderPort'
import type { ExpiredUrlRecoveryRecord } from '@/contexts/saved-tabs/domain/entities/ExpiredUrlRecovery'
import type { PersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { selectOrphanUrls } from '@/contexts/saved-tabs/domain/services/OrphanUrlSelector'
import {
  checkPersistenceIntegrity,
  hasBlockingPersistenceIntegrityIssues,
} from '@/contexts/saved-tabs/domain/services/PersistenceIntegrityChecker'
import type { StorageIntegrityReport } from '@/contexts/saved-tabs/domain/services/PersistenceIntegrityChecker'
import { canRepairPersistenceSnapshot } from '@/contexts/saved-tabs/domain/services/PersistenceSnapshotRepairer'

import type { IndexedDbConnectionManager } from './IndexedDbConnectionManager'
import {
  materializeSavedTabsSnapshot,
  queueSavedTabsRequests,
  SAVED_TABS_DOMAIN_STORE_NAMES,
} from './IndexedDbSavedTabsSnapshot'
import { waitForIndexedDbTransaction } from './IndexedDbTransaction'
import { PERSISTENCE_STORE_NAMES } from './persistenceDatabaseSchema'
import {
  decodePersistenceRecords,
  isExpiredUrlRecoveryRecord,
  isPersistenceJsonRecord,
  isPersistenceMessageRecord,
  readIndexedDbRequestResult,
} from './PersistenceRecordDecoders'
import { decodePersistenceRevision } from './PersistenceRevision'

const SAVED_TABS_STORE_NAMES = [
  ...SAVED_TABS_DOMAIN_STORE_NAMES,
  PERSISTENCE_STORE_NAMES.metadata,
] as const

const queueRevisionRequest = (transaction: IDBTransaction): IDBRequest =>
  transaction.objectStore(PERSISTENCE_STORE_NAMES.metadata).get('revision')

const BACKUP_SOURCE_STORE_NAMES = [
  ...SAVED_TABS_STORE_NAMES,
  PERSISTENCE_STORE_NAMES.conversations,
  PERSISTENCE_STORE_NAMES.messages,
  PERSISTENCE_STORE_NAMES.analyticsViews,
] as const

const decodeExpiredUrls = (
  request: IDBRequest,
): readonly ExpiredUrlRecoveryRecord[] =>
  decodePersistenceRecords(
    readIndexedDbRequestResult(request),
    isExpiredUrlRecoveryRecord,
    PERSISTENCE_STORE_NAMES.expiredUrls,
  )

const readSavedTabsSnapshot = async (
  connectionManager: IndexedDbConnectionManager,
): Promise<PersistenceVersionedSavedTabsSnapshot> => {
  const database = await connectionManager.open()
  const transaction = database.transaction(SAVED_TABS_STORE_NAMES, 'readonly')
  const requests = queueSavedTabsRequests(transaction)
  const revision = queueRevisionRequest(transaction)
  await waitForIndexedDbTransaction(transaction)

  return {
    revision: decodePersistenceRevision(readIndexedDbRequestResult(revision)),
    savedTabs: verifySavedTabsSnapshot(
      materializeSavedTabsSnapshot(requests),
      connectionManager,
    ),
  }
}

export class PersistenceSnapshotIntegrityError extends PersistenceUnavailableError {
  readonly report: StorageIntegrityReport

  constructor(report: StorageIntegrityReport) {
    super('PERSISTENCE_RECOVERY_REQUIRED', {
      canRepair: canRepairPersistenceSnapshot(report),
      message: `Persistence snapshot failed integrity validation with ${report.issues.length} issue(s).`,
    })
    this.report = report
    this.name = 'PersistenceSnapshotIntegrityError'
  }
}

type OrphanUrls = readonly PersistenceV2Snapshot['urls'][number][]

type OrphanUrlsState = {
  latest?: OrphanUrls
  readonly waiting: Set<(orphanUrls: OrphanUrls) => void>
}

/**
 * 同じ接続を使う reader が、直近の検証済み読み取りで見つけた所属のない URL。
 * 調べるためだけの読み取りを増やさないよう、画面の読み取りの検査結果を使う。
 */
const orphanUrlsStates = new WeakMap<
  IndexedDbConnectionManager,
  OrphanUrlsState
>()

const getOrphanUrlsState = (
  connectionManager: IndexedDbConnectionManager,
): OrphanUrlsState => {
  const state = orphanUrlsStates.get(connectionManager) ?? {
    waiting: new Set(),
  }
  orphanUrlsStates.set(connectionManager, state)
  return state
}

const publishOrphanUrls = (
  connectionManager: IndexedDbConnectionManager,
  orphanUrls: OrphanUrls,
): void => {
  const state = getOrphanUrlsState(connectionManager)
  state.latest = orphanUrls
  for (const resolve of state.waiting) {
    resolve(orphanUrls)
  }
  state.waiting.clear()
}

const verifySavedTabsSnapshot = (
  snapshot: PersistenceV2Snapshot,
  connectionManager: IndexedDbConnectionManager,
): PersistenceV2Snapshot => {
  const report = checkPersistenceIntegrity(snapshot)
  if (hasBlockingPersistenceIntegrityIssues(report)) {
    throw new PersistenceSnapshotIntegrityError(report)
  }

  publishOrphanUrls(connectionManager, selectOrphanUrls(snapshot, report))
  return snapshot
}

export class IndexedDbPersistenceSnapshotReader implements PersistenceV2SnapshotReaderPort {
  private readonly connectionManager: IndexedDbConnectionManager
  private readonly operationGate: PersistenceOperationGatePort

  constructor(
    connectionManager: IndexedDbConnectionManager,
    operationGate: PersistenceOperationGatePort,
  ) {
    this.connectionManager = connectionManager
    this.operationGate = operationGate
  }

  async readConsistentSnapshot(): Promise<PersistenceLogicalSnapshot> {
    return this.operationGate.runIndexedDbRead(async () => {
      const database = await this.connectionManager.open()
      const transaction = database.transaction(
        BACKUP_SOURCE_STORE_NAMES,
        'readonly',
      )
      const savedTabsRequests = queueSavedTabsRequests(transaction)
      const revision = queueRevisionRequest(transaction)
      const conversations = transaction
        .objectStore(PERSISTENCE_STORE_NAMES.conversations)
        .getAll()
      const messages = transaction
        .objectStore(PERSISTENCE_STORE_NAMES.messages)
        .getAll()
      const analyticsViews = transaction
        .objectStore(PERSISTENCE_STORE_NAMES.analyticsViews)
        .getAll()
      await waitForIndexedDbTransaction(transaction)
      const savedTabs = verifySavedTabsSnapshot(
        materializeSavedTabsSnapshot(savedTabsRequests),
        this.connectionManager,
      )

      return {
        analyticsViews: decodePersistenceRecords(
          readIndexedDbRequestResult(analyticsViews),
          isPersistenceJsonRecord,
          PERSISTENCE_STORE_NAMES.analyticsViews,
        ),
        conversations: decodePersistenceRecords(
          readIndexedDbRequestResult(conversations),
          isPersistenceJsonRecord,
          PERSISTENCE_STORE_NAMES.conversations,
        ),
        messages: decodePersistenceRecords(
          readIndexedDbRequestResult(messages),
          isPersistenceMessageRecord,
          PERSISTENCE_STORE_NAMES.messages,
        ),
        revision: decodePersistenceRevision(
          readIndexedDbRequestResult(revision),
        ),
        savedTabs,
      }
    })
  }

  /** AI履歴は会話・メッセージ・revisionのみを同一transactionで読む。 */
  async readAiConversationSnapshot(): ReturnType<
    OwnedPersistenceSnapshotReader<
      'conversations' | 'messages'
    >['readConsistentSnapshot']
  > {
    return this.operationGate.runIndexedDbRead(async () => {
      const database = await this.connectionManager.open()
      const transaction = database.transaction(
        [
          PERSISTENCE_STORE_NAMES.conversations,
          PERSISTENCE_STORE_NAMES.messages,
          PERSISTENCE_STORE_NAMES.metadata,
        ],
        'readonly',
      )
      const conversations = transaction
        .objectStore(PERSISTENCE_STORE_NAMES.conversations)
        .getAll()
      const messages = transaction
        .objectStore(PERSISTENCE_STORE_NAMES.messages)
        .getAll()
      const revision = transaction
        .objectStore(PERSISTENCE_STORE_NAMES.metadata)
        .get('revision')
      await waitForIndexedDbTransaction(transaction)
      return {
        conversations: decodePersistenceRecords(
          readIndexedDbRequestResult(conversations),
          isPersistenceJsonRecord,
          PERSISTENCE_STORE_NAMES.conversations,
        ),
        messages: decodePersistenceRecords(
          readIndexedDbRequestResult(messages),
          isPersistenceMessageRecord,
          PERSISTENCE_STORE_NAMES.messages,
        ),
        revision: decodePersistenceRevision(
          readIndexedDbRequestResult(revision),
        ),
      }
    })
  }

  /** 分析ビューは所有storeと共通revisionだけを読み、無関係なraw dataを露出しない。 */
  async readAnalyticsViewsSnapshot(): ReturnType<
    OwnedPersistenceSnapshotReader<'analyticsViews'>['readConsistentSnapshot']
  > {
    return this.operationGate.runIndexedDbRead(async () => {
      const database = await this.connectionManager.open()
      const transaction = database.transaction(
        [
          PERSISTENCE_STORE_NAMES.analyticsViews,
          PERSISTENCE_STORE_NAMES.metadata,
        ],
        'readonly',
      )
      const views = transaction
        .objectStore(PERSISTENCE_STORE_NAMES.analyticsViews)
        .getAll()
      const revision = transaction
        .objectStore(PERSISTENCE_STORE_NAMES.metadata)
        .get('revision')
      await waitForIndexedDbTransaction(transaction)
      return {
        analyticsViews: decodePersistenceRecords(
          readIndexedDbRequestResult(views),
          isPersistenceJsonRecord,
          PERSISTENCE_STORE_NAMES.analyticsViews,
        ),
        revision: decodePersistenceRevision(
          readIndexedDbRequestResult(revision),
        ),
      }
    })
  }

  /** Avoid materializing the entire saved list on unrelated browser navigations. */
  async hasAnySavedUrl(urls: ReadonlySet<string>): Promise<boolean> {
    return this.operationGate.runIndexedDbRead(async () => {
      const database = await this.connectionManager.open()
      const store = PERSISTENCE_STORE_NAMES.urls
      const transaction = database.transaction(store, 'readonly')
      const index = transaction.objectStore(store).index('normalizedUrl')
      const requests = Array.from(urls, (url) => index.getKey(url))
      await waitForIndexedDbTransaction(transaction)
      return requests.some((request) => request.result !== undefined)
    })
  }

  /**
   * 直近の検証済み読み取りで見つけた、所属のない URL を返す。
   * 自分では読まず、まだ読み取りがなければ最初の読み取りを待つ。
   */
  async waitForOrphanUrls(): Promise<OrphanUrls> {
    const { latest, waiting } = getOrphanUrlsState(this.connectionManager)
    return (
      latest ??
      new Promise((resolve) => {
        waiting.add(resolve)
      })
    )
  }

  /** 保存一覧を読まない画面でも調べられるよう、記録を読まずキーだけを照合する。 */
  async hasUrlWithoutMembership(): Promise<boolean> {
    return this.operationGate.runIndexedDbRead(async () => {
      const database = await this.connectionManager.open()
      const { memberships, urls } = PERSISTENCE_STORE_NAMES
      const transaction = database.transaction([memberships, urls], 'readonly')
      const urlKeys = transaction.objectStore(urls).getAllKeys()
      const membershipKeys = transaction.objectStore(memberships).getAllKeys()
      await waitForIndexedDbTransaction(transaction)
      // 所属のキーは [collectionId, urlId]。
      const listedUrlIds = new Set(
        membershipKeys.result.map((key) =>
          Array.isArray(key) ? key[1] : undefined,
        ),
      )
      return urlKeys.result.some((urlId) => !listedUrlIds.has(urlId))
    })
  }

  async readVerifiedSavedTabsSnapshot(): Promise<PersistenceVersionedSavedTabsSnapshot> {
    return this.operationGate.runIndexedDbRead(async () =>
      readSavedTabsSnapshot(this.connectionManager),
    )
  }

  async readExpiredUrls(): Promise<readonly ExpiredUrlRecoveryRecord[]> {
    return this.operationGate.runIndexedDbRead(async () => {
      const database = await this.connectionManager.open()
      const store = PERSISTENCE_STORE_NAMES.expiredUrls
      const transaction = database.transaction(store, 'readonly')
      const request = transaction.objectStore(store).getAll()
      await waitForIndexedDbTransaction(transaction)
      return decodeExpiredUrls(request)
    })
  }

  async readVerifiedSavedTabsWithExpiredUrls(): Promise<PersistenceVersionedExpiredUrlsSnapshot> {
    return this.operationGate.runIndexedDbRead(async () => {
      const database = await this.connectionManager.open()
      const store = PERSISTENCE_STORE_NAMES.expiredUrls
      const transaction = database.transaction(
        [...SAVED_TABS_STORE_NAMES, store],
        'readonly',
      )
      const savedTabsRequests = queueSavedTabsRequests(transaction)
      const revision = queueRevisionRequest(transaction)
      const archiveRequest = transaction.objectStore(store).getAll()
      await waitForIndexedDbTransaction(transaction)
      return {
        expiredUrls: decodeExpiredUrls(archiveRequest),
        revision: decodePersistenceRevision(
          readIndexedDbRequestResult(revision),
        ),
        savedTabs: verifySavedTabsSnapshot(
          materializeSavedTabsSnapshot(savedTabsRequests),
          this.connectionManager,
        ),
      }
    })
  }
}
