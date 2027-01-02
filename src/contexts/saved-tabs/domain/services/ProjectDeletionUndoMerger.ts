import type {
  PersistenceV2Collection,
  PersistenceV2CollectionCategory,
  PersistenceV2CollectionMembership,
  PersistenceV2ProjectKeywordSettings,
  PersistenceV2Snapshot,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { UNCATEGORIZED_PROJECT_ID } from '@/contexts/saved-tabs/domain/entities/UncategorizedProject'
import { MAX_CATEGORY_NAME_LENGTH } from '@/contexts/saved-tabs/domain/value-objects/CategoryName'

import { mapToCurrentUrlIds } from './DeletionUndoMerger'

type ProjectRecords = Pick<
  PersistenceV2Snapshot,
  'categories' | 'collections' | 'memberships'
>
type SavedRecords = ProjectRecords & Pick<PersistenceV2Snapshot, 'urls'>

export type ProjectDeletionUndo = {
  /** 削除した直後の記録。削除が「未分類」へ足した所属を見分けるために使う。 */
  readonly after: ProjectRecords
  /** 削除する直前の記録。 */
  readonly before: SavedRecords
  readonly current: SavedRecords
  readonly projectId: string
}

const normalizeName = (name: string): string => name.trim().toLowerCase()

const nextSortOrder = (
  records: readonly { readonly sortOrder: number }[],
): number =>
  records.reduce((next, { sortOrder }) => Math.max(next, sortOrder + 1), 0)

const inCollection = <Value extends { readonly collectionId: string }>(
  records: readonly Value[],
  collectionId: string,
): Value[] => records.filter((record) => record.collectionId === collectionId)

const findMembership = (
  { memberships }: ProjectRecords,
  collectionId: string,
  urlId: string,
): PersistenceV2CollectionMembership | undefined =>
  memberships.find(
    (membership) =>
      membership.collectionId === collectionId && membership.urlId === urlId,
  )

const preferCurrent = (
  current: readonly string[],
  deleted: readonly string[],
): readonly string[] => (current.length > 0 ? current : deleted)

/** 作り直したプロジェクトの設定は残し、いまは空のキーワードだけを補う。 */
const fillProjectKeywords = (
  current: PersistenceV2Collection,
  deleted: PersistenceV2Collection,
): PersistenceV2Collection => {
  if (
    current.definition.type !== 'custom' ||
    deleted.definition.type !== 'custom'
  ) {
    return current
  }
  const now = current.definition.projectKeywords
  const lost = deleted.definition.projectKeywords
  const projectKeywords: PersistenceV2ProjectKeywordSettings = {
    domainKeywords: preferCurrent(now.domainKeywords, lost.domainKeywords),
    titleKeywords: preferCurrent(now.titleKeywords, lost.titleKeywords),
    urlKeywords: preferCurrent(now.urlKeywords, lost.urlKeywords),
  }
  return {
    ...current,
    definition: { ...current.definition, projectKeywords },
  }
}

/** 同じ名前のプロジェクトは作れないため、使われていれば番号を付ける。 */
const toUnusedName = (
  name: string,
  usedNames: ReadonlySet<string>,
  number = 1,
): string => {
  const suffix = number === 1 ? '' : ` (${number})`
  const candidate = suffix
    ? `${name.trim().slice(0, MAX_CATEGORY_NAME_LENGTH - suffix.length)}${suffix}`
    : name
  return usedNames.has(normalizeName(candidate))
    ? toUnusedName(name, usedNames, number + 1)
    : candidate
}

/**
 * 戻す先のプロジェクトを決める。
 *
 * 削除後に同じ名前で作り直していれば、そのプロジェクトへ戻す。削除前から
 * あった別のプロジェクトは、名前が同じになっていても中身を混ぜない。
 */
const resolveProject = (
  { before, current }: ProjectDeletionUndo,
  deleted: PersistenceV2Collection,
): { readonly isNew: boolean; readonly project: PersistenceV2Collection } => {
  const customs = current.collections.filter(
    ({ definition }) => definition.type === 'custom',
  )
  const previousIds = new Set(before.collections.map(({ id }) => id))
  const existing =
    customs.find(({ id }) => id === deleted.id) ??
    customs.find(
      ({ id, name }) =>
        id !== UNCATEGORIZED_PROJECT_ID &&
        !previousIds.has(id) &&
        normalizeName(name) === normalizeName(deleted.name),
    )
  if (existing) {
    return { isNew: false, project: fillProjectKeywords(existing, deleted) }
  }
  return {
    isNew: true,
    project: {
      ...deleted,
      name: toUnusedName(
        deleted.name,
        new Set(customs.map(({ name }) => normalizeName(name))),
      ),
      // 削除後に並べ替えて元の位置が使われていれば、末尾へ戻す。
      sortOrder: customs.some(
        ({ sortOrder }) => sortOrder === deleted.sortOrder,
      )
        ? nextSortOrder(customs)
        : deleted.sortOrder,
    },
  }
}

const mergeProjectCategories = (
  { before, current, projectId }: ProjectDeletionUndo,
  targetId: string,
) => {
  const categories = inCollection(current.categories, targetId)
  const idMap = new Map<string, string>()
  const hasCategories = categories.length > 0
  for (const category of inCollection(before.categories, projectId).toSorted(
    (left, right) => left.sortOrder - right.sortOrder,
  )) {
    const index = categories.findIndex(
      ({ id, name }) =>
        id === category.id || name.trim() === category.name.trim(),
    )
    const existing = categories[index]
    idMap.set(category.id, existing?.id ?? category.id)
    if (existing) {
      categories[index] = {
        ...existing,
        keywords: preferCurrent(existing.keywords, category.keywords),
      }
    } else {
      categories.push({
        ...category,
        collectionId: targetId,
        sortOrder: hasCategories
          ? nextSortOrder(categories)
          : category.sortOrder,
      })
    }
  }
  return { categories, idMap }
}

/**
 * 「未分類」への所属のうち、削除や保存し直しで自動で付き、その後に
 * メモや分類を変えていないものを返す。利用者が変えた所属は返さない。
 */
const findAutomaticMembership = (
  { after, before, current }: ProjectDeletionUndo,
  deletedUrlId: string,
  urlId: string,
): PersistenceV2CollectionMembership | undefined => {
  const now = findMembership(current, UNCATEGORIZED_PROJECT_ID, urlId)
  if (
    !now ||
    now.categoryId !== undefined ||
    findMembership(before, UNCATEGORIZED_PROJECT_ID, deletedUrlId)
  ) {
    return undefined
  }
  const moved =
    urlId === deletedUrlId
      ? findMembership(after, UNCATEGORIZED_PROJECT_ID, deletedUrlId)
      : undefined
  return (now.notes ?? '') === (moved?.notes ?? '') ? now : undefined
}

const mergeProjectMemberships = (
  undo: ProjectDeletionUndo,
  targetId: string,
  categoryIdMap: ReadonlyMap<string, string>,
) => {
  const { before, current, projectId } = undo
  const currentUrlIds = mapToCurrentUrlIds(current.urls, before.urls)
  const memberships = inCollection(current.memberships, targetId)
  const hasMemberships = memberships.length > 0
  const automatic = new Set<PersistenceV2CollectionMembership>()
  for (const membership of inCollection(before.memberships, projectId).toSorted(
    (left, right) => left.sortOrder - right.sortOrder,
  )) {
    const urlId = currentUrlIds.get(membership.urlId)
    // 削除後に別の操作で消した URL は復活させない。
    if (urlId === undefined) {
      continue
    }
    const uncategorized = findAutomaticMembership(undo, membership.urlId, urlId)
    if (uncategorized) {
      automatic.add(uncategorized)
    }
    const { categoryId: deletedCategoryId, ...rest } = membership
    const categoryId =
      deletedCategoryId === undefined
        ? undefined
        : categoryIdMap.get(deletedCategoryId)
    const restored: PersistenceV2CollectionMembership = {
      ...rest,
      // 削除後に保存し直していれば、新しいほうの追加日時を残す。
      ...(uncategorized && uncategorized.addedAt > membership.addedAt
        ? {
            addedAt: uncategorized.addedAt,
            addedAtProvenance:
              uncategorized.addedAtProvenance ?? 'legacy-fallback',
            updatedAt: Math.max(uncategorized.updatedAt, membership.updatedAt),
          }
        : {}),
      ...(categoryId === undefined ? {} : { categoryId }),
      collectionId: targetId,
      urlId,
    }
    const index = memberships.findIndex((existing) => existing.urlId === urlId)
    const existing = memberships[index]
    if (existing) {
      // 作り直したプロジェクトでの値を優先し、無い分類とメモだけを補う。
      memberships[index] = { ...restored, ...existing }
    } else {
      memberships.push({
        ...restored,
        sortOrder: hasMemberships
          ? nextSortOrder(memberships)
          : restored.sortOrder,
      })
    }
  }
  return { automatic, memberships }
}

/** 削除が作った「未分類」が空で、そのまま残っているか。 */
const isUnusedUncategorized = (
  { after, before }: ProjectDeletionUndo,
  collection: PersistenceV2Collection,
  categories: readonly PersistenceV2CollectionCategory[],
  memberships: readonly PersistenceV2CollectionMembership[],
): boolean => {
  const isUncategorized = ({ id }: PersistenceV2Collection) =>
    id === UNCATEGORIZED_PROJECT_ID
  const created = after.collections.find(isUncategorized)
  return (
    isUncategorized(collection) &&
    !before.collections.some(isUncategorized) &&
    created !== undefined &&
    JSON.stringify(collection.definition) ===
      JSON.stringify(created.definition) &&
    inCollection(categories, collection.id).length === 0 &&
    inCollection(memberships, collection.id).length === 0
  )
}

/**
 * 削除したプロジェクトを、削除後に変わった記録へ統合する (#1314)。
 *
 * 削除で失われたプロジェクト、カテゴリ、所属だけを足す。削除後に保存した
 * URL、ほかのプロジェクト、並び順は変えず、消した URL も復活させない。
 * 「未分類」からは、削除で自動で移り、利用者が触っていない所属だけを外す。
 * 入力は変更しない。
 */
export const mergeDeletedProject = (
  undo: ProjectDeletionUndo,
): ProjectRecords => {
  const { before, current, projectId } = undo
  const deleted = before.collections.find(({ id }) => id === projectId)
  if (deleted?.definition.type !== 'custom') {
    return current
  }
  const { isNew, project } = resolveProject(undo, deleted)
  const restoredCategories = mergeProjectCategories(undo, project.id)
  const restoredMemberships = mergeProjectMemberships(
    undo,
    project.id,
    restoredCategories.idMap,
  )
  const categories = [
    ...current.categories.filter(
      ({ collectionId }) => collectionId !== project.id,
    ),
    ...restoredCategories.categories,
  ]
  const memberships = [
    ...current.memberships.filter(
      (membership) =>
        membership.collectionId !== project.id &&
        !restoredMemberships.automatic.has(membership),
    ),
    ...restoredMemberships.memberships,
  ]
  const collections = isNew
    ? [...current.collections, project]
    : current.collections.map((collection) =>
        collection.id === project.id ? project : collection,
      )
  return {
    categories,
    collections: collections.filter(
      (collection) =>
        !isUnusedUncategorized(undo, collection, categories, memberships),
    ),
    memberships,
  }
}
