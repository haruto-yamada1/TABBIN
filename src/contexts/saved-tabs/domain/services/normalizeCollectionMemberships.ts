import type { PersistenceV2CollectionMembership } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import { createUrlRecordId } from '@/contexts/saved-tabs/domain/value-objects/UrlRecordId'
import type { UrlRecordId } from '@/contexts/saved-tabs/domain/value-objects/UrlRecordId'

type CollectionKind = 'TabGroup' | 'CustomProject'

/**
 * 集約の membership を検証し、所有 ID と URL ID を型付きの値に変換する。
 * 別集約への所属と同一集約内の重複を拒否し、任意属性を保持する。
 *
 * @example
 * normalizeCollectionMemberships('TabGroup', groupId, memberships)
 */
export const normalizeCollectionMemberships = <Id extends string>(
  kind: CollectionKind,
  id: Id,
  input: readonly PersistenceV2CollectionMembership[],
): (Omit<PersistenceV2CollectionMembership, 'collectionId' | 'urlId'> & {
  readonly collectionId: Id
  readonly urlId: UrlRecordId
})[] => {
  const code =
    kind === 'TabGroup' ? 'INVALID_TAB_GROUP' : 'INVALID_CUSTOM_PROJECT'
  const seen = new Set<string>()
  return input.map((membership) => {
    if (membership.collectionId !== id) {
      throw new SavedTabsDomainError(
        `${kind} の membership が別の collection を参照しています`,
        code,
      )
    }
    const urlId = createUrlRecordId(membership.urlId)
    if (seen.has(urlId)) {
      throw new SavedTabsDomainError(
        `${kind} の memberships に重複した URL ID があります`,
        code,
      )
    }
    seen.add(urlId)
    const { addedAtProvenance, categoryId, notes, ...requiredMembership } =
      membership
    return {
      ...requiredMembership,
      ...(addedAtProvenance === undefined ? {} : { addedAtProvenance }),
      ...(categoryId === undefined ? {} : { categoryId }),
      collectionId: id,
      ...(notes === undefined ? {} : { notes }),
      urlId,
    }
  })
}
