import { assert, describe, expect, it } from 'vitest'

import type { PersistenceV2CollectionMembership } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import { createUrlRecordId } from '@/contexts/saved-tabs/domain/value-objects/UrlRecordId'
import { createTabGroup } from '@/contexts/saved-tabs/testing/createCurrentCollectionFixtures'

import {
  assignTabGroupToCollectionGroup,
  createTabGroup as createNormalizedTabGroup,
  isSameTabGroup,
  tabGroupCollectionGroupId,
  tabGroupContainsUrlRecord,
  tabGroupDomainName,
  tabGroupUrlCount,
} from './TabGroup'

const baseInput = {
  id: 'group-1',
  domain: 'example.com',
  memberships: ['url-1', 'url-2'].map((urlId) => ({ urlId })),
}

describe('TabGroup entity', () => {
  it('正常な入力からエンティティを生成できる', () => {
    const group = createTabGroup(baseInput)
    expect(group.id).toBe('group-1')
    expect(group.collection.definition.domain).toBe('example.com')
    expect(group.memberships.map(({ urlId }) => urlId)).toStrictEqual([
      'url-1',
      'url-2',
    ])
    expect(group.collection.groupId).toBeUndefined()
    expect(group.savedAt).toBe(0)
  })

  it('parentCategoryId / savedAt を保持できる', () => {
    const group = createTabGroup({
      ...baseInput,
      parentCategoryId: 'docs',
      savedAt: 1_700_000_000_000,
    })
    expect(group.collection.groupId).toBe('docs')
    expect(group.savedAt).toBe(1_700_000_000_000)
  })

  it('savedAt の provenance は collection.createdAt であり updatedAt ではない', () => {
    const seed = createTabGroup(baseInput)
    const group = createNormalizedTabGroup({
      collection: { ...seed.collection, createdAt: 100, updatedAt: 200 },
      collectionCategories: seed.collectionCategories,
      memberships: seed.memberships,
    })
    expect(group.savedAt).toBe(100)
    expect(group.collection.createdAt).toBe(100)
    expect(group.collection.updatedAt).toBe(200)
  })

  it('collection の createdAt が updatedAt より後なら不正な時刻として拒否する', () => {
    const seed = createTabGroup(baseInput)
    expect(() =>
      createNormalizedTabGroup({
        collection: { ...seed.collection, createdAt: 201, updatedAt: 200 },
        collectionCategories: seed.collectionCategories,
        memberships: seed.memberships,
      }),
    ).toThrow(SavedTabsDomainError)
  })

  it('normalized collection の undefined groupId を省略する', () => {
    const seed = createTabGroup(baseInput)
    const collection = { ...seed.collection }
    Reflect.set(collection, 'groupId', undefined)

    const group = createNormalizedTabGroup({
      collection,
      collectionCategories: seed.collectionCategories,
      memberships: seed.memberships,
    })

    expect(Object.hasOwn(group.collection, 'groupId')).toBe(false)
  })

  it('normalized membership の undefined optional property を省略する', () => {
    const seed = createTabGroup({
      ...baseInput,
      memberships: [{ urlId: 'url-1' }],
    })
    const [seedMembership] = seed.memberships
    assert.isDefined(seedMembership)
    const membership = { ...seedMembership }
    Reflect.set(membership, 'addedAtProvenance', undefined)
    Reflect.set(membership, 'categoryId', undefined)
    Reflect.set(membership, 'notes', undefined)

    const group = createNormalizedTabGroup({
      collection: seed.collection,
      collectionCategories: seed.collectionCategories,
      memberships: [membership],
    })

    const [normalizedMembership] = group.memberships
    assert.isDefined(normalizedMembership)
    expect(
      ['addedAtProvenance', 'categoryId', 'notes'].map((property) =>
        Object.hasOwn(normalizedMembership, property),
      ),
    ).toStrictEqual([false, false, false])
  })

  it('normalized membership の定義済み optional property と必須項目を保持する', () => {
    const seed = createTabGroup({
      ...baseInput,
      memberships: [{ urlId: 'url-1' }],
      subCategories: ['Research'],
    })
    const category = seed.collectionCategories[0]
    const seedMembership = seed.memberships[0]
    if (!category || !seedMembership) {
      throw new Error('expected normalized membership fixtures')
    }
    const membership: PersistenceV2CollectionMembership = {
      ...seedMembership,
      addedAtProvenance: 'exact',
      categoryId: category.id,
      notes: '',
    }

    const group = createNormalizedTabGroup({
      collection: seed.collection,
      collectionCategories: seed.collectionCategories,
      memberships: [membership],
    })

    expect(group.memberships[0]).toStrictEqual(membership)
  })

  it('親カテゴリの割り当て解除では groupId property を省略する', () => {
    const group = createTabGroup({ ...baseInput, parentCategoryId: 'docs' })

    const unassigned = assignTabGroupToCollectionGroup(group, undefined)

    expect(Object.hasOwn(unassigned.collection, 'groupId')).toBe(false)
  })

  it('membership の URL ID に重複があると INVALID_TAB_GROUP を投げる', () => {
    expect(() =>
      createTabGroup({
        ...baseInput,
        memberships: ['dup', 'dup'].map((urlId) => ({ urlId })),
      }),
    ).toThrow(SavedTabsDomainError)
  })

  it('membership の URL ID に空文字列が混ざると INVALID_ID を投げる', () => {
    expect(() =>
      createTabGroup({
        ...baseInput,
        memberships: ['ok', ''].map((urlId) => ({ urlId })),
      }),
    ).toThrow(SavedTabsDomainError)
  })

  it('tabGroupUrlCount は URL 件数を返す', () => {
    const group = createTabGroup(baseInput)
    expect(tabGroupUrlCount(group)).toBe(2)
  })

  it('tabGroupContainsUrlRecord は所属判定を行う', () => {
    const group = createTabGroup(baseInput)
    expect(tabGroupContainsUrlRecord(group, createUrlRecordId('url-1'))).toBe(
      true,
    )
    expect(tabGroupContainsUrlRecord(group, createUrlRecordId('url-3'))).toBe(
      false,
    )
  })

  it('isSameTabGroup は ID で同一視する', () => {
    const a = createTabGroup(baseInput)
    const b = createTabGroup({ ...baseInput, domain: 'other.com' })
    expect(isSameTabGroup(a, b)).toBe(true)
    const c = createTabGroup({ ...baseInput, id: 'group-2' })
    expect(isSameTabGroup(a, c)).toBe(false)
  })

  // 不変条件の negative 経路: 非配列 memberships と別 collection 参照を拒否する。
  it('memberships が配列でないと INVALID_TAB_GROUP を投げる', () => {
    const seed = createTabGroup(baseInput)
    expect(() =>
      createNormalizedTabGroup({
        collection: seed.collection,
        collectionCategories: seed.collectionCategories,
        memberships:
          'not-an-array' as unknown as PersistenceV2CollectionMembership[],
      }),
    ).toThrow('TabGroup の memberships は配列で指定してください')
  })

  it('membership が別の collection を参照すると INVALID_TAB_GROUP を投げる', () => {
    const seed = createTabGroup(baseInput)
    const membership = seed.memberships[0]
    assert.isDefined(membership)
    expect(() =>
      createNormalizedTabGroup({
        collection: seed.collection,
        collectionCategories: seed.collectionCategories,
        memberships: [{ ...membership, collectionId: 'other-collection' }],
      }),
    ).toThrow('TabGroup の membership が別の collection を参照しています')
  })

  it('collectionCategories の keywords を内容ごとコピーして保持する', () => {
    const seed = createTabGroup({
      ...baseInput,
      categoryKeywords: [{ categoryName: 'Research', keywords: ['docs'] }],
      subCategories: ['Research'],
    })
    const category = seed.collectionCategories[0]
    assert.isDefined(category)
    const group = createNormalizedTabGroup({
      collection: seed.collection,
      collectionCategories: seed.collectionCategories,
      memberships: seed.memberships,
    })
    // seed 側も同じ変異を受けるため、期待値はリテラルで固定する。
    expect(group.collectionCategories[0]?.keywords).toStrictEqual(['docs'])
    expect(group.collectionCategories[0]?.keywords).not.toBe(category.keywords)
  })

  it('tabGroupDomainName と tabGroupCollectionGroupId は collection を返す', () => {
    const grouped = createTabGroup({ ...baseInput, parentCategoryId: 'docs' })
    expect(tabGroupDomainName(grouped)).toBe('example.com')
    expect(tabGroupCollectionGroupId(grouped)).toBe('docs')
    expect(tabGroupCollectionGroupId(createTabGroup(baseInput))).toBeUndefined()
  })

  // 機械可読な error code も契約として固定する。
  it('不変条件違反の error code は INVALID_TAB_GROUP', () => {
    const seed = createTabGroup(baseInput)
    const membership = seed.memberships[0]
    assert.isDefined(membership)
    const collectCode = (operation: () => unknown): string | undefined => {
      try {
        operation()
      } catch (error) {
        return (error as SavedTabsDomainError).code
      }
      return undefined
    }
    expect(
      collectCode(() =>
        createNormalizedTabGroup({
          collection: seed.collection,
          collectionCategories: seed.collectionCategories,
          memberships: 'x' as unknown as PersistenceV2CollectionMembership[],
        }),
      ),
    ).toBe('INVALID_TAB_GROUP')
    expect(
      collectCode(() =>
        createNormalizedTabGroup({
          collection: seed.collection,
          collectionCategories: seed.collectionCategories,
          memberships: [{ ...membership, collectionId: 'other' }],
        }),
      ),
    ).toBe('INVALID_TAB_GROUP')
    expect(
      collectCode(() =>
        createNormalizedTabGroup({
          collection: seed.collection,
          collectionCategories: seed.collectionCategories,
          memberships: [membership, membership],
        }),
      ),
    ).toBe('INVALID_TAB_GROUP')
  })

  it('assignTabGroupToCollectionGroup は元の group を変えずに付け替える', () => {
    const group = createTabGroup(baseInput)
    const assigned = assignTabGroupToCollectionGroup(group, 'docs')
    expect(assigned.collection.groupId).toBe('docs')
    expect(assigned.collection.definition.domain).toBe('example.com')
    expect(assigned.memberships).toStrictEqual(group.memberships)
    expect(group.collection.groupId).toBeUndefined()
  })
})
