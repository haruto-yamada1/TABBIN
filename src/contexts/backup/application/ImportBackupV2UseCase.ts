import type {
  ClockPort,
  IdGeneratorPort,
  PersistenceChangePort,
} from '@/contexts/saved-tabs/public-api'
import {
  checkPersistenceIntegrity,
  hasBlockingPersistenceIntegrityIssues,
} from '@/contexts/saved-tabs/public-api'
import type { UserSettings } from '@/contexts/settings/public-api'

import {
  resolveImportedSettings,
  resumeAndThrowStale,
  suspendAutoDeleteForImport,
} from './backupImportAutoDelete'
import type { ResumeAutoDelete } from './backupImportAutoDelete'
import { BackupV2ImportError } from './BackupImportError'
import type { BackupV2ImportErrorCode } from './BackupImportError'
import {
  assertPreflight,
  createEntityCounts,
  reconstructEnvelope,
} from './backupImportPreflight'
import { BackupMapper } from './BackupMapper'
import type { BackupImportOptions } from './BackupV2ImportDiff'
import { selectBackupImportData } from './BackupV2ImportDiff'
import type {
  BackupPreviewEntityCounts,
  BackupV2Inspection,
} from './BackupV2Inspector'
import type {
  BackupDataV2,
  BackupReplacementPort,
  BackupSnapshot,
} from './BackupV2Schema'
import {
  RESTORE_CHANGE_SCOPES,
  publishPostCommitNotification,
} from './PreImportRecoverySnapshotService'
import type { RecoverySnapshotNotificationOutcome } from './PreImportRecoverySnapshotService'

export type OverwriteRecoveryCapability = {
  readonly captureBeforeOverwrite: () => Promise<unknown>
  readonly restore: (
    recoveryId: unknown,
    options?: {
      readonly preserveSettings?: boolean
      readonly expectedRevision?: number
    },
  ) => Promise<void>
}

export type ImportBackupV2UseCaseDeps = {
  readonly changePort: PersistenceChangePort
  readonly clock: ClockPort
  readonly idGenerator: IdGeneratorPort
  /** Must use the same normalization policy as writeUserSettings. */
  readonly normalizeUserSettings: (settings: UserSettings) => UserSettings
  readonly readUserSettings: () => Promise<UserSettings>
  readonly recovery?: OverwriteRecoveryCapability | undefined
  readonly replacement: BackupReplacementPort
  readonly snapshotReader: {
    readonly readConsistentSnapshot: () => Promise<BackupSnapshot>
  }
  readonly writeUserSettings: (settings: UserSettings) => Promise<void>
}

export type ImportBackupV2Result = {
  /** 取り込んだ URL がすぐに消えないよう、自動削除を止めた。 */
  readonly autoDeletePaused?: true
  readonly concurrentChange?: true
  readonly notification: RecoverySnapshotNotificationOutcome
  readonly entityCounts: BackupPreviewEntityCounts
  readonly revision: number
}

export type ImportBackupV2UseCase = (
  inspection: BackupV2Inspection,
  options?: BackupImportOptions,
) => Promise<ImportBackupV2Result>

const restoreAndThrow = async (
  recovery: OverwriteRecoveryCapability,
  recoveryId: unknown,
  failureCode: BackupV2ImportErrorCode,
  options: {
    readonly preserveSettings: boolean
    readonly expectedRevision: number | undefined
    readonly resumeAutoDelete: ResumeAutoDelete | undefined
  },
): Promise<never> => {
  try {
    if (options.preserveSettings || options.expectedRevision !== undefined) {
      await recovery.restore(recoveryId, {
        preserveSettings: options.preserveSettings,
        ...(options.expectedRevision === undefined
          ? {}
          : { expectedRevision: options.expectedRevision }),
      })
    } else {
      await recovery.restore(recoveryId)
    }
    if (options.preserveSettings) {
      // Resume only after the original URLs are back.
      await options.resumeAutoDelete?.()
    }
  } catch {
    throw new BackupV2ImportError('RECOVERY_RESTORE_FAILED')
  }
  throw new BackupV2ImportError(failureCode)
}

const isRevisionConflict = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === 'REVISION_CONFLICT'

