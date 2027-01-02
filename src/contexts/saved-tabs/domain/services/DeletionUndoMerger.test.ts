import { describe, expect, it } from 'vitest'

import type {
  PersistenceV2Collection,
  PersistenceV2CollectionCategory,
  PersistenceV2CollectionMembership,
  PersistenceV2Url,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'

import { mergeDeletedRecords, selectDeletedRecords } from './DeletionUndoMerger'
import type { UndoRecords } from './DeletionUndoMerger'

const UNCATEGORIZED = 'custom-uncategorized'

const url = (
  id: string,
  path = id,
  overrides: Partial<PersistenceV2Url> = {},
): PersistenceV2Url => ({
  firstSavedAt: 1,
  id,
  lastSavedAt: 1,
  normalizedUrl: `https://site.example/${path}`,
  title: id,
  updatedAt: 1,
  url: `https://site.example/${path}`,
  ...overrides,
})

const site = (
  id: string,
  overrides: Partial<PersistenceV2Collection> = {},
): PersistenceV2Collection => ({
  createdAt: 1,
  definition: { domain: 'site.example', type: 'domain' },
  id,
  name: 'site.example',
  sortOrder: 0,
  updatedAt: 1,
  ...overrides,
})

const project = (id: string): PersistenceV2Collection => ({
  createdAt: 1,
  definition: {
    projectKeywords: { domainKeywords: [], titleKeywords: [], urlKeywords: [] },
    type: 'custom',
  },
  id,
  name: id,
  sortOrder: 0,
  updatedAt: 1,
})

const category = (
  id: string,
  collectionId: string,
  name = id,
): PersistenceV2CollectionCategory => ({
  collectionId,
  createdAt: 1,
  id,
  keywords: [],
  name,
  sortOrder: 0,
  updatedAt: 1,
})

const member = (
  collectionId: string,
  urlId: string,
  overrides: Partial<PersistenceV2CollectionMembership> = {},
): PersistenceV2CollectionMembership => ({
  addedAt: 1,
  collectionId,
  sortOrder: 0,
  updatedAt: 1,
  urlId,
  ...overrides,
})

const records = (overrides: Partial<UndoRecords> = {}): UndoRecords => ({
  categories: [],
  collections: [],
  memberships: [],
  urls: [],
  ...overrides,
})

const noGroups: ReadonlySet<string> = new Set()

describe('selectDeletedRecords', () => {
  const before = records({
    categories: [category('docs', 'site'), category('research', 'project')],
    collections: [
      site('site', { groupId: 'work', uncategorizedCategoryPosition: 1 }),
      project('project'),
      project('unrelated'),
    ],
    memberships: [
      member('site', 'a', { categoryId: 'docs' }),
      member('site', 'b'),
      member('project', 'a', { categoryId: 'research' }),
      member('unrelated', 'b'),
    ],
    urls: [url('a'), url('b')],
  })

  it('URL の削除では、その URL と所属だけを選び、残るサイトの設定は含めない', () => {
    const selected = selectDeletedRecords(before, {
      urls: ['https://site.example/a'],
    })

    expect(selected).toEqual({
      categories: [],
      collections: [site('site'), project('project')],
      memberships: [before.memberships[0], before.memberships[2]],
      urls: [url('a')],
    })
  })

  it('サイトの削除では、全 URL とプロジェクトへの所属を選び、残る設定と子カテゴリは含めない (#1362)', () => {
    const selected = selectDeletedRecords(before, { tabGroupIds: ['site'] })

    expect(selected).toEqual({
      ...before,
      categories: [],
      collections: [site('site'), project('project'), project('unrelated')],
    })
  })

  it('URL が0件のサイトの削除でも、サイトの記録だけを選ぶ (#1362)', () => {
    const empty = records({
      categories: [category('docs', 'site')],
      collections: [site('site')],
    })

    expect(selectDeletedRecords(empty, { tabGroupIds: ['site'] })).toEqual(
      records({ collections: [site('site')] }),
    )
  })

  it('対象がなければ何も選ばない', () => {
    expect(selectDeletedRecords(before, {})).toEqual(records())
  })
})

describe('mergeDeletedRecords', () => {
  it('同じ ID の記録は、いまの値を残す', () => {
    const current = records({
      collections: [site('site', { name: 'Renamed' })],
      memberships: [member('site', 'a', { notes: 'Edited' })],
      urls: [url('a', 'a', { title: 'Edited' })],
    })
    const deleted = records({
      collections: [site('site')],
      memberships: [member('site', 'a', { notes: 'Old' })],
      urls: [url('a')],
    })

    expect(mergeDeletedRecords(current, deleted, noGroups)).toEqual(current)
  })

  it('作り直されたサイトには、いまの設定を残して無い設定だけを補う', () => {
    const merged = mergeDeletedRecords(
      records({
        categories: [category('new-docs', 'new', 'Docs')],
        collections: [site('new', { groupId: 'current' })],
      }),
      records({
        categories: [
          category('old-docs', 'old', 'Docs'),
          category('old-blog', 'old', 'Blog'),
        ],
        collections: [
          site('old', { groupId: 'work', uncategorizedCategoryPosition: 1 }),
        ],
        memberships: [
          member('old', 'a', { categoryId: 'old-docs' }),
          member('old', 'b', { categoryId: 'old-blog' }),
        ],
        urls: [url('a'), url('b')],
      }),
      new Set(['work', 'current']),
    )

    expect(merged.collections).toEqual([
      site('new', { groupId: 'current', uncategorizedCategoryPosition: 1 }),
    ])
    expect(merged.categories).toEqual([
      category('new-docs', 'new', 'Docs'),
      category('old-blog', 'new', 'Blog'),
    ])
    expect(merged.memberships).toEqual([
      member('new', 'a', { categoryId: 'new-docs' }),
      member('new', 'b', { categoryId: 'old-blog' }),
    ])
  })

  it('いまは無い親カテゴリ・子カテゴリ・URL への参照は戻さない', () => {
    const merged = mergeDeletedRecords(
      records(),
      records({
        collections: [site('site', { groupId: 'removed' })],
        memberships: [
          member('site', 'a', { categoryId: 'removed' }),
          member('site', 'missing'),
        ],
        urls: [url('a')],
      }),
      noGroups,
    )

    expect(merged).toEqual(
      records({
        collections: [site('site')],
        memberships: [member('site', 'a')],
        urls: [url('a')],
      }),
    )
  })

  describe('保存し直して ID が変わった URL', () => {
    const resaved = (
      memberships: readonly PersistenceV2CollectionMembership[],
    ) =>
      records({
        categories: [category('docs', 'site')],
        collections: [
          site('site'),
          project('project'),
          project('second'),
          project(UNCATEGORIZED),
        ],
        memberships,
        urls: [url('new', 'a'), url('kept')],
      })
    const deletedFrom = (
      ...memberships: readonly PersistenceV2CollectionMembership[]
    ) =>
      records({
        collections: [site('site'), project('project'), project(UNCATEGORIZED)],
        memberships,
        urls: [url('old', 'a')],
      })

    const spelled = 'https://SITE.example/a'
    const { normalizedUrl: _, ...listed } = url('old', 'a')
    type ListedUrl = typeof listed & { readonly normalizedUrl?: string }

    it.each<{ current: PersistenceV2Url; deleted: ListedUrl; name: string }>([
      {
        current: url('new', 'a', { url: spelled }),
        deleted: url('old', 'a', { url: spelled }),
        name: 'どちらも url の表記が違う',
      },
      {
        current: url('new', 'a', { url: spelled }),
        deleted: listed,
        name: '削除した記録が normalizedUrl を持たない',
      },
      {
        current: url('new', 'a', { normalizedUrl: spelled, url: spelled }),
        deleted: url('old', 'a', { url: spelled }),
        name: 'url だけが一致する',
      },
    ])('$name 記録も、同じ URL とみなす', ({ current, deleted }) => {
      const merged = mergeDeletedRecords<ListedUrl>(
        records({ urls: [current] }),
        { ...records(), urls: [deleted] },
        noGroups,
      )

      expect(merged.urls).toEqual([current])
    })

    it('分類・メモ・並び位置を、いまの所属へ補う', () => {
      const merged = mergeDeletedRecords(
        resaved([
          member('site', 'kept', { sortOrder: 1024 }),
          member('site', 'new', { addedAt: 5, sortOrder: 2048, updatedAt: 5 }),
        ]),
        deletedFrom(
          member('site', 'old', { categoryId: 'docs', notes: 'Note' }),
        ),
        noGroups,
      )

      expect(merged.memberships).toEqual([
        member('site', 'kept', { sortOrder: 1024 }),
        member('site', 'new', {
          addedAt: 5,
          categoryId: 'docs',
          notes: 'Note',
          updatedAt: 5,
        }),
      ])
      expect(merged.urls).toEqual([url('new', 'a'), url('kept')])
    })

    it('保存し直したあとに並べ替えていれば、いまの位置を残す', () => {
      const memberships = [
        member('site', 'new', { addedAt: 5, sortOrder: 1, updatedAt: 5 }),
        member('site', 'kept', { sortOrder: 2 }),
      ]

      const merged = mergeDeletedRecords(
        resaved(memberships),
        deletedFrom(member('site', 'old', { sortOrder: 9 })),
        noGroups,
      )

      expect(merged.memberships).toEqual(memberships)
    })

    it('元のプロジェクトへ戻し、自動で付いた未分類を外す', () => {
      const merged = mergeDeletedRecords(
        resaved([member(UNCATEGORIZED, 'new')]),
        deletedFrom(member('project', 'old')),
        noGroups,
      )

      expect(merged.memberships).toEqual([member('project', 'new')])
    })

    it.each([
      ['メモを付けた未分類', member(UNCATEGORIZED, 'new', { notes: 'Later' })],
      [
        '分類を付けた未分類',
        member(UNCATEGORIZED, 'new', { categoryId: 'later' }),
      ],
      ['選び直したプロジェクト', member('second', 'new')],
    ])('%sへの所属は、元のプロジェクトとともに残す', (_label, current) => {
      const merged = mergeDeletedRecords(
        resaved([current]),
        deletedFrom(member('project', 'old')),
        noGroups,
      )

      expect(merged.memberships).toEqual([current, member('project', 'new')])
    })

    it('元から未分類にも所属していれば、未分類を外さない', () => {
      const merged = mergeDeletedRecords(
        resaved([member(UNCATEGORIZED, 'new')]),
        deletedFrom(member('project', 'old'), member(UNCATEGORIZED, 'old')),
        noGroups,
      )

      expect(merged.memberships).toEqual([
        member(UNCATEGORIZED, 'new'),
        member('project', 'new'),
      ])
    })
  })

  it('削除後に消したプロジェクトは復活させず、URL を未分類へ戻す', () => {
    const merged = mergeDeletedRecords(
      records({ collections: [project(UNCATEGORIZED)] }),
      records({
        collections: [project('removed')],
        memberships: [member('removed', 'a')],
        urls: [url('a')],
      }),
      noGroups,
    )

    expect(merged.collections).toEqual([project(UNCATEGORIZED)])
    expect(merged.memberships).toEqual([member(UNCATEGORIZED, 'a')])
  })
})
