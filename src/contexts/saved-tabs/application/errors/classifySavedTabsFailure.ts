import type { PersistenceBootstrapErrorCode } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import { PersistenceRevisionConflictError } from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import type { SavedTabsDomainErrorCode } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'

import { BrowserOpenError } from './BrowserOpenError'
import type { BrowserOpenFailureReason } from './BrowserOpenError'
import { PersistenceCommitIntegrityError } from './PersistenceCommitIntegrityError'
import { PersistenceUnavailableError } from './PersistenceUnavailableError'
import { SavedTabsOrganizationError } from './SavedTabsOrganizationError'
import type { SavedTabsOrganizationErrorCode } from './SavedTabsOrganizationError'
import { UrlOpeningPostProcessingError } from './UrlOpeningPostProcessingError'

type FailureKind =
  | 'invalid-input'
  | 'invariant'
  | 'not-found'
  | 'conflict'
  | 'unavailable'
  | 'permission'
  | 'rejected'
  | 'partial-success'
  | 'unknown'

type RetryPolicy = 'never' | 'after-resolution' | 'reconcile-first'

const domainKinds: Record<SavedTabsDomainErrorCode, FailureKind> = {
  INVALID_URL: 'invalid-input',
  INVALID_DOMAIN_NAME: 'invalid-input',
  INVALID_CATEGORY_NAME: 'invalid-input',
  INVALID_ID: 'invalid-input',
  INVALID_SAVED_AT: 'invalid-input',
  INVALID_TAB_GROUP: 'invariant',
  INVALID_URL_RECORD: 'invariant',
  INVALID_PARENT_CATEGORY: 'invariant',
  INVALID_CUSTOM_PROJECT: 'invariant',
  TAB_GROUP_NOT_FOUND: 'not-found',
  URL_RECORD_NOT_FOUND: 'not-found',
  PARENT_CATEGORY_NOT_FOUND: 'not-found',
  PARENT_CATEGORY_NOT_EMPTY: 'conflict',
}

const organizationKinds: Record<SavedTabsOrganizationErrorCode, FailureKind> = {
  INVALID_PROPOSAL: 'invalid-input',
  TARGET_NOT_FOUND: 'not-found',
  DUPLICATE_PROJECT_NAME: 'conflict',
  NO_CHANGES: 'rejected',
  STALE_PREVIEW: 'conflict',
  PREVIEW_UNAVAILABLE: 'unavailable',
  UNDO_UNAVAILABLE: 'unavailable',
  UNDO_CONFLICT: 'conflict',
  INTEGRITY_ERROR: 'invariant',
  COMMIT_FAILED: 'unknown',
  SESSION_CAPACITY: 'unavailable',
}

const persistenceKinds: Record<PersistenceBootstrapErrorCode, FailureKind> = {
  PERSISTENCE_COORDINATION_UNAVAILABLE: 'unavailable',
  PERSISTENCE_RECOVERY_REQUIRED: 'unavailable',
}

const browserKinds: Record<BrowserOpenFailureReason, FailureKind> = {
  permission: 'permission',
  restrictedUrl: 'invalid-input',
  tabLimit: 'unavailable',
  unavailable: 'unavailable',
  unknown: 'unknown',
}

const retryPolicies: Record<FailureKind, RetryPolicy> = {
  'invalid-input': 'after-resolution',
  invariant: 'reconcile-first',
  'not-found': 'after-resolution',
  conflict: 'after-resolution',
  unavailable: 'after-resolution',
  permission: 'after-resolution',
  rejected: 'never',
  'partial-success': 'reconcile-first',
  unknown: 'reconcile-first',
}

const classifyKind = (error: unknown): FailureKind => {
  if (error instanceof UrlOpeningPostProcessingError) {
    return 'partial-success'
  }
  if (error instanceof SavedTabsDomainError) {
    return domainKinds[error.code]
  }
  if (error instanceof SavedTabsOrganizationError) {
    return organizationKinds[error.code]
  }
  if (error instanceof BrowserOpenError) {
    return browserKinds[error.reason]
  }
  if (error instanceof PersistenceRevisionConflictError) {
    return 'conflict'
  }
  if (error instanceof PersistenceCommitIntegrityError) {
    return 'invariant'
  }
  if (error instanceof PersistenceUnavailableError) {
    return persistenceKinds[error.code]
  }
  return 'unknown'
}

/**
 * 既存例外を安全な業務上の失敗分類へ変換する。
 * message、cause、URL は返さず、再実行の判断も呼び出し側に委ねる。
 * キャンセルは例外ではなく既存の結果 DTO で扱う。
 *
 * @example
 * classifySavedTabsFailure(new BrowserOpenError('permission'))
 * // { kind: 'permission', retry: 'after-resolution' }
 */
export const classifySavedTabsFailure = (
  error: unknown,
): Readonly<{ kind: FailureKind; retry: RetryPolicy }> => {
  // 未信頼の例外値（Proxy 等）でも分類失敗を成功に変えない。
  let kind: FailureKind = 'unknown'
  try {
    const candidate = classifyKind(error)
    if (
      typeof candidate === 'string' &&
      Object.hasOwn(retryPolicies, candidate)
    ) {
      kind = candidate
    }
  } catch {
    return { kind, retry: retryPolicies[kind] }
  }
  return { kind, retry: retryPolicies[kind] }
}
