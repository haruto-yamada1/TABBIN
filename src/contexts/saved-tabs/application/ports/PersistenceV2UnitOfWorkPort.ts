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

type PersistenceWriter<Plan, Result> = {
  readonly commit: (
    plan: Plan,
    options?: PersistenceCommitOptions,
  ) => Promise<Result>
}

/** Context 所有の store 以外は commit の入力型に含めない。 */
export type OwnedPersistenceUnitOfWork<
  Key extends keyof PersistenceV2WritePlan,
  Result = PersistenceCommitResult,
> = PersistenceWriter<
  Pick<PersistenceV2WritePlan, Key> &
    Readonly<
      Partial<Record<Exclude<keyof PersistenceV2WritePlan, Key>, never>>
    >,
  Result
>

export const SAVED_TABS_WRITE_KEYS = [
  'categories',
  'collections',
  'expiredUrls',
  'groups',
  'memberships',
  'urls',
] as const satisfies readonly (keyof PersistenceV2WritePlan)[]

export type SavedTabsUnitOfWork = OwnedPersistenceUnitOfWork<
  (typeof SAVED_TABS_WRITE_KEYS)[number]
>

/** 所有権で制限した writer。型を迂回した呼出も実行前に拒否する。 */
export const restrictPersistenceUnitOfWork = <
  Key extends keyof PersistenceV2WritePlan,
  Result,
>(
  unitOfWork: PersistenceWriter<PersistenceV2WritePlan, Result>,
  keys: readonly Key[],
): OwnedPersistenceUnitOfWork<Key, Result> => {
  const allowed = new Set<PropertyKey>(keys)
  return {
    commit: async (plan, options) => {
      // Proxy が循環した prototype を返すこともあるため、継承元を辿らない。
      const prototype = Reflect.getPrototypeOf(plan)
      if (prototype !== null && prototype !== Object.prototype) {
        throw new TypeError('Persistence write outside the owned stores.')
      }

      // plan[key] による継承・getter・検査後の store 追加を防ぐ。
      // 列挙可能性に関わらず所有するデータプロパティだけを委譲する。
      const snapshot: PersistenceV2WritePlan = {}
      Object.setPrototypeOf(snapshot, null)
      for (const key of Reflect.ownKeys(plan)) {
        if (!allowed.has(key)) {
          throw new TypeError('Persistence write outside the owned stores.')
        }
        const descriptor = Object.getOwnPropertyDescriptor(plan, key)
        if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
          throw new TypeError(
            'Persistence write plan must use data properties.',
          )
        }
        Object.defineProperty(snapshot, key, descriptor)
      }
      return unitOfWork.commit(snapshot, options)
    },
  }
}
