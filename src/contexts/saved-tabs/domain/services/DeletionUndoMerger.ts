import type {
  PersistenceV2Collection,
  PersistenceV2CollectionCategory,
  PersistenceV2CollectionMembership,
  PersistenceV2Snapshot,
  PersistenceV2Url,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { UNCATEGORIZED_PROJECT_ID } from '@/contexts/saved-tabs/domain/entities/UncategorizedProject'

/** 一覧用の snapshot は `normalizedUrl` を持たないことがある。 */
type UndoUrl = Pick<PersistenceV2Url, 'id' | 'url'> &
  Partial<Pick<PersistenceV2Url, 'normalizedUrl'>>

export type UndoRecords<Url extends UndoUrl = PersistenceV2Url> = Pick<
  PersistenceV2Snapshot,
  'categories' | 'collections' | 'memberships'
> & { readonly urls: readonly Url[] }

/** 削除の対象。サイトを削除すると、そのサイトの URL もすべて対象になる。 */
export type DeletionTarget = {
  readonly tabGroupIds?: readonly string[]
  readonly urls?: readonly string[]
}

const withoutSettings = ({
  groupId: _groupId,
  uncategorizedCategoryPosition: _position,
  ...collection
}: PersistenceV2Collection): PersistenceV2Collection => collection

/**
 * 削除前の記録から、その削除で失われたものだけを取り出す。
 *
 * URL を削除しても、サイトごと削除しても、設定のあるサイトは残る
 * (#1347, #1362)。そのため設定と子カテゴリは失われたものとして扱わない。
 * サイトやプロジェクトの記録は、所属を戻す先が分かるように含める。
 */
export const selectDeletedRecords = <Url extends UndoUrl>(
  before: UndoRecords<Url>,
  target: DeletionTarget,
): UndoRecords<Url> => {
  const siteIds = new Set(target.tabGroupIds)
  const targetUrls = new Set(target.urls)
  const urlIds = new Set([
    ...before.urls.filter(({ url }) => targetUrls.has(url)).map(({ id }) => id),
    ...before.memberships
      .filter(({ collectionId }) => siteIds.has(collectionId))
      .map(({ urlId }) => urlId),
  ])
  const memberships = before.memberships.filter(({ urlId }) =>
    urlIds.has(urlId),
  )
  const collectionIds = new Set([
    ...siteIds,
    ...memberships.map(({ collectionId }) => collectionId),
  ])
  return {
    categories: [],
    collections: before.collections
      .filter(({ id }) => collectionIds.has(id))
      .map(withoutSettings),
    memberships,
    urls: before.urls.filter(({ id }) => urlIds.has(id)),
  }
}

const findCurrentCollection = (
  deleted: PersistenceV2Collection,
  current: readonly PersistenceV2Collection[],
): PersistenceV2Collection | undefined => {
  const { definition } = deleted
  return (
    current.find(({ id }) => id === deleted.id) ??
    (definition.type === 'domain'
      ? // 同じサイトへ保存し直すと、新しい ID のサイトができる。
        current.find(
          (collection) =>
            collection.definition.type === 'domain' &&
            collection.definition.domain === definition.domain,
        )
      : // 削除後に消したプロジェクトは復活させず、その URL と同じ未分類へ戻す。
        current.find(({ id }) => id === UNCATEGORIZED_PROJECT_ID))
  )
}

/** 保存し直したサイトに、削除で失われた設定のうち、いまは無いものだけを補う。 */
const fillSettings = (
  collection: PersistenceV2Collection,
  deleted: PersistenceV2Collection,
): PersistenceV2Collection => {
  const groupId = collection.groupId ?? deleted.groupId
  const position =
    collection.uncategorizedCategoryPosition ??
    deleted.uncategorizedCategoryPosition
  return {
    ...collection,
    ...(groupId === undefined ? {} : { groupId }),
    ...(position === undefined
      ? {}
      : { uncategorizedCategoryPosition: position }),
  }
}

const mergeCollections = (
  current: readonly PersistenceV2Collection[],
  deleted: readonly PersistenceV2Collection[],
  groupIds: ReadonlySet<string>,
) => {
  const collections = [...current]
  const idMap = new Map<string, string>()
  for (const collection of deleted) {
    const { groupId, ...withoutGroup } = collection
    // 削除後に消した親カテゴリへは戻さない。
    const restorable =
      groupId === undefined || groupIds.has(groupId) ? collection : withoutGroup
    const existing = findCurrentCollection(collection, current)
    idMap.set(collection.id, existing?.id ?? collection.id)
    if (!existing) {
      collections.push(restorable)
    } else if (
      existing.id !== collection.id &&
      collection.definition.type === 'domain'
    ) {
      const index = collections.findIndex(({ id }) => id === existing.id)
      collections[index] = fillSettings(existing, restorable)
    }
  }
  return { collections, idMap }
}

const mergeCategories = (
  current: readonly PersistenceV2CollectionCategory[],
  deleted: readonly PersistenceV2CollectionCategory[],
  collectionIdMap: ReadonlyMap<string, string>,
) => {
  const categories = [...current]
  const idMap = new Map<string, string>()
  for (const category of deleted) {
    const collectionId = collectionIdMap.get(category.collectionId)
    if (collectionId === undefined) {
      continue
    }
    const existing = categories.find(
      (candidate) =>
        candidate.collectionId === collectionId &&
        (candidate.id === category.id || candidate.name === category.name),
    )
    idMap.set(category.id, existing?.id ?? category.id)
    if (!existing) {
      categories.push({ ...category, collectionId })
    }
  }
  return { categories, idMap }
}

const membershipKey = ({
  collectionId,
  urlId,
}: PersistenceV2CollectionMembership): string =>
  JSON.stringify([collectionId, urlId])

/**
 * 保存し直した URL が元のプロジェクトへ戻ったら、自動で付いた未分類への所属を
 * 外す。未分類でメモや分類を付けていれば、利用者の変更なので残す。
 */
const withoutAutomaticUncategorized = (
  memberships: readonly PersistenceV2CollectionMembership[],
  restoredProjectIdsByUrl: ReadonlyMap<string, ReadonlySet<string>>,
): readonly PersistenceV2CollectionMembership[] =>
  memberships.filter(({ categoryId, collectionId, notes, urlId }) => {
    const projectIds = restoredProjectIdsByUrl.get(urlId)
    return (
      collectionId !== UNCATEGORIZED_PROJECT_ID ||
      projectIds === undefined ||
      projectIds.has(UNCATEGORIZED_PROJECT_ID) ||
      Boolean(categoryId) ||
      Boolean(notes)
    )
  })

/** 保存すると末尾に付くため、先に追加された項目が後ろにあれば並べ替え済み。 */
const isMovedAfterSaving = (
  saved: PersistenceV2CollectionMembership,
  memberships: readonly PersistenceV2CollectionMembership[],
): boolean =>
  memberships.some(
    ({ addedAt, collectionId, sortOrder }) =>
      collectionId === saved.collectionId &&
      addedAt < saved.addedAt &&
      sortOrder > saved.sortOrder,
  )

/** 削除前の URL の ID から、同じ URL のいまの ID を引く。いまは無い URL は含めない。 */
export const mapToCurrentUrlIds = (
  current: readonly UndoUrl[],
  deleted: readonly UndoUrl[],
): ReadonlyMap<string, string> => {
  const currentIds = new Set(current.map(({ id }) => id))
  // `normalizedUrl` を持たない記録と照合できるよう、`url` でも引けるようにする。
  // 同じキーがあれば、後に並べた `normalizedUrl` を優先する。
  const currentIdByUrl = new Map([
    ...current.map(({ id, url }) => [url, id] as const),
    ...current.map(
      ({ id, normalizedUrl, url }) => [normalizedUrl ?? url, id] as const,
    ),
  ])
  return new Map(
    deleted.flatMap(({ id, normalizedUrl, url }) => {
      const currentId = currentIds.has(id)
        ? id
        : (currentIdByUrl.get(normalizedUrl ?? url) ?? currentIdByUrl.get(url))
      return currentId === undefined ? [] : [[id, currentId] as const]
    }),
  )
}

/**
 * 削除で失われた記録を、いまの記録へ統合する (#1273)。
 *
 * 削除後の変更を失わないよう、いまある記録は消さず、値も置き換えない。
 * 保存し直されて ID が変わった URL・サイト・子カテゴリは、いまの ID へ
 * 付け替える。入力は変更しない。
 */
export const mergeDeletedRecords = <Url extends UndoUrl>(
  current: UndoRecords<Url>,
  deleted: UndoRecords<Url>,
  groupIds: ReadonlySet<string>,
): UndoRecords<Url> => {
  const urlIdMap = mapToCurrentUrlIds(current.urls, deleted.urls)
  const urls = [
    ...current.urls,
    ...deleted.urls.filter(({ id }) => !urlIdMap.has(id)),
  ]
  const { collections, idMap: collectionIdMap } = mergeCollections(
    current.collections,
    deleted.collections,
    groupIds,
  )
  const { categories, idMap: categoryIdMap } = mergeCategories(
    current.categories,
    deleted.categories,
    collectionIdMap,
  )
  const urlIds = new Set(urls.map(({ id }) => id))
  const categoryOwner = new Map(
    categories.map(({ collectionId, id }) => [id, collectionId]),
  )
  const memberships = new Map(
    current.memberships.map((membership) => [
      membershipKey(membership),
      membership,
    ]),
  )
  const customIds = new Set(
    collections
      .filter(({ definition }) => definition.type === 'custom')
      .map(({ id }) => id),
  )
  const resavedProjectIds = new Map<string, Set<string>>()
  for (const membership of deleted.memberships) {
    const collectionId = collectionIdMap.get(membership.collectionId)
    const urlId = urlIdMap.get(membership.urlId) ?? membership.urlId
    // 削除後に別の操作で消えた URL への所属は、参照切れになるため戻さない。
    if (collectionId === undefined || !urlIds.has(urlId)) {
      continue
    }
    const { categoryId: previousCategoryId, ...rest } = membership
    const categoryId =
      previousCategoryId === undefined
        ? undefined
        : (categoryIdMap.get(previousCategoryId) ?? previousCategoryId)
    const restored: PersistenceV2CollectionMembership = {
      ...rest,
      // 削除後に消した子カテゴリへは戻さない。
      ...(categoryId !== undefined &&
      categoryOwner.get(categoryId) === collectionId
        ? { categoryId }
        : {}),
      collectionId,
      urlId,
    }
    if (urlId !== membership.urlId && customIds.has(collectionId)) {
      const projectIds = resavedProjectIds.get(urlId) ?? new Set()
      resavedProjectIds.set(urlId, projectIds.add(collectionId))
    }
    const key = membershipKey(restored)
    const existing = memberships.get(key)
    if (!existing) {
      memberships.set(key, restored)
    } else if (urlId !== membership.urlId) {
      // 保存し直した URL では、失われた分類・メモ・並び位置だけを補う。
      memberships.set(key, {
        ...restored,
        ...existing,
        sortOrder: isMovedAfterSaving(existing, current.memberships)
          ? existing.sortOrder
          : restored.sortOrder,
      })
    }
  }
  return {
    categories,
    collections,
    memberships: withoutAutomaticUncategorized(
      [...memberships.values()],
      resavedProjectIds,
    ),
    urls,
  }
}
