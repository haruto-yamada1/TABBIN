import { createParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import type { ParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import type { PersistenceV2Url } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { createUrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import type { UrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import { createSavedAt } from '@/contexts/saved-tabs/domain/value-objects/SavedAt'
import { createUrl } from '@/contexts/saved-tabs/domain/value-objects/Url'
import { createUrlRecordId } from '@/contexts/saved-tabs/domain/value-objects/UrlRecordId'

/**
 * `UrlRecord` の集合を factory と同じ検証で正規化する。
 *
 * 生成済み entity の配列であっても、保存境界では ID の一意性を再検証し、
 * 各レコードを `createUrlRecord` 経由で再構築して型 cast で混入した
 * 不正な ID / URL / 時刻を拒否する。
 */
export const normalizeUrlRecords = (
  records: readonly UrlRecord[],
): UrlRecord[] => {
  const seen = new Set<string>()
  return records.map((record) => {
    const normalized = createUrlRecord({
      ...(record.favIconUrl === undefined
        ? {}
        : { favIconUrl: record.favIconUrl }),
      ...(record.isFavorite === undefined
        ? {}
        : { isFavorite: record.isFavorite }),
      id: record.id,
      savedAt: record.savedAt,
      title: record.title,
      url: record.url,
    })
    if (seen.has(normalized.id)) {
      throw new SavedTabsDomainError(
        'UrlRecord に重複した ID があります',
        'INVALID_URL_RECORD',
      )
    }
    seen.add(normalized.id)
    return normalized
  })
}

const assertTimestampProvenance = (value: unknown): void => {
  if (value !== undefined && value !== 'exact' && value !== 'legacy-fallback') {
    throw new SavedTabsDomainError(
      'UrlRecord の時刻 provenance が不正です',
      'INVALID_URL_RECORD',
    )
  }
}

/**
 * 永続化表現の `PersistenceV2Url` 集合を復元境界で検証する。
 *
 * ID / URL / normalizedUrl / title / favIconUrl / isFavorite の型と、
 * firstSavedAt <= lastSavedAt の時刻関係、provenance の値を検証し、
 * 重複 ID を拒否する。任意属性と provenance は落とさずに保持し、
 * 入力オブジェクトとは別のオブジェクトを返す。
 */
export const normalizePersistenceUrls = (
  records: readonly PersistenceV2Url[],
): PersistenceV2Url[] => {
  const seen = new Set<string>()
  return records.map((record) => {
    const id = createUrlRecordId(record.id)
    createUrl(record.url)
    createUrl(record.normalizedUrl)
    createUrlRecord({
      ...(record.favIconUrl === undefined
        ? {}
        : { favIconUrl: record.favIconUrl }),
      ...(record.isFavorite === undefined
        ? {}
        : { isFavorite: record.isFavorite }),
      id: record.id,
      savedAt: record.lastSavedAt,
      title: record.title,
      url: record.url,
    })
    const firstSavedAt = createSavedAt(record.firstSavedAt)
    createSavedAt(record.updatedAt)
    assertTimestampProvenance(record.firstSavedAtProvenance)
    assertTimestampProvenance(record.lastSavedAtProvenance)
    if (firstSavedAt > createSavedAt(record.lastSavedAt)) {
      throw new SavedTabsDomainError(
        'UrlRecord の時刻関係が不正です',
        'INVALID_URL_RECORD',
      )
    }
    if (seen.has(id)) {
      throw new SavedTabsDomainError(
        'UrlRecord に重複した ID があります',
        'INVALID_URL_RECORD',
      )
    }
    seen.add(id)
    return { ...record, id }
  })
}

/**
 * `ParentCategory` の集合を factory と同じ検証で正規化する。
 *
 * カテゴリ ID の一意性と、1 つの collection が複数のカテゴリへ
 * 同時に所属しない所有権の一意性を検証する。各カテゴリは
 * `createParentCategory` 経由で再構築する（不正 domain の relation を
 * 除外する既存の互換挙動は factory と同一に保つ）。
 */
export const normalizeParentCategories = (
  categories: readonly ParentCategory[],
): ParentCategory[] => {
  const seenCategoryIds = new Set<string>()
  const seenCollectionIds = new Set<string>()
  return categories.map((category) => {
    const normalized = createParentCategory({
      collections: category.collections.map(({ domain, id }) => ({
        domain,
        id,
      })),
      id: category.id,
      name: category.name,
    })
    if (seenCategoryIds.has(normalized.id)) {
      throw new SavedTabsDomainError(
        'ParentCategory に重複した ID があります',
        'INVALID_PARENT_CATEGORY',
      )
    }
    seenCategoryIds.add(normalized.id)
    for (const { id } of normalized.collections) {
      if (seenCollectionIds.has(id)) {
        throw new SavedTabsDomainError(
          'ParentCategory の collection が複数の category に重複しています',
          'INVALID_PARENT_CATEGORY',
        )
      }
      seenCollectionIds.add(id)
    }
    return normalized
  })
}
