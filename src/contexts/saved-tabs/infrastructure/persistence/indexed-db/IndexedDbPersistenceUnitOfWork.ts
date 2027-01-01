import { PersistenceCommitIntegrityError } from '@/contexts/saved-tabs/application/errors/PersistenceCommitIntegrityError'
import type { PersistenceOperationGatePort } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import type {
  PersistenceChangeScope,
  PersistenceCommitOptions,
  PersistenceCommitResult,
  PersistenceV2UnitOfWorkPort,
  PersistenceV2WritePlan,
} from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import { PersistenceRevisionConflictError } from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import {
  checkPersistenceIntegrity,
  hasBlockingPersistenceIntegrityIssues,
} from '@/contexts/saved-tabs/domain/services/PersistenceIntegrityChecker'
import { isJsonValue } from '@/lib/persistence/jsonValue'

import type { IndexedDbConnectionManager } from './IndexedDbConnectionManager'
import { toIndexedDbError } from './IndexedDbError'
import {
  materializeSavedTabsSnapshot,
  queueSavedTabsRequests,
  SAVED_TABS_DOMAIN_STORE_NAMES,
} from './IndexedDbSavedTabsSnapshot'
import { queueIndexedDbTransaction } from './IndexedDbTransaction'
import { PERSISTENCE_STORE_NAMES } from './persistenceDatabaseSchema'
import type { PersistenceStoreName } from './persistenceDatabaseSchema'
import { readIndexedDbRequestResult } from './PersistenceRecordDecoders'
import { decodePersistenceRevision } from './PersistenceRevision'

const PLAN_STORE_NAMES = {
  analyticsViews: PERSISTENCE_STORE_NAMES.analyticsViews,
  categories: PERSISTENCE_STORE_NAMES.categories,
  collections: PERSISTENCE_STORE_NAMES.collections,
  conversations: PERSISTENCE_STORE_NAMES.conversations,
  expiredUrls: PERSISTENCE_STORE_NAMES.expiredUrls,
  groups: PERSISTENCE_STORE_NAMES.groups,
  memberships: PERSISTENCE_STORE_NAMES.memberships,
  messages: PERSISTENCE_STORE_NAMES.messages,
  recoverySnapshots: PERSISTENCE_STORE_NAMES.recoverySnapshots,
  urls: PERSISTENCE_STORE_NAMES.urls,
} as const satisfies Record<keyof PersistenceV2WritePlan, PersistenceStoreName>

const PLAN_KEYS = [
  'analyticsViews',
  'categories',
  'collections',
  'conversations',
  'expiredUrls',
  'groups',
  'memberships',
  'messages',
  'recoverySnapshots',
  'urls',
] as const satisfies readonly (keyof PersistenceV2WritePlan)[]

type UnknownMutation = {
  readonly delete?: readonly unknown[]
  readonly put?: readonly unknown[]
}

const hasChanges = (mutation: UnknownMutation | undefined): boolean =>
  Boolean(mutation?.put?.length) || Boolean(mutation?.delete?.length)

const toIndexedDbKey = (key: unknown): IDBValidKey => {
  if (
    typeof key === 'number' ||
    typeof key === 'string' ||
    key instanceof Date
  ) {
    return key
  }
  if (Array.isArray(key)) {
    return key.map(toIndexedDbKey)
  }

  throw new TypeError('Persistence delete key is not a valid IndexedDB key.')
}

const queueMutation = (
  store: IDBObjectStore,
  mutation: UnknownMutation | undefined,
): void => {
  // Release unique index entries before inserting their replacements (e.g. Undo
  // restoring an older collection ID for a domain recreated after deletion).
  // Both phases remain inside the same transaction and roll back together.
  for (const key of mutation?.delete ?? []) {
    store.delete(toIndexedDbKey(key))
  }
  for (const value of mutation?.put ?? []) {
    store.put(value)
  }
}

const changedScopeForPlanKey = (
  key: keyof PersistenceV2WritePlan,
): PersistenceChangeScope => (key === 'messages' ? 'conversations' : key)

const collectPlan = (plan: PersistenceV2WritePlan) => {
  const entries = PLAN_KEYS.filter((key) => hasChanges(plan[key]))
  const storeNames = entries.map((key) => PLAN_STORE_NAMES[key])
  const changedScopes = [
    ...new Set(entries.map(changedScopeForPlanKey)),
  ].toSorted((left, right) => left.localeCompare(right))

  return { changedScopes, entries, storeNames }
}

const assertJsonSafeValues = (plan: PersistenceV2WritePlan): void => {
  for (const key of PLAN_KEYS) {
    for (const record of plan[key]?.put ?? []) {
      if (!isJsonValue(record)) {
        throw new PersistenceWritePlanValidationError(key)
      }
    }
  }
}

const savedTabsDomainStoreNames: ReadonlySet<PersistenceStoreName> = new Set(
  SAVED_TABS_DOMAIN_STORE_NAMES,
)

