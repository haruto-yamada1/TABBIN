import type {
  SavedTabsDisplayTabGroupDto as Group,
  SavedTabsDisplayUrlDto,
} from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDto'
import type { CategoryAssignmentPort } from '@/contexts/saved-tabs/application/ports/CategoryAssignmentPort'
import type { GetSavedTabsPageDataQuery } from '@/contexts/saved-tabs/application/queries/GetSavedTabsPageDataQuery'

type Edit =
  | { kind: 'rename'; previous: string; name: string }
  | { kind: 'removeKeyword'; name: string; keyword: string }
  | { kind: 'add'; name: string }
  | {
      kind: 'reorder'
      regularOrder: string[]
      allOrder: string[]
      cancelled: () => boolean
    }

const clearHint = (item: SavedTabsDisplayUrlDto): SavedTabsDisplayUrlDto => {
  const { subCategory: _removed, ...url } = item
  return url
}

export const isReservedCategory = (name: string): boolean =>
  name.trim() === 'uncategorized' || name.trim() === '__uncategorized'

const reorder = (
  group: Group,
  edit: Extract<Edit, { kind: 'reorder' }>,
): Group => {
  const ranks = new Map(edit.regularOrder.map((name, index) => [name, index]))
  const categories = group.collectionCategories.toSorted(
    (a, b) =>
      (ranks.get(a.name) ?? ranks.size) - (ranks.get(b.name) ?? ranks.size),
  )
  const position = edit.allOrder.findIndex(isReservedCategory)
  return {
    ...group,
    collection: {
      ...group.collection,
      ...(position >= 0 ? { uncategorizedCategoryPosition: position } : {}),
    },
    collectionCategories: categories.map((category, sortOrder) => ({
      ...category,
      sortOrder,
    })),
  }
}

const add = (group: Group, name: string): Group => {
  const categories = group.collectionCategories
  const order =
    categories.reduce((last, item) => Math.max(last, item.sortOrder), -1) + 1
  const taken = new Set(categories.map((item) => item.id))
  let sequence = categories.length
  while (taken.has([group.id, 'category', sequence].join(':'))) {
    sequence += 1
  }
  const time = group.collection.createdAt
  return {
    ...group,
    collectionCategories: [
      ...categories,
      {
        id: [group.id, 'category', sequence].join(':'),
        collectionId: group.id,
        name,
        keywords: [],
        createdAt: time,
        updatedAt: time,
        sortOrder: order,
      },
    ],
  }
}

const applyEdit = (group: Group, edit: Edit): Group => {
  const names = group.collectionCategories.map((category) => category.name)
  if (
    new Set(names).size !== names.length ||
    names.some((name) => !name.trim() || isReservedCategory(name))
  ) {
    throw new Error('Existing category conflicts with the editable view')
  }
  if (edit.kind === 'reorder') {
    return reorder(group, edit)
  }
  if (edit.kind !== 'removeKeyword' && names.includes(edit.name)) {
    throw new Error('Subcategory already exists')
  }
  if (edit.kind === 'add') {
    return add(group, edit.name)
  }
  const original = edit.kind === 'rename' ? edit.previous : edit.name
  const assigned = new Set(
    group.memberships.map((member) => String(member.urlId)),
  )
  const resolvedUrls = (group.resolvedUrls ?? []).map((url) => {
    if (url.subCategory !== original) {
      return url
    }
    if (edit.kind === 'rename') {
      return { ...url, subCategory: edit.name }
    }
    return url.id !== undefined && assigned.has(url.id) ? url : clearHint(url)
  })
  // Memberships refer to stable category IDs. Editing a label or a keyword
  // never re-creates links, IDs, notes or membership timestamps.
  return {
    ...group,
    resolvedUrls,
    collectionCategories: group.collectionCategories.map((category) => {
      if (category.name !== original) {
        return category
      }
      return edit.kind === 'rename'
        ? { ...category, name: edit.name }
        : {
            ...category,
            keywords: category.keywords.filter(
              (keyword) => keyword !== edit.keyword,
            ),
          }
    }),
  }
}

export const editGroupCategories = async (
  deps: {
    categoryAssignmentPort: Pick<CategoryAssignmentPort, 'saveTabGroups'>
    getSavedTabsPageDataQuery: GetSavedTabsPageDataQuery
  },
  groupId: string,
  edit: Edit,
): Promise<void> => {
  if (
    (edit.kind === 'add' || edit.kind === 'rename') &&
    isReservedCategory(edit.name)
  ) {
    throw new Error('Reserved subcategory name')
  }
  const { tabGroups } = await deps.getSavedTabsPageDataQuery()
  if (edit.kind === 'reorder' && edit.cancelled()) {
    return
  }
  const expected = tabGroups.find((group) => group.id === groupId)
  if (!expected) {
    throw new Error('Category target no longer exists')
  }
  const next = tabGroups.map((group) =>
    group.id === groupId ? applyEdit(group, edit) : group,
  )
  await deps.categoryAssignmentPort.saveTabGroups(next, expected)
}
