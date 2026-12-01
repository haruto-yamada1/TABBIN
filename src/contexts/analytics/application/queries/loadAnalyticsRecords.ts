import { filterItemsBySavableUrl } from '@/lib/url-filter'
import type { AnalyticsReadPorts } from '../ports/AnalyticsReadPorts'

/** 保存済みURLのprojectionと除外設定だけを取得する。 */
export const createLoadAnalyticsRecordsQuery = (ports: AnalyticsReadPorts) => async () => {
  const [records, settings] = await Promise.all([ports.readRecords(), ports.readSettings()])
  return filterItemsBySavableUrl([...records], settings.excludePatterns)
}
