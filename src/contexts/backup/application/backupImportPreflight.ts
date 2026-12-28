import {
  checkPersistenceIntegrity,
  hasBlockingPersistenceIntegrityIssues,
} from '@/contexts/saved-tabs/public-api'

import { BackupV2ImportError } from './BackupImportError'
import { BackupMapper } from './BackupMapper'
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

export const assertPreflight = (envelope: BackupEnvelopeV2): BackupSnapshot => {
  const serialized = JSON.stringify(envelope)
  try {
    collectBackupV2ResourceUsage(
      envelope.data,
      textEncoder.encode(serialized).byteLength,
    )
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
    return BackupMapper.toLogicalSnapshot(envelope.data, 0)
  } catch {
    throw new BackupV2ImportError('INVALID_BACKUP')
  }
}
