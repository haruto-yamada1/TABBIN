import { defaultSettings } from '@/lib/storage/settings'
import { prepareBackupExport as prepare } from '@/contexts/backup/application/BackupV2ExportSelection'
import type { BackupExportSelection } from '@/contexts/backup/application/BackupV2ExportSelection'
import type { BackupEnvelopeV2 } from '@/contexts/backup/application/BackupV2Schema'
export { createBackupExportSelection } from '@/contexts/backup/application/BackupV2ExportSelection'
export type { BackupExportSelection } from '@/contexts/backup/application/BackupV2ExportSelection'
export const prepareBackupExport = (backup: BackupEnvelopeV2, selection: BackupExportSelection) =>
  prepare(backup, selection, defaultSettings)