const assertImportPreviewCurrent = async (
  deps: ImportBackupV2UseCaseDeps,
  options: BackupImportOptions,
): Promise<void> => {
  const [currentSnapshot, currentSettings] = await Promise.all([
    deps.snapshotReader.readConsistentSnapshot(),
    deps.readUserSettings(),
  ])
  const currentData = BackupMapper.toBackupData(
    currentSnapshot,
    deps.normalizeUserSettings(currentSettings),
  )
  if (
    currentSnapshot.revision !== options.current.revision ||
    JSON.stringify(currentData) !== JSON.stringify(options.current.data)
  ) {
    throw new BackupV2ImportError('IMPORT_PREVIEW_STALE')
  }
}

const getConfirmedReplacementRevision = async (
  deps: ImportBackupV2UseCaseDeps,
  options: BackupImportOptions,
  recoveryId: unknown,
): Promise<number> => {
  if (
    typeof recoveryId !== 'object' ||
    recoveryId === null ||
    !('revision' in recoveryId) ||
    typeof recoveryId.revision !== 'number'
  ) {
    throw new BackupV2ImportError('RECOVERY_CAPTURE_FAILED')
  }
  const settings = deps.normalizeUserSettings(await deps.readUserSettings())
  const canonicalSettings = BackupMapper.toBackupData(
    BackupMapper.toLogicalSnapshot(options.current.data, 0),
    settings,
  ).userSettings
  if (
    recoveryId.revision !== options.current.revision + 1 ||
    JSON.stringify(canonicalSettings) !==
      JSON.stringify(options.current.data.userSettings)
  ) {
    throw new BackupV2ImportError('IMPORT_PREVIEW_STALE')
  }
  return recoveryId.revision
}

/** Captures recovery first, so the saved settings keep the original policy. */
const prepareReplacement = async (
  deps: ImportBackupV2UseCaseDeps,
  recovery: OverwriteRecoveryCapability,
  target: Pick<BackupDataV2, 'savedTabs'> & { readonly now: number },
  options?: BackupImportOptions,
) => {
  if (options) {
    await assertImportPreviewCurrent(deps, options)
  }
  let recoveryId: unknown
  try {
    recoveryId = await recovery.captureBeforeOverwrite()
  } catch {
    throw new BackupV2ImportError('RECOVERY_CAPTURE_FAILED')
  }
  const expectedRevision = options
    ? await getConfirmedReplacementRevision(deps, options, recoveryId)
    : undefined
  return {
    expectedRevision,
    recoveryId,
    resumeAutoDelete: await suspendAutoDeleteForImport(
      deps,
      target.savedTabs,
      target.now,
      options,
    ),
  }
}

const prepareRequestedBackup = (
  inspection: BackupV2Inspection,
  {
    normalizeUserSettings,
  }: Pick<ImportBackupV2UseCaseDeps, 'normalizeUserSettings'>,
  now: number,
  options?: BackupImportOptions,
) => {
  const incomingEnvelope = reconstructEnvelope(inspection)
  assertPreflight(incomingEnvelope)
  if (options && !Object.values(options.selection).some(Boolean)) {
    throw new BackupV2ImportError('IMPORT_SELECTION_EMPTY')
  }
  const envelope = options
    ? {
        ...incomingEnvelope,
        data: selectBackupImportData(
          options.current.data,
          incomingEnvelope.data,
          options.selection,
        ),
      }
    : incomingEnvelope
  const requestedSnapshot = assertPreflight(envelope)
  let requestedData: BackupDataV2
  let autoDeletePaused: boolean
  try {
    const imported = resolveImportedSettings(
      requestedSnapshot.savedTabs,
      normalizeUserSettings(envelope.data.userSettings),
      now,
      options,
    )
    autoDeletePaused = imported.autoDeletePaused
    requestedData = BackupMapper.toBackupData(
      requestedSnapshot,
      imported.settings,
    )
  } catch {
    throw new BackupV2ImportError('INVALID_BACKUP')
  }
  assertPreflight({ ...envelope, data: requestedData })
  return { autoDeletePaused, requestedData, requestedSnapshot }
}

const writeSelectedSettings = async (
  deps: ImportBackupV2UseCaseDeps,
  requestedData: BackupDataV2,
  options?: BackupImportOptions,
): Promise<void> => {
  if (!options || options.selection.userSettings) {
    await deps.writeUserSettings(requestedData.userSettings)
  }
}

