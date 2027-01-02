import { describe, expect, it } from 'vitest'

import {
  filterAnalyticsRecords,
  generateAnalyticsResult,
  getDefaultAnalyticsQuery,
} from '@/contexts/analytics/presentation/lib/analytics'

import { selectDrilldownRecords } from './analyticsRoute.helpers'

type AnalyticsRecord = Parameters<typeof generateAnalyticsResult>[0][number]

type Addition = Partial<AnalyticsRecord> & {
  collectionType: 'custom' | 'domain'
  id: string
}

const DOMAIN = 'docs.example.com'

const addition = (overrides: Addition) => ({
  domain: DOMAIN,
  eventId: JSON.stringify(overrides),
  metric: 'membership-added' as const,
  parentCategories: [],
  projectCategories: [],
  savedAt: Date.UTC(2026, 2, 12, 12),
  savedInProjects: [],
  savedInTabGroups: [],
  subCategories: [],
  timestampAccuracy: 'exact' as const,
  title: overrides.id,
  url: `https://${DOMAIN}/${overrides.id}`,
  ...overrides,
})

const domainAddition = (id: string) =>
  addition({
    collectionType: 'domain',
    id,
    savedInTabGroups: [DOMAIN],
    subCategories: ['Docs'],
  })

const customAddition = (
  id: string,
  project: string,
  savedAt = Date.UTC(2026, 2, 12, 12),
) =>
  addition({
    collectionType: 'custom',
    id,
    projectCategories: ['Reading'],
    savedAt,
    savedInProjects: [project],
  })

/** 追加は5回、URL は2件。 */
const additions = [
  domainAddition('a'),
  customAddition('a', 'Research'),
  customAddition('a', 'Archive'),
  customAddition('a', 'Later', Date.UTC(2026, 2, 20, 12)),
  domainAddition('b'),
]

const baseQuery = {
  ...getDefaultAnalyticsQuery(),
  metric: 'membership-added' as const,
  timeRange: 'all' as const,
}

describe('グラフの値と内訳の件数は同じ URL 数 (#1319)', () => {
  it('追加が複数回ある URL も、グラフと説明と要約で1件と数える', () => {
    const result = generateAnalyticsResult(additions, {
      ...baseQuery,
      groupBy: 'domain',
    })

    expect(result.chartSpecs[0]?.data).toStrictEqual([
      { count: 2, label: DOMAIN },
    ])
    expect(result.chartSpecs[0]?.description).toBe('2 saved records aggregated')
    expect(result.summary).toContain('from 2 saved records')
    expect(result.filteredRecordCount).toBe(2)
  })

  it('モード比較では、系列ごとに同じ URL を1件と数える', () => {
    const result = generateAnalyticsResult(additions, {
      ...baseQuery,
      compareBy: 'mode',
      groupBy: 'domain',
    })

    expect(result.chartSpecs[0]?.data).toStrictEqual([
      { custom: 1, domain: 2, label: DOMAIN },
    ])
    expect(result.chartSpecs[0]?.description).toBe(
      '2 saved records compared by mode',
    )
  })

  it.each([
    { compareBy: 'none', groupBy: 'domain' },
    { compareBy: 'none', groupBy: 'collection' },
    { compareBy: 'none', groupBy: 'collectionCategory' },
    { compareBy: 'none', groupBy: 'parentCategory' },
    { compareBy: 'none', groupBy: 'timeRecent' },
    { compareBy: 'mode', groupBy: 'domain' },
    { compareBy: 'mode', groupBy: 'timeRecent' },
  ] as const)(
    '$groupBy(比較: $compareBy)の各項目で、値と内訳の件数が一致する',
    (overrides) => {
      const query = { ...baseQuery, ...overrides }
      const chart = generateAnalyticsResult(additions, query).chartSpecs[0]
      const points = (chart?.data ?? []).flatMap((datum) =>
        (chart?.series ?? []).map(({ dataKey }) => ({
          label: String(datum.label),
          seriesKey: dataKey,
          value: datum[dataKey],
        })),
      )

      expect(points.length).toBeGreaterThan(0)
      for (const { label, seriesKey, value } of points) {
        expect(
          selectDrilldownRecords({
            chartMessages: undefined,
            label,
            query,
            records: filterAnalyticsRecords(additions, query),
            seriesKey,
            uncategorizedLabel: 'Uncategorized',
          }),
        ).toHaveLength(Number(value))
      }
    },
  )
})
