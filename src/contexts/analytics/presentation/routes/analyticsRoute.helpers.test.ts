import { describe, expect, it } from 'vitest'

import {
  generateAnalyticsResult,
  getDefaultAnalyticsQuery,
} from '@/contexts/analytics/presentation/lib/analytics'

import { selectDrilldownRecords } from './analyticsRoute.helpers'

const membership = (id: string, side: 'custom' | 'domain') => {
  const isDomain = side === 'domain'
  return {
    collectionType: side,
    domain: `${id}.example.org`,
    eventId: `${side}:${id}`,
    id,
    metric: 'membership-added' as const,
    parentCategories: [],
    projectCategories: isDomain ? [] : ['Reading'],
    savedAt: 1,
    savedInProjects: isDomain ? [] : ['Inbox'],
    savedInTabGroups: isDomain ? ['Docs'] : [],
    subCategories: isDomain ? ['Reading'] : [],
    timestampAccuracy: 'exact' as const,
    title: id,
    url: `https://${id}.example.org`,
  }
}

describe('mode comparison drilldown', () => {
  it('分類ごとの棒を選ぶと、そのモードで数えた保存タブが出る', () => {
    const records = [
      membership('a', 'domain'),
      membership('b', 'domain'),
      membership('c', 'custom'),
    ]
    const query = {
      ...getDefaultAnalyticsQuery(),
      collectionType: 'all' as const,
      compareBy: 'mode' as const,
      groupBy: 'collectionCategory' as const,
      metric: 'membership-added' as const,
    }
    const select = (seriesKey: string) =>
      selectDrilldownRecords({
        chartMessages: undefined,
        label: 'Reading',
        query,
        records,
        seriesKey,
        uncategorizedLabel: 'Uncategorized',
      }).map(({ id }) => id)

    expect(
      generateAnalyticsResult(records, query).chartSpecs[0]?.data,
    ).toStrictEqual([{ custom: 1, domain: 2, label: 'Reading' }])
    expect(select('domain')).toStrictEqual(['a', 'b'])
    expect(select('custom')).toStrictEqual(['c'])
  })
})