const matchesImportedData = (
  requested: BackupDataV2,
  snapshot: BackupSnapshot,
  settings: UserSettings,
  verification: {
    readonly revision: number
    readonly preserveSettings: boolean
  },
): boolean => {
  try {
    const actual = BackupMapper.toBackupData(
      snapshot,
      verification.preserveSettings ? requested.userSettings : settings,
    )
    return (
      !hasBlockingPersistenceIntegrityIssues(
        checkPersistenceIntegrity(snapshot.savedTabs),
      ) &&
      JSON.stringify(actual.userSettings) ===
        JSON.stringify(requested.userSettings) &&
      (snapshot.revision > verification.revision ||
        (snapshot.revision === verification.revision &&
          JSON.stringify(actual) === JSON.stringify(requested)))
    )
  } catch {
    return false
  }
}

/**
 * Performs an overwrite import with recovery and verified readback.
 *
 * IndexedDB logical data is replaced atomically by `replacement`. Chrome-owned
 * settings are necessarily written afterward through a separate storage engine,
 * so this use case intentionally makes no cross-engine atomicity claim. When the
 * current policy would expire imported URLs, automatic deletion is stopped first;
 * an interrupted import therefore leaves deletion off rather than losing URLs. Any
 * failure after replacement requests revision-guarded restoration. A later
 * IndexedDB commit is preserved, and unselected settings are never restored.
 * A settings backend could still apply a partial write before reporting failure.
 */
export const createImportBackupV2UseCase = (
  deps: ImportBackupV2UseCaseDeps,
): ImportBackupV2UseCase => {
  return async (inspection, options) => {
    const preserveSettings = options?.selection.userSettings === false
    const now = deps.clock.now()
    const { autoDeletePaused, requestedData, requestedSnapshot } =
      prepareRequestedBackup(inspection, deps, now, options)
    const recovery = deps.recovery

    if (recovery === undefined) {
      throw new BackupV2ImportError('OVERWRITE_RECOVERY_UNAVAILABLE')
    }

    const { expectedRevision, recoveryId, resumeAutoDelete } =
      await prepareReplacement(
        deps,
        recovery,
        { now, savedTabs: requestedData.savedTabs },
        options,
      )

    let replacementResult: { readonly revision: number }
    try {
      const target = BackupMapper.createReplacementTarget(requestedSnapshot)
      replacementResult =
        expectedRevision === undefined
          ? await deps.replacement.replaceAll(target)
          : await deps.replacement.replaceAll(target, { expectedRevision })
    } catch (error) {
      if (isRevisionConflict(error)) {
        // The transaction aborted before any write. Restoring would erase another context's change.
        return resumeAndThrowStale(resumeAutoDelete)
      }
      return restoreAndThrow(
        recovery,
        recoveryId,
        'PERSISTENCE_REPLACEMENT_FAILED',
        { preserveSettings, expectedRevision, resumeAutoDelete },
      )
    }

    const recoveryOptions = {
      preserveSettings,
      expectedRevision: options ? replacementResult.revision : undefined,
      resumeAutoDelete,
    }
    try {
      await writeSelectedSettings(deps, requestedData, options)
    } catch {
      return restoreAndThrow(
        recovery,
        recoveryId,
        'SETTINGS_WRITE_FAILED',
        recoveryOptions,
      )
    }

    let readbackSnapshot: BackupSnapshot
    let readbackSettings: UserSettings
    try {
      readbackSnapshot = await deps.snapshotReader.readConsistentSnapshot()
      readbackSettings = await deps.readUserSettings()
    } catch {
      return restoreAndThrow(
        recovery,
        recoveryId,
        'READBACK_FAILED',
        recoveryOptions,
      )
    }

    const concurrentChange =
      readbackSnapshot.revision > replacementResult.revision
    if (
      !matchesImportedData(requestedData, readbackSnapshot, readbackSettings, {
        revision: replacementResult.revision,
        preserveSettings,
      })
    ) {
      return restoreAndThrow(
        recovery,
        recoveryId,
        'READBACK_MISMATCH',
        recoveryOptions,
      )
    }

    const notification = await publishPostCommitNotification({
      changePort: deps.changePort,
      idGenerator: deps.idGenerator,
      revision: replacementResult.revision,
      scopes: RESTORE_CHANGE_SCOPES,
    })
    return {
      ...(autoDeletePaused ? { autoDeletePaused: true as const } : {}),
      ...(concurrentChange ? { concurrentChange: true as const } : {}),
      notification,
      entityCounts: createEntityCounts(requestedData),
      revision: replacementResult.revision,
    }
  }
}

export type { BackupV2ImportErrorCode } from './BackupImportError'
export { BackupV2ImportError } from './BackupImportError'
