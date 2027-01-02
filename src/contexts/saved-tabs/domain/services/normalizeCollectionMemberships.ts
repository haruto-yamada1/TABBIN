import type {
  PersistenceV2CollectionCategory,
  PersistenceV2CollectionMembership,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import { restoreCategoryName } from '@/contexts/saved-tabs/domain/value-objects/CategoryName'
import { createSavedAt } from '@/contexts/saved-tabs/domain/value-objects/SavedAt'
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
    if (
      !Number.isSafeInteger(membership.sortOrder) ||
      createSavedAt(membership.addedAt) > createSavedAt(membership.updatedAt)
    ) {
      throw new SavedTabsDomainError(
        'membership の順序または時刻が不正です',
        code,
      )
    }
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

/** Collection 内の category 所有権、identity、rank、参照を検証し、入力配列と参照を分離する。 */
export const normalizeCollectionCategories = (
  kind: CollectionKind,
  id: string,
  categories: readonly PersistenceV2CollectionCategory[],
  memberships: readonly PersistenceV2CollectionMembership[],
): PersistenceV2CollectionCategory[] => {
  const code =
    kind === 'TabGroup' ? 'INVALID_TAB_GROUP' : 'INVALID_CUSTOM_PROJECT'
  const ids = new Set<string>()
  const result = categories.map((category) => {
    if (category.collectionId !== id) {
      throw new SavedTabsDomainError(
        `${kind} の category が別の collection を参照しています`,
        code,
      )
    }
    if (category.id.trim().length === 0 || ids.has(category.id)) {
      throw new SavedTabsDomainError(
        `${kind} の categories に不正な ID または重複があります`,
        code,
      )
    }
    if (
      !Number.isSafeInteger(category.sortOrder) ||
      createSavedAt(category.createdAt) > createSavedAt(category.updatedAt)
    ) {
      throw new SavedTabsDomainError(
        'category の順序または時刻が不正です',
        code,
      )
    }
    ids.add(category.id)
    return {
      ...category,
      collectionId: id,
      keywords: [...category.keywords],
      name: restoreCategoryName(category.name),
    }
  })
  for (const membership of memberships) {
    if (
      membership.categoryId !== undefined &&
      membership.categoryId !== '' &&
      !ids.has(membership.categoryId)
    ) {
      throw new SavedTabsDomainError(
        'membership が存在しない category を参照しています',
        code,
      )
    }
  }
  return result
}
