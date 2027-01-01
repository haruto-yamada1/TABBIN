import {
  importBackupV2WithRecovery,
  readBackupImportCurrent,
} from '@/app/composition/optionsBackupRecovery'
import { normalizeImportedSettings } from '@/app/composition/optionsPreferences'
import {
  BackupMapper,
  createBackupImportDiff,
} from '@/contexts/backup/public-api'
import type {
  BackupImportChange,
  BackupImportCurrent,
  BackupImportOptions,
  BackupV2Inspection,
  ImportBackupV2Result,
} from '@/contexts/backup/public-api'
import { logger } from '@/lib/logging/logger'
import { assertBackupSerializedBytes } from '@/lib/persistence/backupResourcePolicy'
import { formatLocaleDateTime } from '@/utils/localDateTime'

import {
  assertProductionImportAllowed,
  ProductionBackupImportError,
} from './productionImportGate'

type ImportFailureStage = 'format-detection' | 'v2-overwrite'

type ImportFailureDiagnostic = {
  readonly errorCode: string
  readonly issueCodes: readonly string[]
  readonly stage: ImportFailureStage
}

type ImportResult =
  | { readonly message: string; readonly success: true }
  | {
      readonly diagnostic: ImportFailureDiagnostic
      readonly message: string
      readonly success: false
    }

type Translate = (
  key: string,
  fallback?: string,
  values?: Record<string, string>,
) => string

const IMPORT_FAILURE_ACTIONS = {
  'format-detection': 'formatDetection',
  'v2-overwrite': 'v2Overwrite',
} as const satisfies Readonly<Record<ImportFailureStage, string>>

const SAFE_ERROR_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_:-]{0,127}$/u

const readSafeErrorCode = (error: unknown): string => {
  try {
    if (error instanceof ProductionBackupImportError) {
      return error.code
    }
    if (typeof error === 'object' && error !== null) {
      const descriptor = Object.getOwnPropertyDescriptor(error, 'code')
      const code: unknown =
        descriptor && 'value' in descriptor ? descriptor.value : null
      if (typeof code === 'string' && SAFE_ERROR_CODE_PATTERN.test(code)) {
        return code
      }
    }
  } catch {
    // Untrusted errors may be Proxies. Diagnostics must remain best-effort.
  }
  return 'UNKNOWN_IMPORT_ERROR'
}

const createImportFailureDiagnostic = (
  error: unknown,
  stage: ImportFailureStage,
): ImportFailureDiagnostic => ({
  errorCode: readSafeErrorCode(error),
  issueCodes: [],
  stage,
})

const getKnownImportErrorMessage = (
  error: ProductionBackupImportError,
  translate?: Translate,
): string => {
  if (error.code === 'UNSUPPORTED_LEGACY_BACKUP') {
    return translate
      ? translate('options.importExport.unsupportedLegacyBackup')
      : 'このバックアップ形式はサポートされていません。'
  }
  if (error.code === 'UNSUPPORTED_FUTURE_SCHEMA') {
    return translate
      ? translate('options.importExport.unsupportedFutureBackup')
      : 'このバックアップは新しいバージョンで作成されているため、現在のバージョンではインポートできません。'
  }
  return translate
    ? translate('options.importExport.importFormatError')
    : 'インポートされたデータの形式が正しくありません'
}

const getImportFailureMessage = (
  error: unknown,
  diagnostic: ImportFailureDiagnostic,
  translate?: Translate,
): string => {
  if (error instanceof ProductionBackupImportError) {
    return getKnownImportErrorMessage(error, translate)
  }
  if (diagnostic.errorCode === 'IMPORT_PREVIEW_STALE') {
    return translate
      ? translate('options.importExport.previewStale')
      : 'プレビュー後にデータが変更されました。戻って最新の差分を確認してください。'
  }
  const baseMessage = translate
    ? translate('options.importExport.importError')
    : 'データのインポート中にエラーが発生しました'
  return `${baseMessage} (${diagnostic.stage}: ${diagnostic.errorCode})`
}

