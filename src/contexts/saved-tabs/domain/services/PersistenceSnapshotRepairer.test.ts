import { describe, expect, it } from 'vitest'

import type {
  PersistenceV2Snapshot,
  PersistenceV2Url,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { createHealthyPersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/testing/persistenceV2IntegrityFixtures'

import { checkPersistenceIntegrity } from './PersistenceIntegrityChecker'
import {
  canRepairPersistenceSnapshot,
  repairPersistenceSnapshot,
} from './PersistenceSnapshotRepairer'

const url = (
  id: string,
  overrides: Partial<PersistenceV2Url> = {},
): PersistenceV2Url => ({
  firstSavedAt: 10,
  firstSavedAtProvenance: 'exact',
  id,
  lastSavedAt: 20,
  lastSavedAtProvenance: 'exact',
  normalizedUrl: 'https://example.com/same',
  title: id,
  updatedAt: 20,
  url: 'https://example.com/same',
  ...overrides,
})

const collection = (id: string, domain: string) => ({
  createdAt: 1,
  definition: { domain, type: 'domain' as const },
  id,
  name: domain,
  sortOrder: 0,
  updatedAt: 1,
})

const snapshot = (
  overrides: Partial<PersistenceV2Snapshot>,
): PersistenceV2Snapshot => ({
  categories: [],
  collections: [collection('first', 'example.com')],
  groups: [],
  memberships: [],
  urls: [],
  ...overrides,
})

const membership = (collectionId: string, urlId: string) => ({
  addedAt: 10,
  collectionId,
  sortOrder: 0,
  updatedAt: 10,
  urlId,
})

describe('repairPersistenceSnapshot', () => {
  it('問題のない snapshot はそのまま返す', () => {
    const healthy = createHealthyPersistenceV2Snapshot()

    expect(repairPersistenceSnapshot(healthy)).toBe(healthy)
    expect(
      canRepairPersistenceSnapshot(checkPersistenceIntegrity(healthy)),
    ).toBe(false)
  })

  it('同じ URL の記録を1件にまとめ、日時・お気に入り・所属を失わない', () => {
    const broken = snapshot({
      collections: [
        collection('first', 'example.com'),
        collection('second', 'example.org'),
      ],
      memberships: [
        membership('first', 'restored'),
        membership('second', 'resaved'),
      ],
      urls: [
        url('resaved', {
          firstSavedAt: 50,
          lastSavedAt: 60,
          title: 'Latest',
          updatedAt: 60,
        }),
        url('restored', {
          favIconUrl: 'https://example.com/icon.png',
          firstSavedAtProvenance: 'legacy-fallback',
          isFavorite: true,
        }),
      ],
    })
    const original = structuredClone(broken)

    const repaired = repairPersistenceSnapshot(broken)

    expect(repaired?.urls).toEqual([
      {
        favIconUrl: 'https://example.com/icon.png',
        firstSavedAt: 10,
        firstSavedAtProvenance: 'legacy-fallback',
        id: 'restored',
        isFavorite: true,
        lastSavedAt: 60,
        lastSavedAtProvenance: 'exact',
        normalizedUrl: 'https://example.com/same',
        title: 'Latest',
        updatedAt: 60,
        url: 'https://example.com/same',
      },
    ])
    expect(repaired?.memberships).toEqual([
      membership('first', 'restored'),
      membership('second', 'restored'),
    ])
    expect(broken).toEqual(original)
  })

  it('同じコレクションへの所属もまとめ、異なるメモは両方残す', () => {
    const broken = snapshot({
      categories: [
        {
          collectionId: 'first',
          createdAt: 1,
          id: 'docs',
          keywords: [],
          name: 'Docs',
          sortOrder: 0,
          updatedAt: 1,
        },
      ],
      memberships: [
        {
          ...membership('first', 'newer'),
          addedAt: 40,
          addedAtProvenance: 'exact' as const,
          notes: 'new note',
          sortOrder: 5,
          updatedAt: 40,
        },
        {
          ...membership('first', 'older'),
          categoryId: 'docs',
          notes: 'old note',
        },
      ],
      urls: [
        url('newer', { firstSavedAt: 40, lastSavedAt: 40, updatedAt: 40 }),
        url('older', { title: '' }),
      ],
    })

    expect(repairPersistenceSnapshot(broken)?.memberships).toEqual([
      {
        addedAt: 10,
        categoryId: 'docs',
        collectionId: 'first',
        notes: 'old note\n\nnew note',
        sortOrder: 5,
        updatedAt: 40,
        urlId: 'older',
      },
    ])
  })

  it('3件以上の重複も1件にまとめ、記録の並びに結果が左右されない', () => {
    const urls = [
      url('c', { title: '', updatedAt: 90 }),
      url('a', { title: 'Title A' }),
      url('b', { firstSavedAt: 5, lastSavedAt: 5, title: '', updatedAt: 5 }),
    ]
    const memberships = urls.map(({ id }) => membership('first', id))

    const forward = repairPersistenceSnapshot(snapshot({ memberships, urls }))
    const backward = repairPersistenceSnapshot(
      snapshot({ memberships, urls: urls.toReversed() }),
    )

    expect(forward?.urls).toEqual([
      url('b', { firstSavedAt: 5, title: 'Title A', updatedAt: 90 }),
    ])
    expect(forward?.memberships).toEqual([membership('first', 'b')])
    expect(backward).toEqual(forward)
  })

  it('先に保存した記録の方が新しく更新されていれば、その値を残す', () => {
    const {
      firstSavedAtProvenance: _first,
      lastSavedAtProvenance: _last,
      ...original
    } = url('original', { lastSavedAt: 90, title: 'Edited', updatedAt: 90 })
    const broken = snapshot({
      memberships: [
        { ...membership('first', 'original'), notes: 'same', updatedAt: 90 },
        {
          ...membership('first', 'copy'),
          addedAt: 5,
          addedAtProvenance: 'legacy-fallback',
          notes: 'same',
        },
      ],
      urls: [original, url('copy', { firstSavedAt: 15 })],
    })

    const repaired = repairPersistenceSnapshot(broken)

    // 由来の分からない日時に、別の記録の由来を付けない。
    expect(repaired?.urls).toEqual([original])
    expect(repaired?.memberships).toEqual([
      {
        ...membership('first', 'original'),
        addedAt: 5,
        addedAtProvenance: 'legacy-fallback',
        notes: 'same',
        updatedAt: 90,
      },
    ])
  })

  it('最後に更新された記録の項目が空なら、残りのうち新しく更新された値を残す', () => {
    const category = (id: string, sortOrder: number) => ({
      collectionId: 'first',
      createdAt: 1,
      id,
      keywords: [],
      name: id,
      sortOrder,
      updatedAt: 1,
    })
    const broken = snapshot({
      categories: [category('old', 0), category('new', 1)],
      memberships: [
        {
          ...membership('first', 'a'),
          categoryId: 'old',
          notes: 'note 10',
          updatedAt: 10,
        },
        { ...membership('first', 'b'), notes: 'note 100', updatedAt: 100 },
        {
          ...membership('first', 'c'),
          categoryId: 'new',
          notes: 'note 50',
          updatedAt: 50,
        },
      ],
      urls: [
        url('a', {
          favIconUrl: 'https://example.com/old.png',
          firstSavedAt: 1,
          title: 'Old',
          updatedAt: 10,
        }),
        url('b', { firstSavedAt: 2, title: '', updatedAt: 100 }),
        url('c', {
          favIconUrl: 'https://example.com/new.png',
          firstSavedAt: 3,
          title: 'New',
          updatedAt: 50,
        }),
      ],
    })

    const repaired = repairPersistenceSnapshot(broken)

    expect(repaired?.urls).toEqual([
      url('a', {
        favIconUrl: 'https://example.com/new.png',
        firstSavedAt: 1,
        title: 'New',
        updatedAt: 100,
      }),
    ])
    expect(repaired?.memberships).toEqual([
      {
        ...membership('first', 'a'),
        categoryId: 'new',
        notes: 'note 10\n\nnote 50\n\nnote 100',
        updatedAt: 100,
      },
    ])
  })

  it('同時刻に保存された重複は、ID の順で残す記録を決める', () => {
    const urls = [url('b'), url('a')]

    expect(repairPersistenceSnapshot(snapshot({ urls }))?.urls).toMatchObject([
      { id: 'a' },
    ])
    expect(
      repairPersistenceSnapshot(snapshot({ urls: urls.toReversed() }))?.urls,
    ).toMatchObject([{ id: 'a' }])
  })

  it('逆転した日時は遅い方へそろえ、ほかの値と正しい記録は変えない (#1310)', () => {
    const healthy = createHealthyPersistenceV2Snapshot()
    const reversed = { createdAt: 30, updatedAt: 20 }
    const broken: PersistenceV2Snapshot = {
      categories: healthy.categories.map((record) => ({
        ...record,
        ...reversed,
      })),
      collections: healthy.collections.map((record) => ({
        ...record,
        ...reversed,
      })),
      groups: healthy.groups.map((record) => ({ ...record, ...reversed })),
      memberships: healthy.memberships.map((record) => ({
        ...record,
        addedAt: 30,
        updatedAt: 20,
      })),
      urls: healthy.urls.map((record, index) =>
        index === 0 ? { ...record, firstSavedAt: 30, lastSavedAt: 20 } : record,
      ),
    }
    const original = structuredClone(broken)

    const aligned = { createdAt: 30, updatedAt: 30 }
    expect(repairPersistenceSnapshot(broken)).toEqual({
      categories: healthy.categories.map((record) => ({
        ...record,
        ...aligned,
      })),
      collections: healthy.collections.map((record) => ({
        ...record,
        ...aligned,
      })),
      groups: healthy.groups.map((record) => ({ ...record, ...aligned })),
      memberships: healthy.memberships.map((record) => ({
        ...record,
        addedAt: 30,
        updatedAt: 30,
      })),
      urls: healthy.urls.map((record, index) =>
        index === 0 ? { ...record, firstSavedAt: 30, lastSavedAt: 30 } : record,
      ),
    })
    expect(broken).toEqual(original)
  })

  it('置き換えた最終保存日時には、採用した日時の由来を付ける', () => {
    const { firstSavedAtProvenance: _unknown, ...unknownOrigin } = url('b', {
      firstSavedAt: 30,
      normalizedUrl: 'https://example.com/other',
      url: 'https://example.com/other',
    })
    const { lastSavedAtProvenance: _replaced, ...withoutOrigin } = unknownOrigin

    expect(
      repairPersistenceSnapshot(
        snapshot({
          urls: [
            url('a', {
              firstSavedAt: 30,
              firstSavedAtProvenance: 'legacy-fallback',
            }),
            unknownOrigin,
          ],
        }),
      )?.urls,
    ).toEqual([
      url('a', {
        firstSavedAt: 30,
        firstSavedAtProvenance: 'legacy-fallback',
        lastSavedAt: 30,
        lastSavedAtProvenance: 'legacy-fallback',
      }),
      { ...withoutOrigin, lastSavedAt: 30 },
    ])
  })

  it('日時の逆転と URL の重複が同時にあっても、最も遅い保存日時を残す', () => {
    const broken = snapshot({
      memberships: [membership('first', 'a'), membership('first', 'b')],
      urls: [
        url('a', { firstSavedAt: 50, lastSavedAt: 40 }),
        url('b', { firstSavedAt: 60, lastSavedAt: 45 }),
      ],
    })

    expect(repairPersistenceSnapshot(broken)?.urls).toEqual([
      url('a', { firstSavedAt: 50, lastSavedAt: 60, title: 'b' }),
    ])
  })

  it('重複以外の問題が残る場合は、部分的に直さず修復できないと判断する', () => {
    const broken = snapshot({
      memberships: [membership('first', 'missing')],
      urls: [url('a'), url('b')],
    })

    expect(
      canRepairPersistenceSnapshot(checkPersistenceIntegrity(broken)),
    ).toBe(false)
    expect(repairPersistenceSnapshot(broken)).toBeUndefined()
  })

  it('検査の警告だけが残る記録は、消さずに残す', () => {
    const broken = snapshot({
      urls: [
        url('a'),
        url('b'),
        url('orphan', {
          normalizedUrl: 'https://example.com/orphan',
          url: 'https://example.com/orphan',
        }),
      ],
    })

    expect(repairPersistenceSnapshot(broken)?.urls.map(({ id }) => id)).toEqual(
      ['a', 'orphan'],
    )
  })
})
