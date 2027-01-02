import type {
  PersistenceV2Collection,
  PersistenceV2CollectionMembership,
  PersistenceV2Snapshot,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'

type Ranked = { readonly sortOrder: number }

/**
 * 番号が重なった一覧だけに、0 からの番号を振り直す。重なりがなければ渡された
 * 配列をそのまま返すので、欠番や間隔のある番号は変わらない。
 *
 * 同じ番号の項目は ID の順に並べる。IndexedDB はこの順で記録を返すため、
 * 修復の前に画面へ出ていた並びがそのまま残る。
 */
const separateOverlappingOrders = <Item extends Ranked>(
  items: readonly Item[],
  idOf: (item: Item) => string,
): readonly Item[] => {
  if (new Set(items.map(({ sortOrder }) => sortOrder)).size === items.length) {
    return items
  }
  return items
    .toSorted(
      (left, right) =>
        left.sortOrder - right.sortOrder || (idOf(left) < idOf(right) ? -1 : 1),
    )
    .map((item, sortOrder) =>
      item.sortOrder === sortOrder ? item : { ...item, sortOrder },
    )
}

/**
 * Custom モードの、番号が重なったプロジェクトと URL の並び順を直す (#1316)。
 *
 * 以前は、検索中に並べ替えると、見えている項目だけに 0 から番号を付けていた。
 * 隠れていた項目と番号が重なった後では、元の順序は分からない。今の画面の並びを
 * 正しい順序とみなして、番号の重なりだけをなくす。並び順以外の項目と
 * `updatedAt` は変えない。直すものがなければ、同じ参照を返す。
 */
export const repairOverlappingCustomOrders = (
  snapshot: PersistenceV2Snapshot,
): PersistenceV2Snapshot => {
  const customs = snapshot.collections.filter(
    ({ definition }) => definition.type === 'custom',
  )
  const membershipsByProject = new Map<
    string,
    PersistenceV2CollectionMembership[]
  >(customs.map(({ id }) => [id, []]))
  for (const membership of snapshot.memberships) {
    membershipsByProject.get(membership.collectionId)?.push(membership)
  }

  const replacedCollections = new Map<string, PersistenceV2Collection>()
  const orderedCustoms = separateOverlappingOrders(customs, ({ id }) => id)
  if (orderedCustoms !== customs) {
    for (const collection of orderedCustoms) {
      replacedCollections.set(collection.id, collection)
    }
  }
  const replacedMemberships = new Map<
    string,
    Map<string, PersistenceV2CollectionMembership>
  >()
  for (const [projectId, memberships] of membershipsByProject) {
    const ordered = separateOverlappingOrders(memberships, ({ urlId }) => urlId)
    if (ordered !== memberships) {
      replacedMemberships.set(
        projectId,
        new Map(ordered.map((membership) => [membership.urlId, membership])),
      )
    }
  }

  if (replacedCollections.size === 0 && replacedMemberships.size === 0) {
    return snapshot
  }
  return {
    ...snapshot,
    collections: snapshot.collections.map(
      (collection) => replacedCollections.get(collection.id) ?? collection,
    ),
    memberships: snapshot.memberships.map(
      (membership) =>
        replacedMemberships
          .get(membership.collectionId)
          ?.get(membership.urlId) ?? membership,
    ),
  }
}
