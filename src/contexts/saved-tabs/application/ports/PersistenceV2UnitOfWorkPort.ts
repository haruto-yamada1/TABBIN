import type { PersistenceChangeScope } from '@/contexts/saved-tabs/application/ports/PersistenceChangePort'
import type { ExpiredUrlRecoveryRecord } from '@/contexts/saved-tabs/domain/entities/ExpiredUrlRecovery'
import type {
  PersistenceV2Collection,
  PersistenceV2CollectionCategory,
  PersistenceV2CollectionGroup,
  PersistenceV2CollectionMembership,
  PersistenceV2Url,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import type { JsonValue } from '@/lib/persistence/jsonValue'

export type { PersistenceChangeScope }

export type PersistenceV2MembershipKey = readonly [
  collectionId: string,
  urlId: string,
]

export type PersistenceRecordMutation<Value, Key = string> = {
  readonly delete?: readonly Key[]
  readonly put?: readonly Value[]
}

export type PersistenceJsonRecord = {
  readonly id: string
  readonly updatedAt: number
  readonly value: JsonValue
}

export type PersistenceMessageRecord = {
  readonly conversationId: string
  readonly createdAt: number
  readonly id: string
  readonly value: JsonValue
}

export type PersistenceRecoverySnapshotRecord = {
  readonly createdAt: number
  readonly expiresAt: number
  readonly id: string
  readonly value: JsonValue
}

export type PersistenceV2WritePlan = {
  readonly analyticsViews?: PersistenceRecordMutation<PersistenceJsonRecord>
  readonly categories?: PersistenceRecordMutation<PersistenceV2CollectionCategory>
  readonly collections?: PersistenceRecordMutation<PersistenceV2Collection>
  readonly conversations?: PersistenceRecordMutation<PersistenceJsonRecord>
  readonly expiredUrls?: PersistenceRecordMutation<ExpiredUrlRecoveryRecord>
  readonly groups?: PersistenceRecordMutation<PersistenceV2CollectionGroup>
  readonly memberships?: PersistenceRecordMutation<
    PersistenceV2CollectionMembership,
    PersistenceV2MembershipKey
  >
  readonly messages?: PersistenceRecordMutation<PersistenceMessageRecord>
  readonly recoverySnapshots?: PersistenceRecordMutation<PersistenceRecoverySnapshotRecord>
  readonly urls?: PersistenceRecordMutation<PersistenceV2Url>
}

export type PersistenceCommitResult = {
  readonly changedScopes: readonly PersistenceChangeScope[]
  readonly revision: number
}

export type PersistenceDurability = 'default' | 'relaxed' | 'strict'

export class PersistenceRevisionConflictError extends Error {
  readonly actualRevision: number
  readonly expectedRevision: number

  constructor(expectedRevision: number, actualRevision: number) {
    super(
      `Persistence revision conflict: expected ${expectedRevision}, received ${actualRevision}.`,
    )
    this.name = 'PersistenceRevisionConflictError'
    this.actualRevision = actualRevision
    this.expectedRevision = expectedRevision
  }
}

export type PersistenceCommitOptions = {
  /** A synchronous precondition checked after the revision and before queuing mutations. */
  readonly assertCanCommit?: () => void
  readonly durability?: PersistenceDurability
  readonly expectedRevision?: number
}

export type PersistenceV2UnitOfWorkPort = {
  readonly commit: (
    plan: PersistenceV2WritePlan,
    options?: PersistenceCommitOptions,
  ) => Promise<PersistenceCommitResult>
  readonly readRevision: () => Promise<number>
}

/** Context 所有の store 以外は commit の入力型に含めない。 */
export type OwnedPersistenceUnitOfWork<
  Key extends keyof PersistenceV2WritePlan,
> = {
  readonly commit: (
    plan: Pick<PersistenceV2WritePlan, Key> &
      Readonly<
        Partial<Record<Exclude<keyof PersistenceV2WritePlan, Key>, never>>
      >,
    options?: PersistenceCommitOptions,
  ) => Promise<PersistenceCommitResult>
}

/**
 * 所有権で制限した writer。型を迂回した呼出も実行前に拒否する。
 * @example restrictPersistenceUnitOfWork(unitOfWork, ['analyticsViews'])
 */
export const restrictPersistenceUnitOfWork = <
  Key extends keyof PersistenceV2WritePlan,
>(
  unitOfWork: Pick<PersistenceV2UnitOfWorkPort, 'commit'>,
  keys: readonly Key[],
): OwnedPersistenceUnitOfWork<Key> => {
  const allowed = new Set<PropertyKey>(keys)
  return {
    commit: async (plan, options) => {
      // 検査と委譲の対象を一致させるため、先に plan の全 own key（非列挙・
      // symbol を含む）と値を新しいオブジェクトへ複製する。検査後に元の
      // plan が変更されても、書き込み対象はこの複製から変わらない。
      const snapshot: PersistenceV2WritePlan = {}
      for (const key of Reflect.ownKeys(plan)) {
        const descriptor = Object.getOwnPropertyDescriptor(plan, key)
        Reflect.set(snapshot, key, descriptor?.value)
      }
      if (Reflect.ownKeys(snapshot).some((key) => !allowed.has(key))) {
        throw new TypeError('Persistence write outside the owned stores.')
      }
      // commit 実装は plan[key] で読み取るため、プロトタイプから継承された
      // store キーも委譲前に拒否する（own key 検査だけでは迂回できる）。
      let prototype: object | null = Reflect.getPrototypeOf(plan)
      while (prototype !== null && prototype !== Object.prototype) {
        if (Reflect.ownKeys(prototype).some((key) => !allowed.has(key))) {
          throw new TypeError('Persistence write outside the owned stores.')
        }
        prototype = Reflect.getPrototypeOf(prototype)
      }
      return unitOfWork.commit(snapshot, options)
    },
  }
}
