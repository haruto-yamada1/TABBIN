import type { BackupExportOmissionReason } from '@/contexts/backup/public-api'
import type { Translate } from '@/features/options/lib/import-export'
import {
  BACKUP_RESOURCE_LIMITS,
  BackupResourceLimitError,
} from '@/lib/persistence/backupResourcePolicy'
import type { BackupResourceName } from '@/lib/persistence/backupResourcePolicy'

const KIBIBYTE = 1024
const MEBIBYTE = KIBIBYTE * KIBIBYTE
const DECIMAL_SCALE = 10

const OMISSION_LIMIT_BYTES: Readonly<
  Record<BackupExportOmissionReason, number>
> = {
  attachment: BACKUP_RESOURCE_LIMITS.maxAttachmentBytes,
  attachmentTotal: BACKUP_RESOURCE_LIMITS.maxAttachmentAggregateBytes,
  favIcon: BACKUP_RESOURCE_LIMITS.maxUrlBytes,
  notes: BACKUP_RESOURCE_LIMITS.maxNotesBytes,
  title: BACKUP_RESOURCE_LIMITS.maxTitleBytes,
  toolTrace: BACKUP_RESOURCE_LIMITS.maxToolTraceBytes,
  toolTraceTotal: BACKUP_RESOURCE_LIMITS.maxToolTraceAggregateBytes,
  url: BACKUP_RESOURCE_LIMITS.maxUrlBytes,
}

/** 除いても解消しない上限。これに達すると書き出し全体を中止する。 */
const BLOCKING_RESOURCE_LABEL_KEYS: Partial<
  Record<BackupResourceName, string>
> = {
  analyticsViews: 'options.importExport.entity.analyticsViews',
  attachments: 'options.importExport.limit.attachments',
  attachmentsPerMessage: 'options.importExport.limit.attachmentsPerMessage',
  categories: 'options.importExport.entity.categories',
  chartDataPoints: 'options.importExport.limit.chartDataPoints',
  chartDataPointsPerChart: 'options.importExport.limit.chartDataPointsPerChart',
  collections: 'options.importExport.entity.collections',
  conversations: 'options.importExport.entity.conversations',
  groups: 'options.importExport.entity.groups',
  keywordBytes: 'options.importExport.limit.keywordBytes',
  keywordsPerEntity: 'options.importExport.limit.keywordsPerEntity',
  memberships: 'options.importExport.entity.memberships',
  messageContentBytes: 'options.importExport.limit.messageContentBytes',
  messages: 'options.importExport.entity.messages',
  messagesPerConversation: 'options.importExport.limit.messagesPerConversation',
  nameBytes: 'options.importExport.limit.nameBytes',
  serializedBytes: 'options.importExport.limit.serializedBytes',
  toolTraces: 'options.importExport.limit.toolTraces',
  urls: 'options.importExport.entity.urls',
}

const formatBytes = (bytes: number): string => {
  const [size, unit] = bytes >= MEBIBYTE ? [MEBIBYTE, 'MiB'] : [KIBIBYTE, 'KiB']
  // 切り上げないと、上限をわずかに超えた値が上限と同じ表示になる。
  const value = Math.ceil((bytes / size) * DECIMAL_SCALE) / DECIMAL_SCALE
  return `${value.toLocaleString()} ${unit}`
}

export const formatOmissionLimit = (
  reason: BackupExportOmissionReason,
): string => formatBytes(OMISSION_LIMIT_BYTES[reason])

/** 上限で中止した場合は、原因の項目と上限を示す。 */
export const getBackupExportErrorMessage = (
  error: unknown,
  t: Translate,
): string => {
  if (error instanceof BackupResourceLimitError) {
    const { actual, limit, resource } = error.diagnostic
    const labelKey = BLOCKING_RESOURCE_LABEL_KEYS[resource]
    if (actual !== undefined && labelKey) {
      const format = resource.endsWith('Bytes')
        ? formatBytes
        : (value: number) => value.toLocaleString()
      return t('options.importExport.exportLimitExceeded', undefined, {
        actual: format(actual),
        item: t(labelKey),
        limit: format(limit),
      })
    }
  }
  return t('options.importExport.exportError')
}
