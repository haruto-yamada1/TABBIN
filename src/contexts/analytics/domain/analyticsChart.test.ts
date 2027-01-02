import { describe, expect, it } from 'vitest'

import { generateAnalyticsResult } from './analytics'
import type { AnalyticsQueryInput } from './analyticsModel'
import { getDefaultAnalyticsQuery } from './analyticsQuery'
import type { SavedTabsAnalyticsRecord } from './analyticsRecords'

const calendar = {
  getLocalDateKey: () => '2026-03-01',
  getLocalMonthKey: () => '2026-03',
  getLocalWeekStartKey: () => '2026-02-23',
  isTimestampInLocalDateRange: () => true,
}

/** 保存データの集計行と同じく、所属の追加1件は片側の分類だけを持つ。 */
const membership = (
  id: string,
  side: 'custom' | 'domain',
  {
    category,
    collection,
    parent,
  }: { category?: string; collection: string; parent?: string },
): SavedTabsAnalyticsRecord => {
  const isDomain = side === 'domain'
  return {
    collectionType: side,
    domain: `${id}.example.org`,
    eventId: `${collection}:${id}`,
    id,
    metric: 'membership-added',
    parentCategories: parent ? [parent] : [],
    projectCategories: !isDomain && category ? [category] : [],
    savedAt: 1,
    savedInProjects: isDomain ? [] : [collection],
    savedInTabGroups: isDomain ? [collection] : [],
    subCategories: isDomain && category ? [category] : [],
    timestampAccuracy: 'exact',
    title: id,
    url: `https://${id}.example.org`,
  }
}

const records = [
  membership('a', 'domain', {
    category: 'Reading',
    collection: 'Docs',
    parent: 'Work',
  }),
  membership('b', 'domain', { category: 'Reading', collection: 'Docs' }),
  membership('a', 'custom', { category: 'Reading', collection: 'Inbox' }),
  membership('c', 'custom', { category: 'Planning', collection: 'Inbox' }),
]

const compare = (overrides: Partial<AnalyticsQueryInput>) => {
  const result = generateAnalyticsResult(
    records,
    {
      ...getDefaultAnalyticsQuery(),
      compareBy: 'mode',
      metric: 'membership-added',
      sort: 'label-asc',
      ...overrides,
    },
    { calendar, now: 1, timeZone: 'UTC' },
  )
  const chart = result.chartSpecs[0]
  if (!chart) {
    throw new Error('chart is missing')
  }
  return chart
}

// 両モードにある a も、全体では1件と数える。
const COMPARED = '3 saved records compared by mode'
const DOMAIN_ONLY =
  '2 saved records aggregated. Only Domain mode is counted with this grouping and these filters; Custom mode is not included.'
const CUSTOM_ONLY =
  '2 saved records aggregated. Only Custom mode is counted with this grouping and these filters; Domain mode is not included.'

describe('mode comparison chart', () => {
  it('コレクションカテゴリを指定すると、各モードの分類で集計して題名を合わせる', () => {
    const chart = compare({
      collectionType: 'all',
      groupBy: 'collectionCategory',
    })

    expect(chart.title).toBe('Saved count by collection category')
    expect(chart.description).toBe(COMPARED)
    expect(chart.data).toStrictEqual([
      { custom: 1, domain: 0, label: 'Planning' },
      { custom: 1, domain: 2, label: 'Reading' },
    ])
  })

  it('コレクションを指定すると、コレクション名で集計する', () => {
    const chart = compare({ collectionType: 'all', groupBy: 'collection' })

    expect(chart.title).toBe('Saved count by collection')
    expect(chart.data).toStrictEqual([
      { custom: 0, domain: 2, label: 'Docs' },
      { custom: 2, domain: 0, label: 'Inbox' },
    ])
  })

  it('ドメインを指定すると、題名もドメイン別になる', () => {
    const chart = compare({ groupBy: 'domain' })

    expect(chart.title).toBe('Saved count by domain')
    expect(chart.data).toStrictEqual([
      { custom: 1, domain: 1, label: 'a.example.org' },
      { custom: 0, domain: 1, label: 'b.example.org' },
      { custom: 1, domain: 0, label: 'c.example.org' },
    ])
  })

  it('親カテゴリのないカスタム保存は、未分類として数える', () => {
    const chart = compare({
      collectionType: 'all',
      groupBy: 'collectionGroup',
    })

    expect(chart.title).toBe('Saved count by parent category')
    expect(chart.data).toStrictEqual([
      { custom: 2, domain: 1, label: 'Uncategorized' },
      { custom: 0, domain: 1, label: 'Work' },
    ])
  })

  it.each([
    {
      data: [
        { custom: 1, domain: 0, label: 'Planning' },
        { custom: 1, domain: 0, label: 'Reading' },
      ],
      description: CUSTOM_ONLY,
      groupBy: 'projectCategory',
      title: 'Saved count by project category',
    },
    {
      data: [{ custom: 2, domain: 0, label: 'Inbox' }],
      description: CUSTOM_ONLY,
      groupBy: 'project',
      title: 'Saved count by project',
    },
    {
      data: [{ custom: 0, domain: 2, label: 'Reading' }],
      description: DOMAIN_ONLY,
      groupBy: 'subCategory',
      title: 'Saved count by sub category',
    },
    {
      data: [
        { custom: 0, domain: 1, label: 'Uncategorized' },
        { custom: 0, domain: 1, label: 'Work' },
      ],
      description: DOMAIN_ONLY,
      groupBy: 'parentCategory',
      title: 'Saved count by parent category',
    },
  ] as const)(
    '片方のモードだけにある分類 $groupBy は、数えないモードを説明で伝える',
    ({ data, description, groupBy, title }) => {
      const chart = compare({ groupBy })

      expect(chart).toMatchObject({ description, title })
      expect(chart.data).toStrictEqual(data)
    },
  )

  it('両モードを持つ行は、片側だけの比較でもう片側に数えない', () => {
    const chart = generateAnalyticsResult(
      [
        {
          domain: 'a.example.org',
          id: 'a',
          parentCategories: [],
          projectCategories: ['Planning'],
          savedAt: 1,
          savedInProjects: ['Inbox'],
          savedInTabGroups: ['Docs'],
          subCategories: ['Reading'],
          title: 'a',
          url: 'https://a.example.org',
        },
      ],
      {
        ...getDefaultAnalyticsQuery(),
        compareBy: 'mode',
        groupBy: 'projectCategory',
        metric: 'membership-added',
      },
      { calendar, now: 1, timeZone: 'UTC' },
    ).chartSpecs[0]

    expect(chart?.data).toStrictEqual([
      { custom: 1, domain: 0, label: 'Planning' },
    ])
  })

  it('時系列の題名は期間の単位に合わせたままにする', () => {
    const chart = compare({ groupBy: 'timeRecent', timeBucket: 'month' })

    expect(chart.title).toBe('Monthly saved trend')
    expect(chart.data).toStrictEqual([
      { custom: 2, domain: 2, label: '2026-03' },
    ])
  })
})
