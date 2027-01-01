import { defaultSettings } from '@/app/composition/defaultSettings'
import { prepareBackupExport as prepare } from '@/contexts/backup/public-api'
import type {
  BackupEnvelopeV2,
  BackupExportSelection,
} from '@/contexts/backup/public-api'

export {
  createBackupExportSelection,
  selectBackupExportOmissions,
} from '@/contexts/backup/public-api'
export type { BackupExportSelection } from '@/contexts/backup/public-api'
export const prepareBackupExport = (
  backup: BackupEnvelopeV2,
  selection: BackupExportSelection,
) => prepare(backup, selection, defaultSettings)
