import { assert, describe, expect, it } from 'vitest'

import type { AnalyticsResult } from '@/contexts/analytics/public-api'
import { getDefaultAnalyticsQuery } from '@/contexts/analytics/public-api'
import type { SavedTabsMutableState } from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsSessionPort'
import {
  buildAnalyticsRecords,
  buildInsightRecords,
} from '@/contexts/saved-tabs/application/queries/buildBackgroundSavedTabsProjectionQuery'
import { saveTabs } from '@/contexts/saved-tabs/application/services/BackgroundSavedTabsMutationsService'

import { createAiChatTools } from './aiChatTools'

const DOCS = 'docs.example.com'
const NEWS = 'news.example.net'

/**
 * 実際の保存処理で作る。どの URL もドメインの所属と
 * カスタム(プロジェクトまたは未分類)の所属を1件ずつ持つ。
 * docs は Work / Docs / Research / Reading に分類し、news は分類しない。
 */
const createState = (): SavedTabsMutableState => {
  const state: SavedTabsMutableState = {
    categories: [],
    collections: [
      {
        createdAt: 1,
        definition: {
          projectKeywords: {
            domainKeywords: [DOCS],
            titleKeywords: [],
            urlKeywords: [],
          },
          type: 'custom',
        },
        id: 'research',
        name: 'Research',
        sortOrder: 0,
        updatedAt: 1,
      },
    ],
    groups: [],
    memberships: [],
    urls: [],
  }
  let id = 0
  saveTabs(
    state,
    [
      { title: 'Docs', url: `https://${DOCS}/a` },
      { title: 'News', url: `https://${NEWS}/a` },
    ],
    {
      idGenerator: () => `id-${String(++id)}`,
      preserveExistingTitle: false,
      timestamp: Date.UTC(2026, 2, 1),
    },
  )

  const docs = state.collections.find(
    ({ definition }) =>
      definition.type === 'domain' && definition.domain === DOCS,
  )
  assert.isDefined(docs)
  Object.assign(state, {
    categories: [
      { collectionId: docs.id, id: 'sub', name: 'Docs', sortOrder: 0 },
      { collectionId: 'research', id: 'cat', name: 'Reading', sortOrder: 0 },
    ],
    collections: state.collections.map((collection) =>
      collection.id === docs.id
        ? { ...collection, groupId: 'work' }
        : collection,
    ),
    groups: [{ id: 'work', name: 'Work', sortOrder: 0 }],
    memberships: state.memberships.map((membership) => {
      if (membership.collectionId === docs.id) {
        return { ...membership, categoryId: 'sub' }
      }
      return membership.collectionId === 'research'
        ? { ...membership, categoryId: 'cat' }
        : membership
    }),
  })
  return state
}

type Filters = ReturnType<typeof getDefaultAnalyticsQuery>['filters']

type ToolInput = {
  compareBy?: 'mode' | 'none'
  filters?: Partial<Filters>
  groupBy?: 'domain' | 'project' | 'subCategory' | 'timeRecent'
  metric?: 'first-saved' | 'last-saved' | 'membership-added'
  mode?: 'both' | 'custom' | 'domain'
}

/** AI が metric を省いて呼ぶ経路をそのまま通す。 */
const analyze = async ({ filters, ...input }: ToolInput) => {
  const state = createState()
  const { execute } = createAiChatTools(
    buildInsightRecords(state),
    'ja',
    buildAnalyticsRecords(state),
  ).generateSavedTabsAnalytics
  assert.isDefined(execute)
  const result = (await execute(
    {
      chartType: 'bar',
      compareBy: 'none',
      filters: { ...getDefaultAnalyticsQuery().filters, ...filters },
      groupBy: 'domain',
      limit: 8,
      mode: 'both',
      normalize: false,
      sort: 'label-asc',
      stacked: false,
      timeBucket: 'month',
      timeRange: 'all',
      ...input,
    },
    { context: {}, messages: [], toolCallId: 'analytics' },
  )) as AnalyticsResult
  return result.chartSpecs[0]?.data
}

