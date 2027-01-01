import type { AnalyticsReadPorts } from '@/contexts/analytics/application/ports/AnalyticsReadPorts'
import { filterItemsByExcludePatterns } from '@/lib/url-filter'

/** 保存済みURLのprojectionと除外設定だけを取得する。 */
export const createLoadAnalyticsRecordsQuery =
  (ports: AnalyticsReadPorts) => async () => {
    const [records, settings] = await Promise.all([
      ports.readRecords(),
      ports.readSettings(),
    ])
    return filterItemsByExcludePatterns([...records], settings.excludePatterns)
  }
