import type { PersistenceRecoverySnapshotRecord } from '@/contexts/saved-tabs/public-api'
import {
  checkPersistenceIntegrity,
  hasBlockingPersistenceIntegrityIssues,
} from '@/contexts/saved-tabs/public-api'
import type { UserSettings } from '@/contexts/settings/public-api'
import {
  BACKUP_RECOVERY_RETENTION_POLICY,
  BACKUP_RESOURCE_LIMITS,
} from '@/lib/persistence/backupResourcePolicy'
import { runPersistenceCapacityPreflight } from '@/lib/persistence/capacity'

import { BackupMapper } from './BackupMapper'
import { BACKUP_V2_SCHEMA_VERSION } from './BackupV2Schema'
import type { BackupDataV2, BackupSnapshot } from './BackupV2Schema'
import {
  MILLISECONDS_PER_DAY,
  PreImportRecoverySnapshotError,
  RECOVERY_CAPACITY_MINIMUM_RESERVE_BYTES,
  RECOVERY_CAPACITY_RESERVE_RATIO,
  RESTORE_CHANGE_SCOPES,
} from './RecoverySnapshotContracts'
import type {
  PreImportRecoverySnapshotErrorCode,
  PreImportRecoverySnapshotServiceDeps,
  RecoverySnapshotCaptureResult,
  RecoverySnapshotService,
} from './RecoverySnapshotContracts'
import type { RestoreState } from './recoverySnapshotValidation'
import {
  assertMatchingReadback,
  createEntityCounts,
  matchesRestoreState,
  parseRecoveryData,
  publishPostCommitNotification,
  toRecoveryData,
} from './recoverySnapshotValidation'