const docsOnly = [{ count: 1, label: DOCS }]
const newsOnly = [{ count: 1, label: NEWS }]

describe('AI 分析の分類による絞り込み (#1317)', () => {
  it('絞り込みがなければ URL を1件ずつ数える', async () => {
    await expect(analyze({})).resolves.toStrictEqual([
      { count: 1, label: DOCS },
      { count: 1, label: NEWS },
    ])
  })

  it.each<[keyof Filters, string]>([
    ['includedProjects', 'Research'],
    ['includedProjectCategories', 'Reading'],
    ['includedParentCategories', 'Work'],
    ['includedSubCategories', 'Docs'],
  ])('metric を省いても %s が効く', async (key, value) => {
    await expect(
      analyze({ filters: { [key]: [value] } }),
    ).resolves.toStrictEqual(docsOnly)
  })

  it.each<[keyof Filters, string]>([
    ['excludedProjects', 'Research'],
    ['excludedProjectCategories', 'Reading'],
    ['excludedParentCategories', 'Work'],
    ['excludedSubCategories', 'Docs'],
  ])('metric を省いても %s で URL が除かれる', async (key, value) => {
    await expect(
      analyze({ filters: { [key]: [value] } }),
    ).resolves.toStrictEqual(newsOnly)
  })

  it('プロジェクトとドメイン側カテゴリの絞り込みを同時に使える', async () => {
    await expect(
      analyze({
        filters: {
          includedProjects: ['Research'],
          includedSubCategories: ['Docs'],
        },
      }),
    ).resolves.toStrictEqual(docsOnly)
    await expect(
      analyze({
        filters: {
          excludedSubCategories: ['Docs'],
          includedProjects: ['Research'],
        },
      }),
    ).resolves.toStrictEqual([])
  })

  it.each<[string, ToolInput, { count: number; label: string }[]]>([
    [
      'ドメインモードでプロジェクトを除外する',
      { filters: { excludedProjects: ['Research'] }, mode: 'domain' },
      newsOnly,
    ],
    [
      'カスタムモードで子カテゴリを除外する',
      { filters: { excludedSubCategories: ['Docs'] }, mode: 'custom' },
      newsOnly,
    ],
    [
      'プロジェクト別で子カテゴリを除外する',
      { filters: { excludedSubCategories: ['Docs'] }, groupBy: 'project' },
      [{ count: 1, label: '未分類' }],
    ],
    [
      '子カテゴリ別でプロジェクトを指定する',
      { filters: { includedProjects: ['Research'] }, groupBy: 'subCategory' },
      [{ count: 1, label: 'Docs' }],
    ],
  ])(
    '所属の追加を集計する条件でも、もう一方の分類で絞り込める: %s',
    async (_, input, expected) => {
      await expect(analyze(input)).resolves.toStrictEqual(expected)
    },
  )

  it('両方の所属の追加を数える指定では、追加1件ごとの分類で判定する', async () => {
    await expect(
      analyze({
        filters: { excludedProjects: ['Research'] },
        metric: 'membership-added',
      }),
    ).resolves.toStrictEqual([
      // Research への追加だけが除かれ、同じ URL のドメインへの追加は残る。
      // 複数の追加が残る URL も、グラフでは1件と数える (#1319)。
      { count: 1, label: DOCS },
      { count: 1, label: NEWS },
    ])
  })

  it.each<'first-saved' | 'last-saved'>(['first-saved', 'last-saved'])(
    '時系列で metric に %s を指定しても除外が効く',
    async (metric) => {
      await expect(
        analyze({
          filters: { excludedProjects: ['Research'] },
          groupBy: 'timeRecent',
          metric,
        }),
      ).resolves.toStrictEqual([{ count: 1, label: '2026-03' }])
    },
  )
})
