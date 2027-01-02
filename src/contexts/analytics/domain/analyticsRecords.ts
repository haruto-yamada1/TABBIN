export type SavedTabsInsightRecord = {
  readonly domain: string
  readonly id: string
  readonly parentCategories: string[]
  readonly projectCategories: string[]
  readonly savedAt: number
  readonly savedInProjects: string[]
  readonly savedInTabGroups: string[]
  readonly subCategories: string[]
  readonly title: string
  readonly url: string
}

export type SavedTabsAnalyticsMetric =
  | 'first-saved'
  | 'last-saved'
  | 'membership-added'

export type SavedTabsClassification = Pick<
  SavedTabsInsightRecord,
  'parentCategories' | 'projectCategories' | 'savedInProjects' | 'subCategories'
>

export type SavedTabsAnalyticsRecord = SavedTabsInsightRecord & {
  readonly collectionType?: 'custom' | 'domain'
  readonly eventId: string
  readonly metric: SavedTabsAnalyticsMetric
  readonly timestampAccuracy: 'exact' | 'legacy-fallback'
  /** URL の現在の所属。グラフの分類には使わず、絞り込みの判定にだけ使う。 */
  readonly urlClassification?: SavedTabsClassification
}

/** グラフの値、件数の説明、内訳が共通で使う数え方。同じ URL は1件とする。 */
export const countDistinctUrls = (
  records: readonly Pick<SavedTabsInsightRecord, 'id'>[],
): number => new Set(records.map(({ id }) => id)).size

const union = (left: string[], right: string[]): string[] => [
  ...new Set([...left, ...right]),
]

/**
 * 所属の追加は1件ごとに行になる。グラフ、一覧、一括操作は URL を1件と数えるので、
 * 同じ URL の行は先頭の行へまとめ、所属を足し合わせる。
 */
export const mergeRecordsByUrl = (
  records: readonly SavedTabsInsightRecord[],
): SavedTabsInsightRecord[] => {
  const merged = new Map<string, SavedTabsInsightRecord>()
  for (const record of records) {
    const first = merged.get(record.id)
    merged.set(
      record.id,
      first
        ? {
            ...first,
            parentCategories: union(
              first.parentCategories,
              record.parentCategories,
            ),
            projectCategories: union(
              first.projectCategories,
              record.projectCategories,
            ),
            savedInProjects: union(
              first.savedInProjects,
              record.savedInProjects,
            ),
            savedInTabGroups: union(
              first.savedInTabGroups,
              record.savedInTabGroups,
            ),
            subCategories: union(first.subCategories, record.subCategories),
          }
        : record,
    )
  }
  return [...merged.values()]
}