export const createPreImportRecoverySnapshotService = (
  deps: PreImportRecoverySnapshotServiceDeps,
): RecoverySnapshotService => {
  const readRestoreState = async (): Promise<RestoreState> => {
    try {
      const [snapshot, settings] = await Promise.all([
        deps.snapshotReader.readConsistentSnapshot(),
        deps.readUserSettings(),
      ])
      return { settings, snapshot }
    } catch {
      throw new PreImportRecoverySnapshotError('RECOVERY_SOURCE_INVALID')
    }
  }

  const persistRecoveryState = async ({
    settings,
    snapshot: source,
  }: RestoreState): Promise<RecoverySnapshotCaptureResult> => {
    if (
      hasBlockingPersistenceIntegrityIssues(
        checkPersistenceIntegrity(source.savedTabs),
      )
    ) {
      throw new PreImportRecoverySnapshotError(
        'RECOVERY_SOURCE_INTEGRITY_FAILED',
      )
    }

    const { data, serializedBytes } = toRecoveryData(source, settings)
    const capacity = await runPersistenceCapacityPreflight(
      {
        minimumReserveBytes: RECOVERY_CAPACITY_MINIMUM_RESERVE_BYTES,
        reserveRatio: RECOVERY_CAPACITY_RESERVE_RATIO,
        sourceEntityCounts: createEntityCounts(data),
        sourceSerializedBytes: serializedBytes,
        targetExpansionRatio: 1,
      },
      deps.estimateStorage,
    )
    if (capacity.status === 'blocked') {
      throw new PreImportRecoverySnapshotError('RECOVERY_CAPACITY_BLOCKED')
    }

    const now = deps.clock.now()
    const expiresAt =
      now + BACKUP_RECOVERY_RETENTION_POLICY.maxAgeDays * MILLISECONDS_PER_DAY
    if (
      !Number.isSafeInteger(now) ||
      now < 0 ||
      !Number.isSafeInteger(expiresAt)
    ) {
      throw new PreImportRecoverySnapshotError('RECOVERY_SOURCE_INVALID')
    }
    if (serializedBytes > BACKUP_RESOURCE_LIMITS.maxSerializedBytes) {
      throw new PreImportRecoverySnapshotError('RECOVERY_SOURCE_INVALID')
    }

    let id: string
    try {
      id = deps.idGenerator.generate()
    } catch {
      throw new PreImportRecoverySnapshotError('RECOVERY_PERSIST_FAILED')
    }

    let savedRevision: number
    try {
      const saved = await deps.repository.saveWithRetention(
        {
          backupSchemaVersion: BACKUP_V2_SCHEMA_VERSION,
          createdAt: now,
          data,
          expiresAt,
          id,
          serializedBytes,
          sourceRevision: source.revision,
        },
        {
          ...BACKUP_RECOVERY_RETENTION_POLICY,
          now,
        },
      )
      savedRevision = saved.revision
    } catch {
      throw new PreImportRecoverySnapshotError('RECOVERY_PERSIST_FAILED')
    }

    const notification = await publishPostCommitNotification({
      changePort: deps.changePort,
      idGenerator: deps.idGenerator,
      revision: savedRevision,
      scopes: ['recoverySnapshots'],
    })
    return {
      id,
      notification,
      revision: savedRevision,
    }
  }

  const captureBeforeOverwrite =
    async (): Promise<RecoverySnapshotCaptureResult> => {
      const state = await readRestoreState()
      return persistRecoveryState(state)
    }

  const compensateAndThrow = async (
    previous: RestoreState,
    errorCode: PreImportRecoverySnapshotErrorCode,
    preserveSettings: boolean,
    expectedRevision: number,
  ): Promise<never> => {
    let revision: number
    try {
      const settings = deps.normalizeUserSettings(previous.settings)
      const result = await deps.replacement.replaceAll(
        BackupMapper.createReplacementTarget(previous.snapshot),
        { expectedRevision },
      )
      revision = result.revision
      if (!preserveSettings) {
        await deps.writeUserSettings(settings)
      }
      const readback = await readRestoreState()
      if (
        !matchesRestoreState(
          { ...previous, settings },
          readback,
          revision,
          preserveSettings,
        )
      ) {
        throw new Error('Compensation readback mismatch')
      }
    } catch {
      throw new PreImportRecoverySnapshotError('RECOVERY_COMPENSATION_FAILED')
    }

    const notification = await publishPostCommitNotification({
      changePort: deps.changePort,
      idGenerator: deps.idGenerator,
      revision,
      scopes: RESTORE_CHANGE_SCOPES,
    })
    throw new PreImportRecoverySnapshotError(errorCode, {
      notification,
      revision,
    })
  }

  const restore: RecoverySnapshotService['restore'] = async (id, options) => {
    const preserveSettings = options?.preserveSettings === true
    const now = deps.clock.now()
    let record: PersistenceRecoverySnapshotRecord | undefined
    try {
      record = await deps.repository.findAvailableById(id, now)
    } catch {
      throw new PreImportRecoverySnapshotError('RECOVERY_SNAPSHOT_INVALID')
    }
    if (record === undefined) {
      throw new PreImportRecoverySnapshotError('RECOVERY_SNAPSHOT_NOT_FOUND')
    }
    const sourceData = parseRecoveryData(record)
    if (
      hasBlockingPersistenceIntegrityIssues(
        checkPersistenceIntegrity(sourceData.savedTabs),
      )
    ) {
      throw new PreImportRecoverySnapshotError('RECOVERY_SNAPSHOT_INVALID')
    }

    let data: BackupDataV2
    try {
      const sourceSnapshot = BackupMapper.toLogicalSnapshot(sourceData, 0)
      data = toRecoveryData(
        sourceSnapshot,
        deps.normalizeUserSettings(sourceData.userSettings),
      ).data
    } catch {
      throw new PreImportRecoverySnapshotError('RECOVERY_SNAPSHOT_INVALID')
    }

    const previous = await readRestoreState()
    if (options?.captureCurrent === true) {
      await persistRecoveryState(previous)
    }

    const logicalSnapshot = BackupMapper.toLogicalSnapshot(data, 0)
    let revision: number
    try {
      const target = BackupMapper.createReplacementTarget(logicalSnapshot)
      const result =
        options?.expectedRevision === undefined
          ? await deps.replacement.replaceAll(target)
          : await deps.replacement.replaceAll(target, {
              expectedRevision: options.expectedRevision,
            })
      revision = result.revision
    } catch {
      throw new PreImportRecoverySnapshotError('RECOVERY_REPLACEMENT_FAILED')
    }

    try {
      if (!preserveSettings) {
        await deps.writeUserSettings(data.userSettings)
      }
    } catch {
      return compensateAndThrow(
        previous,
        'RECOVERY_SETTINGS_WRITE_FAILED',
        preserveSettings,
        revision,
      )
    }

    let readback: BackupSnapshot
    let settings: UserSettings
    try {
      readback = await deps.snapshotReader.readConsistentSnapshot()
      settings = await deps.readUserSettings()
    } catch {
      return compensateAndThrow(
        previous,
        'RECOVERY_READBACK_FAILED',
        preserveSettings,
        revision,
      )
    }
    try {
      assertMatchingReadback(data, readback, settings, {
        revision,
        preserveSettings,
      })
    } catch {
      return compensateAndThrow(
        previous,
        'RECOVERY_READBACK_MISMATCH',
        preserveSettings,
        revision,
      )
    }
    const notification = await publishPostCommitNotification({
      changePort: deps.changePort,
      idGenerator: deps.idGenerator,
      revision,
      scopes: RESTORE_CHANGE_SCOPES,
    })
    return { notification, revision }
  }

  return {
    captureBeforeOverwrite,
    listAvailable: async () => deps.repository.listAvailable(deps.clock.now()),
    restore,
  }
}

export { publishPostCommitNotification } from './recoverySnapshotValidation'
export type {
  PreImportRecoverySnapshotErrorCode,
  PreImportRecoverySnapshotServiceDeps,
  RecoverySnapshotCaptureResult,
  RecoverySnapshotCompensation,
  RecoverySnapshotNotificationOutcome,
  RecoverySnapshotRestoreResult,
  RecoverySnapshotService,
} from './RecoverySnapshotContracts'
export {
  PreImportRecoverySnapshotError,
  RECOVERY_CAPACITY_MINIMUM_RESERVE_BYTES,
  RECOVERY_CAPACITY_RESERVE_RATIO,
  RESTORE_CHANGE_SCOPES,
} from './RecoverySnapshotContracts'
