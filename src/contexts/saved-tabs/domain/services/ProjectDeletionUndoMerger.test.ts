import { describe, expect, it } from 'vitest'

import type {
  PersistenceV2Collection,
  PersistenceV2CollectionCategory,
  PersistenceV2CollectionMembership,
  PersistenceV2Snapshot,
  PersistenceV2Url,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'

import { mergeDeletedProject } from './ProjectDeletionUndoMerger'

const UNCATEGORIZED = 'custom-uncategorized'

const url = (id: string, path = id): PersistenceV2Url => ({
  firstSavedAt: 1,
  id,
  lastSavedAt: 1,
  normalizedUrl: `https://site.example/${path}`,
  title: id,
  updatedAt: 1,
  url: `https://site.example/${path}`,
})

const project = (
  id: string,
  sortOrder: number,
  overrides: Partial<PersistenceV2Collection> = {},
  titleKeywords: readonly string[] = [],
): PersistenceV2Collection => ({
  createdAt: 1,
  definition: {
    projectKeywords: { domainKeywords: [], titleKeywords, urlKeywords: [] },
    type: 'custom',
  },
  id,
  name: id,
  sortOrder,
  updatedAt: 1,
  ...overrides,
})

const category = (
  collectionId: string,
  name: string,
  overrides: Partial<PersistenceV2CollectionCategory> = {},
): PersistenceV2CollectionCategory => ({
  collectionId,
  createdAt: 1,
  id: `${collectionId}:${name}`,
  keywords: [],
  name,
  sortOrder: 0,
  updatedAt: 1,
  ...overrides,
})

const member = (
  collectionId: string,
  urlId: string,
  sortOrder = 0,
  overrides: Partial<PersistenceV2CollectionMembership> = {},
): PersistenceV2CollectionMembership => ({
  addedAt: 1,
  collectionId,
  sortOrder,
  updatedAt: 1,
  urlId,
  ...overrides,
})

const records = (
  value: Partial<PersistenceV2Snapshot>,
): PersistenceV2Snapshot => ({
  categories: [],
  collections: [],
  groups: [],
  memberships: [],
  urls: [],
  ...value,
})

const work = project('work', 1, { name: 'Work' }, ['report'])
const other = project('other', 2)
const docs = category('work', 'Docs', { keywords: ['docs'] })
const workMemberships = [
  member('work', 'a', 0, { categoryId: docs.id, notes: 'メモ' }),
  member('work', 'b', 1),
]
const before = records({
  categories: [docs],
  collections: [work, other],
  memberships: workMemberships,
  urls: [url('a'), url('b')],
})
const moved = [
  member(UNCATEGORIZED, 'a', 0, { notes: 'メモ' }),
  member(UNCATEGORIZED, 'b', 1),
]
const after = records({
  collections: [other, project(UNCATEGORIZED, 2)],
  memberships: moved,
  urls: before.urls,
})

const undo = (changes: Partial<PersistenceV2Snapshot> = {}) => {
  const current = { ...after, ...changes }
  const frozen = structuredClone({ after, before, current })
  const merged = mergeDeletedProject({
    after,
    before,
    current,
    projectId: 'work',
  })
  expect({ after, before, current }).toEqual(frozen)
  return merged
}

const membersOf = (
  { memberships }: Pick<PersistenceV2Snapshot, 'memberships'>,
  collectionId: string,
) => memberships.filter((item) => item.collectionId === collectionId)

describe('mergeDeletedProject (#1314)', () => {
  it('プロジェクト、カテゴリ、所属を戻し、削除が作った未分類を片付ける', () => {
    const merged = undo()

    expect(merged.collections).toEqual([other, work])
    expect(merged.categories).toEqual([docs])
    expect(merged.memberships).toEqual(workMemberships)
  })

  it('削除後に保存した URL は、未分類に残す', () => {
    const later = member(UNCATEGORIZED, 'later', 2)
    const merged = undo({
      memberships: [...moved, later],
      urls: [...before.urls, url('later')],
    })

    expect(membersOf(merged, UNCATEGORIZED)).toEqual([later])
    expect(membersOf(merged, 'work')).toEqual(workMemberships)
    expect(merged.collections.map(({ id }) => id)).toContain(UNCATEGORIZED)
  })

  it('削除前から未分類にあった所属は外さない', () => {
    const original = member(UNCATEGORIZED, 'a', 0)
    const merged = mergeDeletedProject({
      after: { ...after, memberships: [original, moved[1] ?? original] },
      before: {
        ...before,
        collections: [...before.collections, project(UNCATEGORIZED, 3)],
        memberships: [...workMemberships, original],
      },
      current: { ...after, memberships: [original, moved[1] ?? original] },
      projectId: 'work',
    })

    expect(membersOf(merged, UNCATEGORIZED)).toEqual([original])
    expect(membersOf(merged, 'work')).toEqual(workMemberships)
  })

  it.each([
    ['分類を付けた', { categoryId: 'inbox', notes: 'メモ' }],
    ['メモを書き換えた', { notes: '書き換え' }],
    ['メモを消した', {}],
  ])('未分類で%s所属は、利用者の変更として残す', (_name, overrides) => {
    const edited = member(UNCATEGORIZED, 'a', 0, overrides)
    const merged = undo({
      categories: [category(UNCATEGORIZED, 'Inbox', { id: 'inbox' })],
      memberships: [edited, member(UNCATEGORIZED, 'b', 1)],
    })

    expect(membersOf(merged, UNCATEGORIZED)).toEqual([edited])
    expect(membersOf(merged, 'work')).toEqual(workMemberships)
  })

  it('空になった未分類でも、カテゴリを作っていれば残す', () => {
    const inbox = category(UNCATEGORIZED, 'Inbox')
    const merged = undo({ categories: [inbox] })

    expect(merged.collections.map(({ id }) => id)).toContain(UNCATEGORIZED)
    expect(merged.categories).toContainEqual(inbox)
  })

  it('削除後に消した URL は復活させない', () => {
    const merged = undo({
      memberships: [member(UNCATEGORIZED, 'b', 1)],
      urls: [url('b')],
    })

    expect(merged.memberships).toEqual([workMemberships[1]])
  })

  it('消して保存し直した URL は、いまの ID へ付け替え、自動で付いた未分類から外す', () => {
    const merged = undo({
      memberships: [
        member(UNCATEGORIZED, 'b', 1),
        member(UNCATEGORIZED, 'resaved', 2, {
          addedAt: 9,
          addedAtProvenance: 'exact',
          updatedAt: 9,
        }),
      ],
      urls: [url('b'), url('resaved', 'a')],
    })

    expect(merged.memberships).toEqual([
      {
        ...workMemberships[0],
        addedAt: 9,
        addedAtProvenance: 'exact',
        updatedAt: 9,
        urlId: 'resaved',
      },
      workMemberships[1],
    ])
  })

  it('別のプロジェクトへ移した URL は、移動先の所属も残す', () => {
    const elsewhere = member('other', 'a', 0, { notes: '移動先' })
    const merged = undo({
      memberships: [elsewhere, member(UNCATEGORIZED, 'b', 1)],
    })

    expect(membersOf(merged, 'other')).toEqual([elsewhere])
    expect(membersOf(merged, 'work')).toEqual(workMemberships)
  })

  it('同じ名前で作り直していれば、そこへ戻し、いまの値を優先して無いものだけを補う', () => {
    const recreated = project('recreated', 3, { name: ' work ' })
    const merged = undo({
      categories: [
        category('recreated', 'New', { keywords: ['new'] }),
        category('recreated', 'Docs', { id: 'docs-2', sortOrder: 1 }),
      ],
      collections: [...after.collections, recreated],
      memberships: [
        ...moved,
        member('recreated', 'later', 0),
        member('recreated', 'a', 1, { addedAt: 5, updatedAt: 5 }),
      ],
      urls: [...before.urls, url('later')],
    })

    expect(merged.collections).toEqual([
      other,
      project('recreated', 3, { name: ' work ' }, ['report']),
    ])
    expect(merged.categories).toEqual([
      category('recreated', 'New', { keywords: ['new'] }),
      category('recreated', 'Docs', {
        id: 'docs-2',
        keywords: ['docs'],
        sortOrder: 1,
      }),
    ])
    expect(membersOf(merged, 'recreated')).toEqual([
      member('recreated', 'later', 0),
      member('recreated', 'a', 1, {
        addedAt: 5,
        categoryId: 'docs-2',
        notes: 'メモ',
        updatedAt: 5,
      }),
      member('recreated', 'b', 2),
    ])
  })

  it('作り直したプロジェクトの設定とカテゴリは、削除前の値で置き換えない', () => {
    const recreated = project('recreated', 3, { name: 'Work' }, ['mine'])
    const merged = undo({
      categories: [category('recreated', 'Docs', { keywords: ['mine'] })],
      collections: [...after.collections, recreated],
    })

    expect(merged.collections).toContainEqual(recreated)
    expect(merged.categories).toEqual([
      category('recreated', 'Docs', { keywords: ['mine'] }),
    ])
  })

  it('前からある別のプロジェクトが同じ名前になっていれば、中身を混ぜず番号を付けて戻す', () => {
    const renamed = { ...other, name: 'work' }
    const second = project('second', 5, { name: 'Work (2)' })
    const merged = mergeDeletedProject({
      after,
      before: { ...before, collections: [...before.collections, second] },
      current: {
        ...after,
        collections: [renamed, second, project(UNCATEGORIZED, 2)],
      },
      projectId: 'work',
    })

    expect(merged.collections).toEqual([
      renamed,
      second,
      { ...work, name: 'Work (3)' },
    ])
    expect(membersOf(merged, 'work')).toEqual(workMemberships)
  })

  it('番号を付けても、名前の上限200文字を超えない', () => {
    const name = 'a'.repeat(200)
    const merged = mergeDeletedProject({
      after,
      before: { ...before, collections: [{ ...work, name }, other] },
      current: { ...after, collections: [{ ...other, name }] },
      projectId: 'work',
    })

    expect(merged.collections.map((item) => item.name)).toEqual([
      name,
      `${'a'.repeat(196)} (2)`,
    ])
  })

  it('並べ替えで元の位置が使われていれば、番号を重ねずに末尾へ戻す', () => {
    const merged = undo({
      collections: [
        project(UNCATEGORIZED, 0),
        { ...other, sortOrder: 1 },
        project('later', 7),
      ],
    })

    expect(merged.collections.at(-1)).toEqual({ ...work, sortOrder: 8 })
  })

  it('もう戻っていれば、何も変えない', () => {
    const restored = { ...after, ...undo() }

    expect(
      mergeDeletedProject({
        after,
        before,
        current: restored,
        projectId: 'work',
      }),
    ).toEqual({
      categories: restored.categories,
      collections: restored.collections,
      memberships: restored.memberships,
    })
  })
})
