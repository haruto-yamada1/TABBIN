import {
  checkPersistenceIntegrity,
  hasBlockingPersistenceIntegrityIssues,
} from '@/contexts/saved-tabs/public-api'
import { assertBackupSerializedBytes } from '@/lib/persistence/backupResourcePolicy'

import { BackupV2ImportError } from './BackupImportError'
import { BackupMapper } from './BackupMapper'
import { assertReadableBackupData } from './backupReadability'
import type {
  BackupPreviewEntityCounts,
  BackupV2Inspection,
} from './BackupV2Inspector'
import { collectBackupV2ResourceUsage } from './BackupV2ResourceUsage'
import {
  BACKUP_V2_SCHEMA_VERSION,
  BackupEnvelopeV2Schema,
} from './BackupV2Schema'
import type {
  BackupDataV2,
  BackupEnvelopeV2,
  BackupSnapshot,
} from './BackupV2Schema'

const textEncoder = new TextEncoder()

export const createEntityCounts = (
  data: BackupDataV2,
): BackupPreviewEntityCounts => ({
  analyticsViews: data.analyticsViews.length,
  categories: data.savedTabs.categories.length,
  collections: data.savedTabs.collections.length,
  conversations: data.conversations.length,
  groups: data.savedTabs.groups.length,
  memberships: data.savedTabs.memberships.length,
  messages: data.messages.length,
  urls: data.savedTabs.urls.length,
})

export const reconstructEnvelope = (
  inspection: BackupV2Inspection,
): BackupEnvelopeV2 => {
  try {
    return BackupEnvelopeV2Schema.parse({
      appVersion: inspection.preview.appVersion,
      data: inspection.data,
      exportedAt: inspection.preview.exportedAt,
      schemaVersion: BACKUP_V2_SCHEMA_VERSION,
    })
  } catch {
    throw new BackupV2ImportError('INVALID_BACKUP')
  }
}

/**
 * `merged` は、ファイルの検査後に手元のデータを合わせた envelope。手元の項目は
 * ファイルの上限を超えることや、すでに読み込めないことがあるため、合計サイズと
 * 整合性だけを検査する。
 */
export const assertPreflight = (
  envelope: BackupEnvelopeV2,
  source: 'file' | 'merged' = 'file',
): BackupSnapshot => {
  const serializedBytes = textEncoder.encode(
    JSON.stringify(envelope),
  ).byteLength
  try {
    if (source === 'file') {
      collectBackupV2ResourceUsage(envelope.data, serializedBytes)
    } else {
      assertBackupSerializedBytes(serializedBytes)
    }
  } catch {
    throw new BackupV2ImportError('BACKUP_RESOURCE_REJECTED')
  }

  if (
    hasBlockingPersistenceIntegrityIssues(
      checkPersistenceIntegrity(envelope.data.savedTabs),
    )
  ) {
    throw new BackupV2ImportError('BACKUP_INTEGRITY_FAILED')
  }

  try {
    if (source === 'file') {
      assertReadableBackupData(envelope.data)
    }
    return BackupMapper.toLogicalSnapshot(envelope.data, 0)
  } catch {
    throw new BackupV2ImportError('INVALID_BACKUP')
  }
}
