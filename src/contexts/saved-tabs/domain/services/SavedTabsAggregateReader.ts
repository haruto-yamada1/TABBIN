import { createCustomProject } from '@/contexts/saved-tabs/domain/entities/CustomProject'
import type { CustomProject } from '@/contexts/saved-tabs/domain/entities/CustomProject'
import { createParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import type { ParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import type {
  PersistenceV2Collection,
  PersistenceV2Snapshot,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { createTabGroup } from '@/contexts/saved-tabs/domain/entities/TabGroup'
import type { TabGroup } from '@/contexts/saved-tabs/domain/entities/TabGroup'
import { createUrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import type { UrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'

import { projectHostlessDomainCollection } from './HostlessDomainCollectionPolicy'
import { normalizePersistenceUrls } from './normalizeAggregateRecords'

export type DomainCollection = TabGroup['collection']
export type CustomCollection = CustomProject['collection']

export const isDomainCollection = (
  collection: PersistenceV2Collection,
): collection is DomainCollection => collection.definition.type === 'domain'

export const isCustomCollection = (
  collection: PersistenceV2Collection,
): collection is CustomCollection => collection.definition.type === 'custom'

export const orderDomainCollections = ({
  collections,
}: Pick<PersistenceV2Snapshot, 'collections'>): DomainCollection[] =>
  collections
    .filter(isDomainCollection)
    .toSorted(
      (left, right) =>
        left.sortOrder - right.sortOrder || left.id.localeCompare(right.id),
    )

const bySortOrder = (
  left: { readonly sortOrder: number },
  right: { readonly sortOrder: number },
): number => left.sortOrder - right.sortOrder

type CollectionRecords = Pick<
  PersistenceV2Snapshot,
  'categories' | 'collections' | 'memberships'
>

const createAggregates = <
  Collection extends PersistenceV2Collection,
  Aggregate,
>(
  { categories, collections, memberships }: CollectionRecords,
  isCollection: (
    collection: PersistenceV2Collection,
  ) => collection is Collection,
  createAggregate: (input: {
    readonly collection: Collection
    readonly collectionCategories: PersistenceV2Snapshot['categories']
    readonly memberships: PersistenceV2Snapshot['memberships']
  }) => Aggregate,
): Aggregate[] => {
  const categoriesByCollection = Map.groupBy(
    categories,
    ({ collectionId }) => collectionId,
  )
  const membershipsByCollection = Map.groupBy(
    memberships,
    ({ collectionId }) => collectionId,
  )
  return collections
    .filter(isCollection)
    .toSorted(bySortOrder)
    .map((collection) =>
      createAggregate({
        collection,
        collectionCategories: (
          categoriesByCollection.get(collection.id) ?? []
        ).toSorted(bySortOrder),
        memberships: (
          membershipsByCollection.get(collection.id) ?? []
        ).toSorted(bySortOrder),
      }),
    )
}

export const readTabGroups = (records: CollectionRecords): TabGroup[] =>
  createAggregates(records, isDomainCollection, createTabGroup)

export const readCustomProjects = (
  records: CollectionRecords,
): CustomProject[] =>
  createAggregates(records, isCustomCollection, createCustomProject)

export const readParentCategories = (
  records: Pick<PersistenceV2Snapshot, 'collections' | 'groups'>,
): ParentCategory[] => {
  const collections = orderDomainCollections(records)
  return records.groups.toSorted(bySortOrder).map((group) =>
    createParentCategory({
      collections: collections.flatMap(({ definition, groupId, id }) =>
        groupId === group.id ? [{ domain: definition.domain, id }] : [],
      ),
      id: group.id,
      name: group.name,
    }),
  )
}

export const readUrlRecords = ({
  urls,
}: Pick<PersistenceV2Snapshot, 'urls'>): UrlRecord[] =>
  urls.map((url) =>
    createUrlRecord({
      ...(url.favIconUrl !== undefined ? { favIconUrl: url.favIconUrl } : {}),
      ...(url.isFavorite !== undefined ? { isFavorite: url.isFavorite } : {}),
      id: url.id,
      savedAt: url.lastSavedAt,
      title: url.title,
      url: url.url,
    }),
  )

/**
 * 保存した後に、すべての記録を画面から読み込めることを確かめる。
 *
 * 1件でも読み込めない記録があると一覧全体を読み込めないため、外部のデータで
 * 置き換える前に呼ぶ。条件が読み込み側とずれないよう、同じ関数で組み立てる。
 * 「元に戻す」は `normalizedUrl` も検証するので、あわせて確かめる。
 */
export const assertReadableSavedTabs = (
  savedTabs: PersistenceV2Snapshot,
): void => {
  const listed = {
    ...savedTabs,
    collections: savedTabs.collections.map(projectHostlessDomainCollection),
  }
  readTabGroups(listed)
  readCustomProjects(listed)
  readParentCategories(listed)
  readUrlRecords(listed)
  normalizePersistenceUrls(listed.urls)
}
