import type {
  SavedTabsParentCategoryDto as ParentCategoryDto,
  SavedTabsDisplayTabGroupDto as TabGroupDto,
} from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDto'
import {
  assignTabGroupToCollectionGroup,
  tabGroupCollectionGroupId,
  tabGroupDomainName,
} from '@/contexts/saved-tabs/domain/entities/TabGroup'
import { createSavedTabsSearchMatcher } from '@/contexts/saved-tabs/domain/services/SavedTabsSearchMatcher'

/**
 * 親カテゴリの高速検索用マップ (domain DTO ベース)。
 *
 * `CategoryAssignmentPolicy.CategoryLookup` (branded types ベース) とは
 * キー型が branded か `string` かのみが異なる。`SavedTabsApp` 既存挙動
 * (string ID ベース) と完全互換の lookup を domain 側でも提供するための型
 * (issue #496)。
 *
 * - `byId`: `ParentCategoryDto.id` から `ParentCategoryDto` を引く (O(1))
 * - `byGroupId`: `TabGroupDto.id` から所属カテゴリを引く (O(1))
 * - `byDomainName`: `TabGroupDto.domain` から所属カテゴリを引く (O(1))
 *
 * 同じ `TabGroupDto.id` / domain name を複数カテゴリが宣言している場合は
 * 最初に出現したカテゴリを優先する（先勝ち）。
 *
 * `@/types/storage` への依存を避け、domain DTO のみで lookup を構築
 * する (issue #511)。
 */
export type PresentationCategoryLookup = {
  readonly byId: ReadonlyMap<string, ParentCategoryDto>
  readonly byGroupId: ReadonlyMap<string, ParentCategoryDto>
  readonly byDomainName: ReadonlyMap<string, ParentCategoryDto>
}

/**
 * `ParentCategoryDto[]` から `PresentationCategoryLookup` を構築する。
 *
 * `SavedTabsApp.tsx` の `buildCategoryLookup` (presentation 形) を
 * domain 等価物に置き換えるための pure 関数 (issue #496)。
 *
 * @example
 * ```ts
 * const lookup = buildPresentationCategoryLookup([docs, news])
 * lookup.byGroupId.get(group.id)
 * ```
 */
export const buildPresentationCategoryLookup = (
  categories: readonly ParentCategoryDto[],
): PresentationCategoryLookup => {
  const byId = new Map<string, ParentCategoryDto>()
  const byGroupId = new Map<string, ParentCategoryDto>()
  const byDomainName = new Map<string, ParentCategoryDto>()
  for (const category of categories) {
    byId.set(category.id, category)
    for (const collection of category.collections) {
      if (!byGroupId.has(collection.id)) {
        byGroupId.set(collection.id, category)
      }
      if (!byDomainName.has(collection.domain)) {
        byDomainName.set(collection.domain, category)
      }
    }
  }
  return { byId, byGroupId, byDomainName }
}

const hasDisplayableUrls = (group: TabGroupDto): boolean => {
  return Boolean(group.resolvedUrls && group.resolvedUrls.length > 0)
}

const assignParentCategory = (
  group: TabGroupDto,
  categoryId: string,
): TabGroupDto =>
  tabGroupCollectionGroupId(group) === categoryId
    ? group
    : assignTabGroupToCollectionGroup(group, categoryId)

const resolveCategoryIdByGroupId = (
  group: TabGroupDto,
  categoryLookup: PresentationCategoryLookup,
): string | undefined => {
  const category = categoryLookup.byGroupId.get(group.id)
  return category?.id
}

const resolveCategoryIdByDomainName = (
  group: TabGroupDto,
  categoryLookup: PresentationCategoryLookup,
): string | undefined => {
  const category = categoryLookup.byDomainName.get(tabGroupDomainName(group))
  return category?.id
}

const resolveSearchParentCategory = (
  group: TabGroupDto,
  categoryLookup: PresentationCategoryLookup,
): ParentCategoryDto | undefined => {
  const groupId = tabGroupCollectionGroupId(group)
  if (typeof groupId === 'string' && groupId.length > 0) {
    const parentCategory = categoryLookup.byId.get(groupId)
    if (parentCategory) {
      return parentCategory
    }
  }
  return (
    categoryLookup.byGroupId.get(group.id) ??
    categoryLookup.byDomainName.get(tabGroupDomainName(group))
  )
}

const filterGroupByQuery = (
  group: TabGroupDto,
  matcher: NonNullable<ReturnType<typeof createSavedTabsSearchMatcher>>,
  categoryLookup: PresentationCategoryLookup | undefined,
  resolveDomainLabel: (domain: string) => string,
): TabGroupDto => {
  const currentUrls = group.resolvedUrls ?? []
  const parentCategory = categoryLookup
    ? resolveSearchParentCategory(group, categoryLookup)
    : undefined
  if (
    currentUrls.length === 0 ||
    matcher.matchesLabel(resolveDomainLabel(tabGroupDomainName(group))) ||
    (parentCategory && matcher.matchesLabel(parentCategory.name))
  ) {
    return group
  }
  const filteredUrls = currentUrls.filter((item) =>
    matcher.matchesUrl(item, item.subCategory),
  )
  if (filteredUrls.length === currentUrls.length) {
    return group
  }
  return { ...group, resolvedUrls: filteredUrls }
}

