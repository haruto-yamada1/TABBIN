import { describe, expect, it } from 'vitest'

import { PersistenceRevisionConflictError } from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'

import { BrowserOpenError } from './BrowserOpenError'
import { classifySavedTabsFailure } from './classifySavedTabsFailure'
import { PersistenceCommitIntegrityError } from './PersistenceCommitIntegrityError'
import { PersistenceUnavailableError } from './PersistenceUnavailableError'
import { SavedTabsOrganizationError } from './SavedTabsOrganizationError'
import { UrlOpeningPostProcessingError } from './UrlOpeningPostProcessingError'

describe('classifySavedTabsFailure', () => {
  it('requires a fresh read after revision conflicts and hides revision metadata', () => {
    expect(
      classifySavedTabsFailure(new PersistenceRevisionConflictError(4, 5)),
    ).toStrictEqual({ kind: 'conflict', retry: 'after-resolution' })
    expect(
      classifySavedTabsFailure({
        name: 'PersistenceRevisionConflictError',
        expectedRevision: 4,
        actualRevision: 5,
      }),
    ).toStrictEqual({ kind: 'unknown', retry: 'reconcile-first' })
  })

  it('treats a rolled-back unreadable commit as an invariant failure', () => {
    expect(
      classifySavedTabsFailure(new PersistenceCommitIntegrityError()),
    ).toStrictEqual({ kind: 'invariant', retry: 'reconcile-first' })
  })

  it.each([
    ['INVALID_URL', 'invalid-input'],
    ['INVALID_DOMAIN_NAME', 'invalid-input'],
    ['INVALID_CATEGORY_NAME', 'invalid-input'],
    ['INVALID_ID', 'invalid-input'],
    ['INVALID_SAVED_AT', 'invalid-input'],
    ['INVALID_TAB_GROUP', 'invariant'],
    ['INVALID_URL_RECORD', 'invariant'],
    ['INVALID_PARENT_CATEGORY', 'invariant'],
    ['INVALID_CUSTOM_PROJECT', 'invariant'],
    ['TAB_GROUP_NOT_FOUND', 'not-found'],
    ['URL_RECORD_NOT_FOUND', 'not-found'],
    ['PARENT_CATEGORY_NOT_FOUND', 'not-found'],
    ['PARENT_CATEGORY_NOT_EMPTY', 'conflict'],
  ] as const)('classifies domain code %s as %s', (code, kind) => {
    expect(
      classifySavedTabsFailure(new SavedTabsDomainError('private', code)),
    ).toStrictEqual({
      kind,
      retry: kind === 'invariant' ? 'reconcile-first' : 'after-resolution',
    })
  })

  it.each([
    ['INVALID_PROPOSAL', 'invalid-input', 'after-resolution'],
    ['TARGET_NOT_FOUND', 'not-found', 'after-resolution'],
    ['DUPLICATE_PROJECT_NAME', 'conflict', 'after-resolution'],
    ['NO_CHANGES', 'rejected', 'never'],
    ['STALE_PREVIEW', 'conflict', 'after-resolution'],
    ['PREVIEW_UNAVAILABLE', 'unavailable', 'after-resolution'],
    ['UNDO_UNAVAILABLE', 'unavailable', 'after-resolution'],
    ['UNDO_CONFLICT', 'conflict', 'after-resolution'],
    ['INTEGRITY_ERROR', 'invariant', 'reconcile-first'],
    ['COMMIT_FAILED', 'unknown', 'reconcile-first'],
    ['SESSION_CAPACITY', 'unavailable', 'after-resolution'],
  ] as const)('classifies organization code %s', (code, kind, retry) => {
    expect(
      classifySavedTabsFailure(new SavedTabsOrganizationError(code)),
    ).toStrictEqual({ kind, retry })
  })

  it.each([
    ['permission', 'permission', 'after-resolution'],
    ['restrictedUrl', 'invalid-input', 'after-resolution'],
    ['tabLimit', 'unavailable', 'after-resolution'],
    ['unavailable', 'unavailable', 'after-resolution'],
    ['unknown', 'unknown', 'reconcile-first'],
  ] as const)('classifies browser reason %s', (reason, kind, retry) => {
    expect(
      classifySavedTabsFailure(new BrowserOpenError(reason)),
    ).toStrictEqual({
      kind,
      retry,
    })
  })

  it.each([
    'PERSISTENCE_COORDINATION_UNAVAILABLE',
    'PERSISTENCE_RECOVERY_REQUIRED',
  ] as const)('requires resolution of persistence failure %s', (code) => {
    expect(
      classifySavedTabsFailure(
        new PersistenceUnavailableError(code, {
          cause: new Error('private backup'),
        }),
      ),
    ).toStrictEqual({ kind: 'unavailable', retry: 'after-resolution' })
  })

  it('classifies a persistence error with an unknown runtime code as unknown', () => {
    const forged = new PersistenceUnavailableError(
      'PERSISTENCE_COORDINATION_UNAVAILABLE',
    )
    Object.defineProperty(forged, 'code', {
      value: 'PERSISTENCE_FUTURE_CODE',
    })
    expect(classifySavedTabsFailure(forged)).toStrictEqual({
      kind: 'unknown',
      retry: 'reconcile-first',
    })
  })

  it('does not expose opened, failed or cancelled URLs or allow blind replay', () => {
    const error = new UrlOpeningPostProcessingError(
      ['https://example.test/private'],
      [{ url: 'https://example.test/failed', reason: 'permission' }],
      ['https://example.test/cancelled'],
    )

    expect(classifySavedTabsFailure(error)).toStrictEqual({
      kind: 'partial-success',
      retry: 'reconcile-first',
    })
  })

  it.each([
    null,
    undefined,
    'private URL',
    new Error('private prompt'),
    { code: 'INVALID_URL', reason: 'permission' },
  ])('does not trust arbitrary thrown values %#', (error) => {
    expect(classifySavedTabsFailure(error)).toStrictEqual({
      kind: 'unknown',
      retry: 'reconcile-first',
    })
  })

  it('handles a thrown value with an inaccessible prototype', () => {
    const error = new Proxy(
      {},
      {
        getPrototypeOf: () => {
          throw new Error('private diagnostic')
        },
      },
    )

    expect(classifySavedTabsFailure(error)).toStrictEqual({
      kind: 'unknown',
      retry: 'reconcile-first',
    })
  })
})
