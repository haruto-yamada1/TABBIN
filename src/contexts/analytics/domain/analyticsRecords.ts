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
