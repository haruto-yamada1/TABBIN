import { assert, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { createAiChatTools } from '@/app/composition/aiChatTools'
import type { SavedTabsOrganizationCatalogDto } from '@/contexts/saved-tabs/public-api'
import type { AiSavedUrlRecord } from '@/features/ai-chat/types'

const createRecord = (
  overrides: Partial<AiSavedUrlRecord> = {},
): AiSavedUrlRecord => ({
  domain: 'react.dev',
  id: 'url-1',
  parentCategories: [],
  projectCategories: [],
  // 月境界ちょうどの日時は UTC より西のタイムゾーンで前月にずれるため、
  // 月別検索の fixture は月中の日付にする。
  savedAt: new Date('2026-03-10T00:00:00.000Z').getTime(),
  savedInProjects: [],
  savedInTabGroups: [],
  subCategories: [],
  title: 'React Learn',
  url: 'https://react.dev/learn',
  ...overrides,
})

const records: AiSavedUrlRecord[] = [
  createRecord(),
  createRecord({
    domain: 'vuejs.org',
    id: 'url-2',
    savedAt: new Date('2026-03-15T00:00:00.000Z').getTime(),
    savedInProjects: ['Reading'],
    title: 'Vue Guide',
    url: 'https://vuejs.org/guide',
  }),
  createRecord({
    domain: 'react.dev',
    id: 'url-3',
    savedAt: new Date('2026-02-10T00:00:00.000Z').getTime(),
    title: 'React Reference',
    url: 'https://react.dev/reference',
  }),
]

const catalog: SavedTabsOrganizationCatalogDto = {
  memberships: [
    { projectId: 'research', urlId: 'url-1' },
    { projectId: 'inbox', urlId: 'url-2' },
  ],
  projects: [
    {
      categories: [{ id: 'catchup', name: 'Catchup' }],
      id: 'inbox',
      name: 'Inbox',
    },
    { categories: [], id: 'research', name: 'Research' },
  ],
  revision: 7,
}

const options = { context: {}, messages: [], toolCallId: 'tool-1' }

const runExecute = async (
  tool: { execute?: unknown },
  input: unknown,
): Promise<unknown> => {
  assert.isDefined(tool.execute)
  return Reflect.apply(
    tool.execute as (...args: unknown[]) => unknown,
    undefined,
    [input, options],
  )
}

describe('createAiChatTools', () => {
  it('findUrlsByMonth は対象月の URL をページングして返す', async () => {
    const tools = createAiChatTools(records, 'ja')
    const result = (await runExecute(tools.findUrlsByMonth, {
      month: 3,
      page: 1,
      pageSize: 10,
      sortDirection: 'desc',
      year: 2026,
    })) as { items: { id: string }[]; totalItems: number }
    expect(result.totalItems).toBe(2)
    expect(result.items.map((item) => item.id)).toEqual(['url-2', 'url-1'])
  })

  it('listSavedUrls と searchSavedUrls が保存 URL を返す', async () => {
    const tools = createAiChatTools(records, 'en')
    const listed = (await runExecute(tools.listSavedUrls, {
      page: 1,
      pageSize: 2,
      sortDirection: 'asc',
    })) as { items: { id: string }[] }
    expect(listed.items.map((item) => item.id)).toEqual(['url-3', 'url-1'])
    const searched = (await runExecute(tools.searchSavedUrls, {
      page: 1,
      pageSize: 10,
      query: 'Vue',
      sortDirection: 'desc',
    })) as { items: { id: string }[] }
    expect(searched.items.map((item) => item.id)).toEqual(['url-2'])
  })

  it('getCurrentDateTime は日時フィールドを返す', async () => {
    const tools = createAiChatTools(records)
    const result = (await runExecute(tools.getCurrentDateTime, {})) as {
      iso8601: string
      localDate: string
      unixMs: number
    }
    expect(result.iso8601).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(result.localDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(result.unixMs).toBeGreaterThan(0)
  })

  it('inferUserInterests は記録から興味を推定する', async () => {
    const tools = createAiChatTools(records, 'ja')
    const result = await runExecute(tools.inferUserInterests, {})
    expect(result).toBeDefined()
  })

  it('generateSavedTabsAnalytics は省略可能な入力の有無どちらでも結果を返す', async () => {
    const tools = createAiChatTools(records, 'ja')
    const minimal = await runExecute(tools.generateSavedTabsAnalytics, {
      chartType: 'bar',
      compareBy: 'none',
      filters: {
        excludedDomains: [],
        excludedParentCategories: [],
        excludedProjectCategories: [],
        excludedProjects: [],
        excludedSubCategories: [],
        includedDomains: [],
        includedParentCategories: [],
        includedProjectCategories: [],
        includedProjects: [],
        includedSubCategories: [],
      },
      groupBy: 'domain',
      limit: 8,
      mode: 'both',
      normalize: false,
      sort: 'value-desc',
      stacked: false,
      timeBucket: 'day',
      timeRange: 'all',
    })
    expect(minimal).toBeDefined()
    const full = await runExecute(tools.generateSavedTabsAnalytics, {
      chartType: 'pie',
      collectionType: 'domain',
      compareBy: 'mode',
      customDateRange: { from: '2026-01-01', to: '2026-12-31' },
      filters: {
        excludedDomains: [],
        excludedParentCategories: [],
        excludedProjectCategories: [],
        excludedProjects: [],
        excludedSubCategories: [],
        includedDomains: [],
        includedParentCategories: [],
        includedProjectCategories: [],
        includedProjects: [],
        includedSubCategories: [],
      },
      groupBy: 'time',
      limit: 5,
      metric: 'first-saved',
      mode: 'domain',
      normalize: true,
      sort: 'label-asc',
      stacked: true,
      timeBucket: 'month',
      timeRange: 'custom',
      title: '月別',
    })
    expect(full).toBeDefined()
  })

  it('generateSavedTabsAnalytics は customDateRange の片側指定でも動く', async () => {
    const base = {
      chartType: 'bar',
      compareBy: 'none',
      filters: {
        excludedDomains: [],
        excludedParentCategories: [],
        excludedProjectCategories: [],
        excludedProjects: [],
        excludedSubCategories: [],
        includedDomains: [],
        includedParentCategories: [],
        includedProjectCategories: [],
        includedProjects: [],
        includedSubCategories: [],
      },
      groupBy: 'domain',
      limit: 8,
      mode: 'both',
      normalize: false,
      sort: 'value-desc',
      stacked: false,
      timeBucket: 'day',
      timeRange: 'custom',
    } as const
    const tools = createAiChatTools(records, 'en')
    const fromOnly = await runExecute(tools.generateSavedTabsAnalytics, {
      ...base,
      customDateRange: { from: '2026-01-01' },
    })
    expect(fromOnly).toBeDefined()
    const toOnly = await runExecute(tools.generateSavedTabsAnalytics, {
      ...base,
      customDateRange: { to: '2026-12-31' },
    })
    expect(toOnly).toBeDefined()
    const emptyRange = await runExecute(tools.generateSavedTabsAnalytics, {
      ...base,
      customDateRange: {},
      metric: 'last-saved',
    })
    expect(emptyRange).toBeDefined()
    const withAnalyticsRecords = createAiChatTools(records, 'en', [
      {
        domain: 'react.dev',
        eventId: 'event-1',
        id: 'url-1',
        metric: 'membership-added',
        parentCategories: [],
        projectCategories: [],
        savedAt: records[0]?.savedAt ?? 0,
        savedInProjects: [],
        savedInTabGroups: [],
        subCategories: [],
        timestampAccuracy: 'exact',
        title: 'React Learn',
        url: 'https://react.dev/learn',
      },
    ])
    await runExecute(withAnalyticsRecords.generateSavedTabsAnalytics, base)
  })

  it('モード比較は指定した分類の題名と、数えないモードの説明を返す', async () => {
    const tools = createAiChatTools(records, 'ja', [
      {
        collectionType: 'custom',
        domain: 'react.dev',
        eventId: 'inbox:url-1',
        id: 'url-1',
        metric: 'membership-added',
        parentCategories: [],
        projectCategories: ['Catchup'],
        savedAt: records[0]?.savedAt ?? 0,
        savedInProjects: ['Inbox'],
        savedInTabGroups: [],
        subCategories: [],
        timestampAccuracy: 'exact',
        title: 'React Learn',
        url: 'https://react.dev/learn',
      },
    ])
    const result = (await runExecute(tools.generateSavedTabsAnalytics, {
      chartType: 'bar',
      compareBy: 'mode',
      filters: {
        excludedDomains: [],
        excludedParentCategories: [],
        excludedProjectCategories: [],
        excludedProjects: [],
        excludedSubCategories: [],
        includedDomains: [],
        includedParentCategories: [],
        includedProjectCategories: [],
        includedProjects: [],
        includedSubCategories: [],
      },
      groupBy: 'projectCategory',
      limit: 8,
      mode: 'both',
      normalize: false,
      sort: 'value-desc',
      stacked: false,
      timeBucket: 'day',
      timeRange: 'all',
    })) as { chartSpecs: unknown[] }

    expect(result.chartSpecs[0]).toMatchObject({
      data: [{ custom: 1, domain: 0, label: 'Catchup' }],
      description:
        '1 件の保存データを集計。この分類と条件で数えるのはカスタム保存だけで、ドメイン保存は含みません',
      title: 'プロジェクトカテゴリごとの保存数',
    })
  })

  it.each([
    {
      data: [
        { custom: 1, domain: 1, label: 'Reading' },
        { custom: 0, domain: 1, label: '未分類' },
      ],
      groupBy: 'collectionCategory',
      title: 'コレクションカテゴリごとの保存数',
    },
    {
      data: [
        { custom: 1, domain: 0, label: 'Inbox' },
        { custom: 0, domain: 2, label: 'react.dev' },
      ],
      groupBy: 'collection',
      title: 'コレクションごとの保存数',
    },
  ])(
    'AI は $groupBy を指定して、両方のモードを並べて比較できる',
    async ({ data, groupBy, title }) => {
      const membership = (
        id: string,
        collectionType: 'custom' | 'domain',
        category?: string,
      ) => {
        const isDomain = collectionType === 'domain'
        const categories = category === undefined ? [] : [category]
        return {
          collectionType,
          domain: 'react.dev',
          eventId: `${collectionType}:${id}`,
          id,
          metric: 'membership-added' as const,
          parentCategories: [],
          projectCategories: isDomain ? [] : categories,
          savedAt: 1,
          savedInProjects: isDomain ? [] : ['Inbox'],
          savedInTabGroups: isDomain ? ['react.dev'] : [],
          subCategories: isDomain ? categories : [],
          timestampAccuracy: 'exact' as const,
          title: id,
          url: `https://react.dev/${id}`,
        }
      }
      const { generateSavedTabsAnalytics } = createAiChatTools(records, 'ja', [
        membership('url-1', 'domain', 'Reading'),
        membership('url-2', 'domain'),
        membership('url-1', 'custom', 'Reading'),
      ])
      // AI の入力と同じく、スキーマの検証と既定値の補完を通してから実行する。
      const { inputSchema } = generateSavedTabsAnalytics
      assert.instanceOf(inputSchema, z.ZodType)
      const input = inputSchema.parse({
        compareBy: 'mode',
        groupBy,
        sort: 'label-asc',
      })
      const result = await runExecute(generateSavedTabsAnalytics, input)

      expect(result).toMatchObject({
        chartSpecs: [
          { data, description: '2 件の保存データをモード別に比較', title },
        ],
        query: { collectionType: 'all', compareBy: 'mode', groupBy },
      })
    },
  )

  it('listOrganizationTargets は project と urlIds で絞り込む', async () => {
    const tools = createAiChatTools(records, 'ja', [], catalog)
    const all = (await runExecute(tools.listOrganizationTargets, {
      page: 1,
      pageSize: 10,
    })) as { memberships: unknown[]; projects: unknown[] }
    expect(all.memberships).toHaveLength(2)
    expect(all.projects).toHaveLength(2)
    const filtered = (await runExecute(tools.listOrganizationTargets, {
      page: 1,
      pageSize: 10,
      projectId: 'inbox',
      urlIds: ['url-2', 'url-1'],
    })) as { memberships: { urlId: string }[] }
    expect(filtered.memberships.map((m) => m.urlId)).toEqual(['url-2'])
  })

  it('proposeSavedTabsAction は妥当な提案を検証して返す', async () => {
    const tools = createAiChatTools(records, 'ja', [], catalog)
    const result = (await runExecute(tools.proposeSavedTabsAction, {
      kind: 'create_project',
      name: 'New Project',
    })) as { proposal: { kind: string } }
    expect(result.proposal.kind).toBe('create_project')
    await expect(
      runExecute(tools.proposeSavedTabsAction, {
        kind: 'delete_urls',
        urlIds: ['missing'],
      }),
    ).rejects.toThrow('The proposal contains an unknown saved URL ID')
  })

  it('onInputAvailable は開始フックへ各ツール名を通知し、フックなしでも動く', () => {
    const onToolCallStart = vi.fn()
    const tools = createAiChatTools(records, 'ja', [], catalog, onToolCallStart)
    for (const [name, tool] of Object.entries(tools)) {
      assert.isDefined(tool.onInputAvailable)
      Reflect.apply(
        tool.onInputAvailable as (...a: unknown[]) => void,
        undefined,
        [{ input: {}, toolCallId: `call-${name}` }],
      )
    }
    expect(onToolCallStart).toHaveBeenCalledTimes(Object.keys(tools).length)
    expect(
      onToolCallStart.mock.calls
        .map((call) => call[0].toolName)
        .toSorted((a, b) => a.localeCompare(b)),
    ).toEqual(Object.keys(tools).toSorted((a, b) => a.localeCompare(b)))
    const noHook = createAiChatTools(records)
    for (const tool of Object.values(noHook)) {
      assert.isDefined(tool.onInputAvailable)
      Reflect.apply(
        tool.onInputAvailable as (...a: unknown[]) => void,
        undefined,
        [{ input: {}, toolCallId: 'call-x' }],
      )
    }
  })
})