const assertReadableAfterCommit = (
  requests: ReturnType<typeof queueSavedTabsRequests>,
): void => {
  let snapshot: ReturnType<typeof materializeSavedTabsSnapshot>
  try {
    snapshot = materializeSavedTabsSnapshot(requests)
  } catch (error) {
    throw new PersistenceCommitIntegrityError({ cause: error })
  }
  const report = checkPersistenceIntegrity(snapshot)
  if (hasBlockingPersistenceIntegrityIssues(report)) {
    throw new PersistenceCommitIntegrityError({ report })
  }
}

/**
 * 書き込み後の状態を同じ transaction 内で読み直し、読み込み時と同じ検査に
 * 失敗するなら全体を取り消す。use case ごとの検査漏れをここで塞ぐ (#1268)。
 */
const queueIntegrityCheck = (
  transaction: IDBTransaction,
  abortWithError: (error: unknown) => void,
): void => {
  const requests = queueSavedTabsRequests(transaction)
  const allRequests = Object.values(requests)
  const checkWhenAllRead = (): void => {
    if (allRequests.some(({ readyState }) => readyState !== 'done')) {
      return
    }
    try {
      assertReadableAfterCommit(requests)
    } catch (error) {
      abortWithError(error)
    }
  }
  for (const request of allRequests) {
    request.addEventListener('success', checkWhenAllRead)
  }
}

export class PersistenceEmptyWritePlanError extends Error {
  constructor() {
    super('Persistence write plan must contain at least one mutation.')
    this.name = 'PersistenceEmptyWritePlanError'
  }
}

export class PersistenceWritePlanValidationError extends Error {
  constructor(planKey: keyof PersistenceV2WritePlan) {
    super(`${planKey} persistence records must be JSON-safe.`)
    this.name = 'PersistenceWritePlanValidationError'
  }
}

export class IndexedDbPersistenceUnitOfWork implements PersistenceV2UnitOfWorkPort {
  private readonly connectionManager: IndexedDbConnectionManager
  private readonly operationGate: PersistenceOperationGatePort

  constructor(
    connectionManager: IndexedDbConnectionManager,
    operationGate: PersistenceOperationGatePort,
  ) {
    this.connectionManager = connectionManager
    this.operationGate = operationGate
  }

  async commit(
    plan: PersistenceV2WritePlan,
    options: PersistenceCommitOptions = {},
  ): Promise<PersistenceCommitResult> {
    return this.operationGate.runIndexedDbWrite(async () => {
      assertJsonSafeValues(plan)
      const { changedScopes, entries, storeNames } = collectPlan(plan)
      if (entries.length === 0) {
        throw new PersistenceEmptyWritePlanError()
      }

      const changesSavedTabs = storeNames.some((name) =>
        savedTabsDomainStoreNames.has(name),
      )
      const database = await this.connectionManager.open()
      let committedRevision: number | undefined
      await queueIndexedDbTransaction(
        {
          database,
          ...(options.durability !== undefined
            ? { durability: options.durability }
            : {}),
          mode: 'readwrite',
          storeNames: [
            ...new Set([
              ...storeNames,
              ...(changesSavedTabs ? SAVED_TABS_DOMAIN_STORE_NAMES : []),
              PERSISTENCE_STORE_NAMES.metadata,
            ]),
          ],
        },
        (transaction, abortWithError) => {
          const metadata = transaction.objectStore(
            PERSISTENCE_STORE_NAMES.metadata,
          )
          const revisionRequest = metadata.get('revision')
          revisionRequest.addEventListener('success', () => {
            try {
              const current = decodePersistenceRevision(
                readIndexedDbRequestResult(revisionRequest),
              )
              if (
                options.expectedRevision !== undefined &&
                current !== options.expectedRevision
              ) {
                abortWithError(
                  new PersistenceRevisionConflictError(
                    options.expectedRevision,
                    current,
                  ),
                )
                return
              }

              options.assertCanCommit?.()
              for (const key of entries) {
                queueMutation(
                  transaction.objectStore(PLAN_STORE_NAMES[key]),
                  plan[key],
                )
              }
              committedRevision = current + 1
              metadata.put({ key: 'revision', value: committedRevision })
              if (changesSavedTabs) {
                queueIntegrityCheck(transaction, abortWithError)
              }
            } catch (error) {
              abortWithError(error)
            }
          })
        },
      )

      if (committedRevision === undefined) {
        throw new Error('Persistence revision was not committed.')
      }

      return {
        changedScopes,
        revision: committedRevision,
      }
    })
  }

  async readRevision(): Promise<number> {
    return this.operationGate.runIndexedDbRead(async () => {
      const database = await this.connectionManager.open()
      const transaction = database.transaction(
        PERSISTENCE_STORE_NAMES.metadata,
        'readonly',
      )
      const request = transaction
        .objectStore(PERSISTENCE_STORE_NAMES.metadata)
        .get('revision')
      const result = await new Promise<unknown>((resolve, reject) => {
        request.addEventListener('error', () => {
          reject(
            toIndexedDbError(
              request.error,
              'Failed to read the persistence revision.',
            ),
          )
        })
        request.addEventListener('success', () => {
          resolve(readIndexedDbRequestResult(request))
        })
      })

      return decodePersistenceRevision(result)
    })
  }
}
