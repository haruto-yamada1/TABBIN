export type BackupV2ImportErrorCode =
  | 'BACKUP_INTEGRITY_FAILED'
  | 'BACKUP_RESOURCE_REJECTED'
  | 'INVALID_BACKUP'
  | 'IMPORT_PREVIEW_STALE'
  | 'IMPORT_SELECTION_EMPTY'
  | 'OVERWRITE_RECOVERY_UNAVAILABLE'
  | 'PERSISTENCE_REPLACEMENT_FAILED'
  | 'READBACK_FAILED'
  | 'READBACK_MISMATCH'
  | 'RECOVERY_CAPTURE_FAILED'
  | 'RECOVERY_RESTORE_FAILED'
  | 'SETTINGS_WRITE_FAILED'

const BACKUP_V2_IMPORT_ERROR_MESSAGES = {
  BACKUP_INTEGRITY_FAILED: 'The backup failed the persistence integrity check.',
  BACKUP_RESOURCE_REJECTED: 'The backup exceeds an import resource limit.',
  INVALID_BACKUP: 'The backup does not match Backup V2.',
  IMPORT_PREVIEW_STALE: 'Current data changed. Review a new import preview.',
  IMPORT_SELECTION_EMPTY: 'Select at least one section to restore.',
  OVERWRITE_RECOVERY_UNAVAILABLE:
    'Overwrite import requires a recovery snapshot capability.',
  PERSISTENCE_REPLACEMENT_FAILED: 'The atomic persistence replacement failed.',
  READBACK_FAILED: 'The imported data could not be read back.',
  READBACK_MISMATCH: 'The imported data did not match readback.',
  RECOVERY_CAPTURE_FAILED:
    'The pre-overwrite recovery snapshot could not be captured.',
  RECOVERY_RESTORE_FAILED: 'The recovery snapshot could not be restored.',
  SETTINGS_WRITE_FAILED: 'The separate settings write failed.',
} as const satisfies Record<BackupV2ImportErrorCode, string>

export class BackupV2ImportError extends Error {
  readonly code: BackupV2ImportErrorCode

  constructor(code: BackupV2ImportErrorCode) {
    super(BACKUP_V2_IMPORT_ERROR_MESSAGES[code])
    this.name = 'BackupV2ImportError'
    this.code = code
  }
}
