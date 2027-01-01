/**
 * `backup` context の公開 API。
 *
 * context 外のコード（legacy `src/features/**` や他の context）は
 * application の内部実装へ直接依存せず、このファイルが再公開する
 * 面のみを参照する（`.dependency-cruiser.cjs` の
 * `no-*-to-other-context-internal` 規則）。
 *
 * backup の codec・preview・import/export UseCase・復旧 snapshot は
 * この context が所有し、永続化の置換そのものは saved-tabs context の
 * 公開 port 経由でのみ行う。
 */

export { countImmediatelyExpiringUrls } from './application/backupImportAutoDelete'
export type {
  BackupExportOmission,
  BackupExportOmissionReason,
} from './application/backupExportOmission'
export * from './application/BackupMapper'
export * from './application/BackupV2ExportSelection'
export * from './application/BackupV2ImportDiff'
export * from './application/BackupV2Inspector'
export { collectBackupV2ResourceUsage } from './application/BackupV2ResourceUsage'
export * from './application/BackupV2Schema'
export * from './application/ExportBackupV2UseCase'
export * from './application/ImportBackupV2UseCase'
export * from './application/PreImportRecoverySnapshotService'
