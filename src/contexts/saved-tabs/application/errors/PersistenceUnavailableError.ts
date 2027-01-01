import type { PersistenceBootstrapErrorCode } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'

export class PersistenceUnavailableError extends Error {
  /** 復旧画面の修復操作で直せると確認できた場合だけ true。 */
  readonly canRepair: boolean
  readonly code: PersistenceBootstrapErrorCode

  constructor(
    code: PersistenceBootstrapErrorCode,
    options?: ErrorOptions & {
      readonly canRepair?: boolean
      readonly message?: string
    },
  ) {
    super(options?.message ?? `Persistence is unavailable (${code}).`, options)
    this.name = 'PersistenceUnavailableError'
    this.canRepair = options?.canRepair ?? false
    this.code = code
  }
}
