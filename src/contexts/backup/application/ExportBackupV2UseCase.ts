import type { UserSettings } from '@/contexts/settings/public-api'
import { assertBackupSerializedBytes } from '@/lib/persistence/backupResourcePolicy'

import { omitOversizedBackupItems } from './backupExportOmission'
import type { BackupExportOmission } from './backupExportOmission'
import { BackupMapper } from './BackupMapper'
import type { BackupExportCollection } from './BackupV2ExportSelection'
import { collectBackupV2ResourceUsage } from './BackupV2ResourceUsage'
import {
  BACKUP_V2_SCHEMA_VERSION,
  BackupEnvelopeV2Schema,
} from './BackupV2Schema'
import type { BackupEnvelopeV2 } from './BackupV2Schema'

type PersistenceLogicalSnapshot = Parameters<
  typeof BackupMapper.toBackupData
>[0]

export type ExportBackupV2UseCaseDeps = {
  readonly getAppVersion: () => string
  readonly now: () => Date
  readonly readUserSettings: () => Promise<UserSettings>
  readonly snapshotReader: {
    readonly readConsistentSnapshot: () => Promise<PersistenceLogicalSnapshot>
  }
}

export type ExportBackupV2Result = {
  /**
   * 項目を除く前のドメインとプロジェクト。全タブを除いて envelope から
   * 消えたドメインも含むため、利用者はその省略を確認し、選択を外せる。
   */
  readonly collections: readonly BackupExportCollection[]
  readonly envelope: BackupEnvelopeV2
  /** 上限を超えたため envelope に含まれない項目。必ず利用者に示す。 */
  readonly omissions: readonly BackupExportOmission[]
}

export type ExportBackupV2UseCase = () => Promise<ExportBackupV2Result>

/**
 * Creates the public Backup V2 envelope.
 *
 * The snapshot reader owns the one-transaction consistent view of IndexedDB
 * logical data. User settings are intentionally read through a separate
 * dependency because their Chrome-owned storage cannot be part of that IndexedDB
 * transaction; this use case does not claim cross-engine atomicity.
 *
 * Items over a per-item or payload-size limit are left out and reported, so one
 * of them cannot block the rest. Any other exceeded limit still rejects the export.
 */
export const createExportBackupV2UseCase = (
  deps: ExportBackupV2UseCaseDeps,
): ExportBackupV2UseCase => {
  return async () => {
    const [snapshot, userSettings] = await Promise.all([
      deps.snapshotReader.readConsistentSnapshot(),
      deps.readUserSettings(),
    ])
    const appVersion = deps.getAppVersion()
    const exportedAt = deps.now().toISOString()
    const source = BackupMapper.toBackupData(snapshot, userSettings)
    const { data, omissions } = omitOversizedBackupItems(source)
    const envelope = BackupEnvelopeV2Schema.parse({
      appVersion,
      data,
      exportedAt,
      schemaVersion: BACKUP_V2_SCHEMA_VERSION,
    })
    collectBackupV2ResourceUsage(envelope.data, 0)
    const serialized = JSON.stringify(envelope)
    assertBackupSerializedBytes(new TextEncoder().encode(serialized).byteLength)
    return {
      collections: source.savedTabs.collections.map(({ id, name }) => ({
        id,
        name,
      })),
      envelope,
      omissions,
    }
  }
}
