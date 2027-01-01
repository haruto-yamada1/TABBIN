import type {
  IdGeneratorPort,
  PersistenceChangePort,
  PersistenceChangeScope,
  PersistenceNotificationFailureStage,
  PersistenceRecoverySnapshotRecord,
} from '@/contexts/saved-tabs/public-api'
import {
  PERSISTENCE_NOTIFICATION_FAILED_AFTER_COMMIT_CODE,
  checkPersistenceIntegrity,
  hasBlockingPersistenceIntegrityIssues,
} from '@/contexts/saved-tabs/public-api'
import type { UserSettings } from '@/contexts/settings/public-api'
import { measureSerializedBytes } from '@/lib/persistence/capacity'
import type { JsonValue } from '@/lib/persistence/jsonValue'
import { isJsonValue } from '@/lib/persistence/jsonValue'

import { BackupMapper } from './BackupMapper'
import { measureBackupV2ResourceUsage } from './BackupV2ResourceUsage'
import { BACKUP_V2_SCHEMA_VERSION, BackupDataV2Schema } from './BackupV2Schema'
import type { BackupDataV2, BackupSnapshot } from './BackupV2Schema'
import { PreImportRecoverySnapshotError } from './RecoverySnapshotContracts'
import type { RecoverySnapshotNotificationOutcome } from './RecoverySnapshotContracts'

export const createEntityCounts = (data: BackupDataV2) => {
  // 手元のデータはファイルの上限を超えることがある。控えは全件を残す。
  const usage = measureBackupV2ResourceUsage(data, measureSerializedBytes(data))
  return {
    analyticsViews: usage.analyticsViews,
    attachments: usage.attachments,
    categories: usage.categories,
    collections: usage.collections,
    conversations: usage.conversations,
    groups: usage.groups,
    memberships: usage.memberships,
    messages: usage.messages,
    settings: 1,
    urls: usage.urls,
  }
}

export const toRecoveryData = (
  snapshot: BackupSnapshot,
  userSettings: UserSettings,
): {
  readonly data: BackupDataV2 & JsonValue
  readonly serializedBytes: number
} => {
  let data: BackupDataV2
  try {
    data = BackupDataV2Schema.parse(
      BackupMapper.toBackupData(snapshot, userSettings),
    )
  } catch {
    throw new PreImportRecoverySnapshotError('RECOVERY_SOURCE_INVALID')
  }
  if (!isJsonValue(data)) {
    throw new PreImportRecoverySnapshotError('RECOVERY_SOURCE_INVALID')
  }
  return {
    data,
    serializedBytes: measureSerializedBytes(data),
  }
}

export const parseRecoveryData = (
  record: PersistenceRecoverySnapshotRecord,
): BackupDataV2 => {
  if (record.backupSchemaVersion !== BACKUP_V2_SCHEMA_VERSION) {
    throw new PreImportRecoverySnapshotError('RECOVERY_SNAPSHOT_INVALID')
  }
  const result = BackupDataV2Schema.safeParse(record.data)
  if (!result.success) {
    throw new PreImportRecoverySnapshotError('RECOVERY_SNAPSHOT_INVALID')
  }
  return result.data
}

export const assertMatchingReadback = (
  data: BackupDataV2,
  snapshot: BackupSnapshot,
  settings: UserSettings,
  verification: {
    readonly revision: number
    readonly preserveSettings: boolean
  },
): void => {
  if (
    snapshot.revision !== verification.revision ||
    hasBlockingPersistenceIntegrityIssues(
      checkPersistenceIntegrity(snapshot.savedTabs),
    )
  ) {
    throw new PreImportRecoverySnapshotError('RECOVERY_READBACK_MISMATCH')
  }

  try {
    const readbackData = BackupMapper.toBackupData(
      snapshot,
      verification.preserveSettings ? data.userSettings : settings,
    )
    if (JSON.stringify(readbackData) !== JSON.stringify(data)) {
      throw new PreImportRecoverySnapshotError('RECOVERY_READBACK_MISMATCH')
    }
  } catch (error) {
    if (error instanceof PreImportRecoverySnapshotError) {
      throw error
    }
    throw new PreImportRecoverySnapshotError('RECOVERY_READBACK_MISMATCH')
  }
}

const createNotificationFailure = (
  revision: number,
  scopes: readonly PersistenceChangeScope[],
  stage: PersistenceNotificationFailureStage,
): RecoverySnapshotNotificationOutcome => ({
  diagnostic: {
    code: PERSISTENCE_NOTIFICATION_FAILED_AFTER_COMMIT_CODE,
    revision,
    scopes,
    stage,
  },
  kind: 'commit_succeeded_notification_failed',
})

export const publishPostCommitNotification = async ({
  changePort,
  idGenerator,
  revision,
  scopes,
}: {
  readonly changePort: PersistenceChangePort
  readonly idGenerator: IdGeneratorPort
  readonly revision: number
  readonly scopes: readonly PersistenceChangeScope[]
}): Promise<RecoverySnapshotNotificationOutcome> => {
  let changeId: string
  try {
    changeId = idGenerator.generate()
  } catch {
    return createNotificationFailure(revision, scopes, 'change_id_generation')
  }

  const event = {
    changeId,
    revision,
    scopes,
  }
  try {
    await changePort.publish(event)
  } catch {
    return createNotificationFailure(revision, scopes, 'change_publication')
  }
  return {
    event,
    kind: 'committed_and_published',
  }
}

export type RestoreState = {
  readonly settings: UserSettings
  readonly snapshot: BackupSnapshot
}

export const matchesRestoreState = (
  expected: RestoreState,
  actual: RestoreState,
  revision: number,
  preserveSettings = false,
): boolean => {
  try {
    return (
      actual.snapshot.revision === revision &&
      JSON.stringify(BackupMapper.createReplacementTarget(actual.snapshot)) ===
        JSON.stringify(
          BackupMapper.createReplacementTarget(expected.snapshot),
        ) &&
      (preserveSettings ||
        JSON.stringify(actual.settings) === JSON.stringify(expected.settings))
    )
  } catch {
    return false
  }
}