const downloadAsJson = async (
  data: unknown,
  filename: string,
): Promise<void> => {
  const json = JSON.stringify(data)
  const blob = new Blob([json], {
    type: 'application/json',
  })
  assertBackupSerializedBytes(blob.size)
  const anchor = document.createElement('a')
  const url = URL.createObjectURL(blob)
  try {
    anchor.href = url
    anchor.download = filename
    document.body.append(anchor)
    anchor.click()

    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0)
    })
  } finally {
    try {
      anchor.remove()
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

const getReplacedMessage = (
  preview: BackupV2Inspection['preview'],
  translate?: Translate,
): string => {
  const timestamp = formatLocaleDateTime(new Date(preview.exportedAt).getTime())
  return translate
    ? translate('options.importExport.replaceSuccess', undefined, {
        timestamp,
        unresolved: '',
        version: preview.appVersion,
      })
    : `設定とタブデータを置き換えました（バージョン: ${preview.appVersion}、作成日時: ${timestamp}）`
}

const getConcurrentChangeMessage = (translate?: Translate): string =>
  translate
    ? translate('options.importExport.importConcurrentChange')
    : '復元後に別の画面でデータが更新されました。最新の状態を確認してください。'

const getImportSuccessMessage = (
  imported: ImportBackupV2Result,
  preview: BackupV2Inspection['preview'],
  translate?: Translate,
): string => {
  const message = imported.concurrentChange
    ? getConcurrentChangeMessage(translate)
    : getReplacedMessage(preview, translate)
  if (!imported.autoDeletePaused) {
    return message
  }
  const notice = translate
    ? translate('options.importExport.autoDeletePaused')
    : '取り込んだ URL が消えないように、自動削除を止めました。'
  return `${message} ${notice}`
}

const importSettings = async (
  jsonData: string,
  translate?: Translate,
  options?: BackupImportOptions,
): Promise<ImportResult> => {
  let stage: ImportFailureStage = 'format-detection'
  try {
    const gateResult = assertProductionImportAllowed(jsonData)

    stage = 'v2-overwrite'
    const imported = options
      ? await importBackupV2WithRecovery(gateResult.inspection, options)
      : await importBackupV2WithRecovery(gateResult.inspection)
    return {
      message: getImportSuccessMessage(
        imported,
        gateResult.inspection.preview,
        translate,
      ),
      success: true,
    }
  } catch (error) {
    const diagnostic = createImportFailureDiagnostic(error, stage)
    logger.error(
      'options_backup_import_failed',
      {
        code: diagnostic.errorCode,
      },
      {
        action: IMPORT_FAILURE_ACTIONS[diagnostic.stage],
      },
    )
    return {
      diagnostic,
      success: false,
      message: getImportFailureMessage(error, diagnostic, translate),
    }
  }
}

type ImportPreview = {
  readonly comparison?: {
    readonly current: BackupImportCurrent
    readonly incoming: BackupV2Inspection['data']
    /** 期限切れの件数を数える基準時刻。 */
    readonly checkedAt: number
    readonly changes: readonly BackupImportChange[]
  }
  readonly categoriesCount: number
  readonly domainsCount: number
  readonly hasAiChat: boolean
  readonly hasAnalytics: boolean
  readonly projectsCount: number
  readonly timestamp: string
  readonly version: string
}

type ImportPreviewResult =
  | {
      readonly message: string
      readonly preview: ImportPreview
      readonly success: true
    }
  | {
      readonly diagnostic: ImportFailureDiagnostic
      readonly message: string
      readonly success: false
    }

const getImportPreview = (
  jsonData: string,
  translate?: Translate,
): ImportPreviewResult => {
  try {
    const { inspection } = assertProductionImportAllowed(jsonData)
    const domainCollections = inspection.data.savedTabs.collections.filter(
      (collection) => collection.definition.type === 'domain',
    ).length
    const customCollections =
      inspection.data.savedTabs.collections.length - domainCollections
    return {
      success: true,
      message: 'データの解析に成功しました',
      preview: {
        version: inspection.preview.appVersion,
        timestamp: inspection.preview.exportedAt,
        categoriesCount: inspection.preview.entityCounts.categories,
        domainsCount: domainCollections,
        projectsCount: customCollections,
        hasAiChat: inspection.preview.entityCounts.conversations > 0,
        hasAnalytics: inspection.preview.entityCounts.analyticsViews > 0,
      },
    }
  } catch (error) {
    const diagnostic = createImportFailureDiagnostic(error, 'format-detection')
    return {
      diagnostic,
      success: false,
      message: getImportFailureMessage(error, diagnostic, translate),
    }
  }
}

const prepareImportPreview = async (
  jsonData: string,
  translate?: Translate,
): Promise<ImportPreviewResult> => {
  const result = getImportPreview(jsonData, translate)
  if (!result.success) {
    return result
  }
  try {
    const { inspection } = assertProductionImportAllowed(jsonData)
    const current = await readBackupImportCurrent()
    const incoming = BackupMapper.toBackupData(
      BackupMapper.toLogicalSnapshot(inspection.data, 0),
      normalizeImportedSettings(inspection.data.userSettings),
    )
    return {
      ...result,
      preview: {
        ...result.preview,
        comparison: {
          current,
          incoming,
          checkedAt: Date.now(),
          changes: createBackupImportDiff(current.data, incoming),
        },
      },
    }
  } catch (error) {
    const diagnostic = createImportFailureDiagnostic(error, 'v2-overwrite')
    return {
      success: false,
      diagnostic,
      message: getImportFailureMessage(error, diagnostic, translate),
    }
  }
}

export {
  downloadAsJson,
  getImportPreview,
  importSettings,
  prepareImportPreview,
}
export type {
  ImportFailureDiagnostic,
  ImportFailureStage,
  ImportPreview,
  ImportPreviewResult,
  ImportResult,
  Translate,
}
