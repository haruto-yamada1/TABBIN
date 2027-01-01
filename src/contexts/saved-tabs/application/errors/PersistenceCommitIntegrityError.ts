import type { StorageIntegrityReport } from '@/contexts/saved-tabs/domain/services/PersistenceIntegrityChecker'

/**
 * commit すると保存データ全体が読めなくなるため、書き込みを取り消したことを表す。
 *
 * 保存済みのデータは無傷なので、復旧画面を出す `PersistenceUnavailableError`
 * とは区別する。`report` は記録の形が不正で検査まで進めなかった場合は持たない。
 */
export class PersistenceCommitIntegrityError extends Error {
  readonly report: StorageIntegrityReport | undefined

  constructor(
    options: ErrorOptions & { readonly report?: StorageIntegrityReport } = {},
  ) {
    const codes = new Set(options.report?.issues.map(({ code }) => code))
    super(
      `Persistence commit was rolled back because it would leave unreadable data (${[...codes].join(', ') || 'INVALID_RECORD'}).`,
      options,
    )
    this.name = 'PersistenceCommitIntegrityError'
    this.report = options.report
  }
}