const sortGroupsByDomainOrder = (
  groups: readonly TabGroupDto[],
  domains: readonly string[],
): TabGroupDto[] => {
  const domainOrder = new Map(domains.map((domain, index) => [domain, index]))
  return groups.toSorted((a, b) => {
    const indexA = domainOrder.get(a.id) ?? -1
    const indexB = domainOrder.get(b.id) ?? -1
    if (indexA === -1) {
      return 1
    }
    if (indexB === -1) {
      return -1
    }
    return indexA - indexB
  })
}

const sortCategorizedGroups = (
  categorizedGroups: Record<string, TabGroupDto[]>,
  categoryLookup: PresentationCategoryLookup,
): Record<string, TabGroupDto[]> =>
  Object.fromEntries(
    Object.entries(categorizedGroups).map(([categoryId, groups]) => {
      const category = categoryLookup.byId.get(categoryId)
      const collectionIds = category?.collections.map(({ id }) => id)
      if (!(collectionIds && collectionIds.length > 0)) {
        return [categoryId, [...groups]]
      }
      return [categoryId, sortGroupsByDomainOrder(groups, collectionIds)]
    }),
  )

const resolveCategoryId = (
  group: TabGroupDto,
  categoryLookup: PresentationCategoryLookup,
): string | undefined =>
  resolveCategoryIdByGroupId(group, categoryLookup) ??
  resolveCategoryIdByDomainName(group, categoryLookup)

const addGroupToCategory = (
  categorizedGroups: Record<string, TabGroupDto[]>,
  categoryId: string,
  group: TabGroupDto,
): Record<string, TabGroupDto[]> => ({
  ...categorizedGroups,
  [categoryId]: [
    ...(categorizedGroups[categoryId] ?? []),
    assignParentCategory(group, categoryId),
  ],
})

/**
 * `TabGroupDto[]` 配列を `ParentCategoryDto[]` 配列と
 * `PresentationCategoryLookup` を使ってカテゴリ別に振り分ける pure 関数。
 *
 * `SavedTabsApp.tsx` の `organizeTabGroupsWithCategories` を domain 側へ
 * 純粋関数として移設したもの (issue #496)。React / chrome API / toast /
 * router / console には依存しない。
 *
 * - `enableCategories=false` のときは全グループを `uncategorized` に置く
 * - `searchQuery` が指定された場合は URL / title / subCategory / カテゴリ名で
 *   フィルタしたうえで分類する
 * - ドメインは `resolveDomainLabel` が返す表示名で照合する。画面に出ない
 *   内部値ではなく、利用者に見えている名前で検索できるようにするため
 * - 戻り値の `categorized` は `Record<categoryId, TabGroupDto[]>` で、
 *   各カテゴリ配列は `ParentCategoryDto.domains` 順でソートされる
 *   (順序に存在しない TabGroup は末尾、相対順序維持)
 * - `uncategorized` はどのカテゴリにも該当しなかったグループ
 *
 * 旧 `SavedTabsApp.tsx` の `organizeTabGroupsWithCategories` と挙動互換。
 * `console.log` デバッグ出力は省略している。
 *
 * `@/types/storage` には依存せず、domain DTO (`TabGroupDto` /
 * `ParentCategoryDto`) だけで動く (issue #511)。
 *
 * @example
 * ```ts
 * const result = organizeTabGroupsWithCategories({
 *   enableCategories: true,
 *   categoryLookup,
 *   tabGroupsWithUrls,
 * })
 * // result.categorized: { 'cat-1': [group1, group2], 'cat-2': [group3] }
 * // result.uncategorized: [group4]
 * ```
 */
export const organizeTabGroupsWithCategories = ({
  enableCategories,
  tabGroupsWithUrls,
  categoryLookup,
  searchQuery,
  resolveDomainLabel = (domain) => domain,
}: {
  readonly enableCategories: boolean
  readonly tabGroupsWithUrls: readonly TabGroupDto[]
  readonly categoryLookup: PresentationCategoryLookup
  readonly searchQuery?: string
  readonly resolveDomainLabel?: (domain: string) => string
}): {
  readonly categorized: Record<string, TabGroupDto[]>
  readonly uncategorized: TabGroupDto[]
} => {
  const matcher = createSavedTabsSearchMatcher(searchQuery ?? '')
  const searchCategoryLookup = enableCategories ? categoryLookup : undefined
  const matchingGroups = matcher
    ? tabGroupsWithUrls.map((group) =>
        filterGroupByQuery(
          group,
          matcher,
          searchCategoryLookup,
          resolveDomainLabel,
        ),
      )
    : tabGroupsWithUrls
  if (!enableCategories) {
    return {
      categorized: {},
      uncategorized: matcher
        ? matchingGroups.filter(hasDisplayableUrls)
        : [...matchingGroups],
    }
  }
  let categorizedGroups: Record<string, TabGroupDto[]> = {}
  const uncategorizedGroups: TabGroupDto[] = []
  const groupsToOrganize = matchingGroups.filter(hasDisplayableUrls)
  for (const group of groupsToOrganize) {
    const categoryId = resolveCategoryId(group, categoryLookup)
    if (categoryId === undefined || categoryId === '') {
      uncategorizedGroups.push(group)
      continue
    }
    categorizedGroups = addGroupToCategory(categorizedGroups, categoryId, group)
  }
  return {
    categorized: sortCategorizedGroups(categorizedGroups, categoryLookup),
    uncategorized: uncategorizedGroups,
  }
}
