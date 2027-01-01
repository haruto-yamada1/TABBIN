import type {
  PersistenceV2Collection,
  PersistenceV2Snapshot,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import type {
  TabGroup,
  TabGroupMembership,
} from '@/contexts/saved-tabs/domain/entities/TabGroup'

/**
 * 保存 URL が0件になったサイトの記録を残すかを決める pure ポリシー。
 *
 * 子カテゴリ（自動分類のキーワードを含む）、親カテゴリへの所属、未分類の
 * 位置は、利用者がサイトに対して行った設定なので、URL が0件になっても
 * 残す。開く・削除・自動削除のどの経路でも同じ条件を使う (#1347)。
 */
const hasUserSettings = (
  {
    groupId,
    uncategorizedCategoryPosition,
  }: Pick<PersistenceV2Collection, 'groupId' | 'uncategorizedCategoryPosition'>,
  hasCategories: boolean,
): boolean =>
  hasCategories ||
  groupId !== undefined ||
  uncategorizedCategoryPosition !== undefined

/**
 * 所属を `memberships` に置き換えた `TabGroup` を返す。
 * URL も設定もなくなる場合は、サイトの記録ごと取り除くため空配列を返す。
 *
 * @example
 * ```ts
 * const updated = groups.flatMap((group) =>
 *   replaceTabGroupMemberships(group, remainingMemberships),
 * )
 * ```
 */
export const replaceTabGroupMemberships = (
  group: TabGroup,
  memberships: readonly TabGroupMembership[],
): TabGroup[] =>
  memberships.length > 0 ||
  hasUserSettings(group.collection, group.collectionCategories.length > 0)
    ? [{ ...group, memberships }]
    : []

/**
 * URL を外した後の保存状態から、残すコレクションを返す。
 * 取り除くのは、`affectedIds` に含まれ、URL も設定もないサイトだけ。
 */
export const retainDomainCollections = (
  {
    categories,
    collections,
    memberships,
  }: Pick<PersistenceV2Snapshot, 'categories' | 'collections' | 'memberships'>,
  affectedIds: ReadonlySet<string>,
): PersistenceV2Collection[] => {
  const idsWithUrls = new Set(
    memberships.map(({ collectionId }) => collectionId),
  )
  const idsWithCategories = new Set(
    categories.map(({ collectionId }) => collectionId),
  )
  return collections.filter(
    (collection) =>
      collection.definition.type !== 'domain' ||
      !affectedIds.has(collection.id) ||
      idsWithUrls.has(collection.id) ||
      hasUserSettings(collection, idsWithCategories.has(collection.id)),
  )
}
