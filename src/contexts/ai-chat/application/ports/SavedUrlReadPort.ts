import type { SavedUrlRecord } from '@/contexts/ai-chat/domain/savedUrlQuery'

/**
 * Saved Tabs への読み取り専用 capability。
 * AI Chat は保存済みURL・分析用レコード・整理カタログを読むだけで、
 * この Port 経由では一切変更できない。変更を伴う整理は
 * preview / confirm を経る専用の提案フローだけが行う。
 */
export type SavedUrlReadPort<AnalyticsRecord, OrganizationCatalog> = {
  readonly readAnalyticsRecords: () => Promise<readonly AnalyticsRecord[]>
  readonly readInsightRecords: () => Promise<readonly SavedUrlRecord[]>
  readonly readOrganizationCatalog: () => Promise<OrganizationCatalog>
}
