import type {
  ClockPort,
  IdGeneratorPort,
  PersistenceChangePort,
  PersistenceChangeScope,
  PersistenceNotificationFailureDiagnostic,
  PersistenceRecoverySnapshotRepositoryPort,
  PersistenceRecoverySnapshotSummary,
} from '@/contexts/saved-tabs/public-api'
import type { UserSettings } from '@/contexts/settings/public-api'
import type { PersistenceStorageEstimatePort } from '@/lib/persistence/capacity'

import type { BackupReplacementPort, BackupSnapshot } from './BackupV2Schema'

const HOURS_PER_DAY = 24
const MINUTES_PER_HOUR = 60
const SECONDS_PER_MINUTE = 60
const MILLISECONDS_PER_SECOND = 1_000
export const MILLISECONDS_PER_DAY =
  HOURS_PER_DAY *
  MINUTES_PER_HOUR *
  SECONDS_PER_MINUTE *
  MILLISECONDS_PER_SECOND
const KIBIBYTE = 1_024

export const RECOVERY_CAPACITY_MINIMUM_RESERVE_BYTES = KIBIBYTE * KIBIBYTE
export const RECOVERY_CAPACITY_RESERVE_RATIO = 0.2

export const RESTORE_CHANGE_SCOPES = [
  'analyticsViews',
  'categories',
  'collections',
  'conversations',
  'groups',
  'memberships',
  'recoverySnapshots',
  'urls',
] as const satisfies readonly PersistenceChangeScope[]

export type PreImportRecoverySnapshotErrorCode =
  | 'RECOVERY_CAPACITY_BLOCKED'
  | 'RECOVERY_COMPENSATION_FAILED'
  | 'RECOVERY_PERSIST_FAILED'
  | 'RECOVERY_READBACK_FAILED'
  | 'RECOVERY_READBACK_MISMATCH'
  | 'RECOVERY_REPLACEMENT_FAILED'
  | 'RECOVERY_SETTINGS_WRITE_FAILED'
  | 'RECOVERY_SNAPSHOT_INVALID'
  | 'RECOVERY_SNAPSHOT_NOT_FOUND'
  | 'RECOVERY_SOURCE_INTEGRITY_FAILED'
  | 'RECOVERY_SOURCE_INVALID'

const ERROR_MESSAGES = {
  RECOVERY_CAPACITY_BLOCKED:
    'Storage capacity is insufficient for a recovery snapshot.',
  RECOVERY_COMPENSATION_FAILED:
    'The pre-restore state could not be re-established.',
  RECOVERY_PERSIST_FAILED: 'The recovery snapshot could not be persisted.',
  RECOVERY_READBACK_FAILED: 'The restored data could not be read back.',
  RECOVERY_READBACK_MISMATCH:
    'The restored data did not match the recovery snapshot.',
  RECOVERY_REPLACEMENT_FAILED: 'The recovery replacement transaction failed.',
  RECOVERY_SETTINGS_WRITE_FAILED:
    'The recovery settings write could not be completed.',
  RECOVERY_SNAPSHOT_INVALID: 'The recovery snapshot is invalid.',
  RECOVERY_SNAPSHOT_NOT_FOUND: 'The recovery snapshot is unavailable.',
  RECOVERY_SOURCE_INTEGRITY_FAILED:
    'The current persistence state failed its integrity check.',
  RECOVERY_SOURCE_INVALID:
    'The current persistence state cannot become a recovery snapshot.',
} as const satisfies Record<PreImportRecoverySnapshotErrorCode, string>

export class PreImportRecoverySnapshotError extends Error {
  readonly code: PreImportRecoverySnapshotErrorCode
  readonly compensation?: RecoverySnapshotCompensation

  constructor(
    code: PreImportRecoverySnapshotErrorCode,
    compensation?: RecoverySnapshotCompensation,
  ) {
    super(ERROR_MESSAGES[code])
    this.code = code
    if (compensation !== undefined) {
      this.compensation = compensation
    }
    this.name = 'PreImportRecoverySnapshotError'
  }
}

export type PreImportRecoverySnapshotServiceDeps = {
  readonly changePort: PersistenceChangePort
  readonly clock: ClockPort
  readonly estimateStorage: PersistenceStorageEstimatePort
  readonly idGenerator: IdGeneratorPort
  /** Must use the same normalization policy as writeUserSettings. */
  readonly normalizeUserSettings: (settings: UserSettings) => UserSettings
  readonly readUserSettings: () => Promise<UserSettings>
  readonly replacement: BackupReplacementPort
  readonly repository: PersistenceRecoverySnapshotRepositoryPort
  readonly snapshotReader: {
    readonly readConsistentSnapshot: () => Promise<BackupSnapshot>
  }
  readonly writeUserSettings: (settings: UserSettings) => Promise<void>
}

export type RecoverySnapshotNotificationOutcome =
  | {
      readonly event: {
        readonly changeId: string
        readonly revision: number
        readonly scopes: readonly PersistenceChangeScope[]
      }
      readonly kind: 'committed_and_published'
    }
  | {
      readonly diagnostic: PersistenceNotificationFailureDiagnostic
      readonly kind: 'commit_succeeded_notification_failed'
    }

export type RecoverySnapshotCaptureResult = {
  readonly id: string
  readonly notification: RecoverySnapshotNotificationOutcome
  readonly revision: number
}

export type RecoverySnapshotRestoreResult = {
  readonly notification: RecoverySnapshotNotificationOutcome
  readonly revision: number
}

export type RecoverySnapshotCompensation = RecoverySnapshotRestoreResult

export type RecoverySnapshotService = {
  readonly captureBeforeOverwrite: () => Promise<RecoverySnapshotCaptureResult>
  readonly listAvailable: () => Promise<
    readonly PersistenceRecoverySnapshotSummary[]
  >
  readonly restore: (
    id: string,
    options?: {
      readonly captureCurrent?: boolean
      readonly preserveSettings?: boolean
      readonly expectedRevision?: number
    },
  ) => Promise<RecoverySnapshotRestoreResult>
}
