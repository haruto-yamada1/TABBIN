import type { ParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import { tabGroupDomainName } from '@/contexts/saved-tabs/domain/entities/TabGroup'
import type { TabGroup } from '@/contexts/saved-tabs/domain/entities/TabGroup'
import type { UrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'

import {
  buildCategoryLookup,
  resolveCategoryForTabGroup,
} from './CategoryAssignmentPolicy'
import { createSavedTabsSearchMatcher } from './SavedTabsSearchMatcher'
import { resolveUrlCategoryNames } from './TabGroupUrlResolver'

/**
 * 検索条件の入力。
 *
 * `query` は前後の空白を許容するが、内部では trim + lowercase した値で比較する。
 * 空クエリは「全件マッチ」として扱う。
 */
export type SavedTabsSearchInput = {
  readonly query: string
}

/**
 * 検索対象になる `TabGroup` の文脈データ。
 *
 * `urls` は `UrlRecord` の参照解決済みリスト。infrastructure 側で
 * `TabGroup.urlIds` → `UrlRecord` への解決を済ませてから渡す前提。
 */
export type SavedTabsSearchContext = {
  readonly group: TabGroup
  readonly urls: readonly UrlRecord[]
}

/**
 * 検索結果。`urls` は元のグループのうちクエリにマッチしたものだけを残す。
 *
 * `categoryMatched` は親カテゴリ名がマッチしたケース（URL は元配列まま）。
 */
export type SavedTabsSearchResult = {
  readonly group: TabGroup
  readonly urls: readonly UrlRecord[]
  readonly categoryMatched: boolean
}

/**
 * 保存タブ検索の本体。
 *
 * URL、タイトル、ドメイン、親カテゴリと割り当て済みの子カテゴリ名を検索する。
 * ドメインや親カテゴリ名が一致した場合はグループ全体を返す。
 *
 * @example
 * ```ts
 * searchSavedTabs({
 *   input: { query: 'react' },
 *   contexts,
 *   categories,
 * })
 * ```
 */
export const searchSavedTabs = ({
  input,
  contexts,
  categories,
}: {
  input: SavedTabsSearchInput
  contexts: readonly SavedTabsSearchContext[]
  categories: readonly ParentCategory[]
}): SavedTabsSearchResult[] => {
  const matcher = createSavedTabsSearchMatcher(input.query)
  if (!matcher) {
    return contexts.map((context) => ({
      group: context.group,
      urls: context.urls,
      categoryMatched: false,
    }))
  }
  const lookup = buildCategoryLookup(categories)
  const results: SavedTabsSearchResult[] = []
  for (const context of contexts) {
    const category = resolveCategoryForTabGroup(context.group, lookup)
    const categoryMatched =
      category !== undefined && matcher.matchesLabel(category.name)
    const domainMatched = matcher.matchesLabel(
      tabGroupDomainName(context.group),
    )
    let filteredUrls = context.urls
    if (!categoryMatched && !domainMatched) {
      const categoryNameByUrlId = resolveUrlCategoryNames(context.group)
      filteredUrls = context.urls.filter((url) =>
        matcher.matchesUrl(url, categoryNameByUrlId.get(url.id)),
      )
    }
    if (filteredUrls.length === 0 && !categoryMatched) {
      continue
    }
    results.push({
      group: context.group,
      urls: filteredUrls,
      categoryMatched,
    })
  }
  return results
}
