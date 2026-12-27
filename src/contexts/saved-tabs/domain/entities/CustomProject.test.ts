import { assert, describe, expect, it } from 'vitest'

import type { PersistenceV2CollectionMembership } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import { createUrlRecordId } from '@/contexts/saved-tabs/domain/value-objects/UrlRecordId'
import { createCustomProject } from '@/contexts/saved-tabs/testing/createCurrentCollectionFixtures'

import {
  createCustomProject as createNormalizedCustomProject,
  customProjectCategoryNames,
  customProjectContainsUrlRecord,
  customProjectUrlCount,
  isSameCustomProject,
} from './CustomProject'

const baseInput = {
  id: 'project-1',
  name: 'Q4 Research',
  memberships: ['url-1', 'url-2'].map((urlId) => ({ urlId })),
  categories: ['Research', 'Notes'],
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_001,
}

describe('CustomProject entity', () => {
  it('正常な入力からエンティティを生成できる', () => {
    const project = createCustomProject(baseInput)
    expect(project.id).toBe('project-1')
    expect(project.name).toBe('Q4 Research')
    expect(project.memberships.map(({ urlId }) => urlId)).toStrictEqual([
      'url-1',
      'url-2',
    ])
    expect(project.collectionCategories.map(({ name }) => name)).toStrictEqual([
      'Research',
      'Notes',
    ])
    expect(project.createdAt).toBe(1_700_000_000_000)
    expect(project.updatedAt).toBe(1_700_000_000_001)
  })

  it('normalized collection の undefined groupId を省略する', () => {
    const seed = createCustomProject(baseInput)
    const collection = { ...seed.collection }
    Reflect.set(collection, 'groupId', undefined)

    const project = createNormalizedCustomProject({
      collection,
      collectionCategories: seed.collectionCategories,
      memberships: seed.memberships,
    })

    expect(Object.hasOwn(project.collection, 'groupId')).toBe(false)
  })

  it('normalized membership の undefined optional property を省略する', () => {
    const seed = createCustomProject({
      ...baseInput,
      memberships: [{ urlId: 'url-1' }],
    })
    const [seedMembership] = seed.memberships
    assert.isDefined(seedMembership)
    const membership = { ...seedMembership }
    Reflect.set(membership, 'addedAtProvenance', undefined)
    Reflect.set(membership, 'categoryId', undefined)
    Reflect.set(membership, 'notes', undefined)

    const project = createNormalizedCustomProject({
      collection: seed.collection,
      collectionCategories: seed.collectionCategories,
      memberships: [membership],
    })

    const [normalizedMembership] = project.memberships
    assert.isDefined(normalizedMembership)
    expect(
      ['addedAtProvenance', 'categoryId', 'notes'].map((property) =>
        Object.hasOwn(normalizedMembership, property),
      ),
    ).toStrictEqual([false, false, false])
  })

  it('normalized membership の定義済み optional property と必須項目を保持する', () => {
    const seed = createCustomProject({
      ...baseInput,
      categories: ['Research'],
      memberships: [{ urlId: 'url-1' }],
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

    const project = createNormalizedCustomProject({
      collection: seed.collection,
      collectionCategories: seed.collectionCategories,
      memberships: [membership],
    })

    expect(project.memberships[0]).toStrictEqual(membership)
  })

  it('membership の URL ID に重複があると INVALID_CUSTOM_PROJECT を投げる', () => {
    expect(() =>
      createCustomProject({
        ...baseInput,
        memberships: ['dup', 'dup'].map((urlId) => ({ urlId })),
      }),
    ).toThrow(SavedTabsDomainError)
  })

  it('collection category ID に重複があると INVALID_CUSTOM_PROJECT を投げる', () => {
    const project = createCustomProject(baseInput)
    const category = project.collectionCategories[0]
    if (!category) {
      throw new Error('expected category fixture')
    }
    expect(() =>
      createNormalizedCustomProject({
        collection: project.collection,
        collectionCategories: [category, category],
        memberships: project.memberships,
      }),
    ).toThrow(SavedTabsDomainError)
  })

  it('createdAt が不正なら INVALID_SAVED_AT を投げる', () => {
    expect(() => createCustomProject({ ...baseInput, createdAt: -1 })).toThrow(
      SavedTabsDomainError,
    )
  })

  it('customProjectUrlCount は URL 件数を返す', () => {
    const project = createCustomProject(baseInput)
    expect(customProjectUrlCount(project)).toBe(2)
  })

  it('customProjectContainsUrlRecord は所属判定を行う', () => {
    const project = createCustomProject(baseInput)
    expect(
      customProjectContainsUrlRecord(project, createUrlRecordId('url-1')),
    ).toBe(true)
    expect(
      customProjectContainsUrlRecord(project, createUrlRecordId('url-3')),
    ).toBe(false)
  })

  it('isSameCustomProject は ID で同一視する', () => {
    const a = createCustomProject(baseInput)
    const b = createCustomProject({ ...baseInput, name: 'Renamed' })
    expect(isSameCustomProject(a, b)).toBe(true)
    const c = createCustomProject({ ...baseInput, id: 'project-2' })
    expect(isSameCustomProject(a, c)).toBe(false)
  })

  // 不変条件の negative 経路: 非配列 memberships と別 collection 参照を拒否する。
  it('memberships が配列でないと INVALID_CUSTOM_PROJECT を投げる', () => {
    const seed = createCustomProject(baseInput)
    expect(() =>
      createNormalizedCustomProject({
        collection: seed.collection,
        collectionCategories: seed.collectionCategories,
        memberships:
          'not-an-array' as unknown as PersistenceV2CollectionMembership[],
      }),
    ).toThrow('CustomProject の memberships は配列で指定してください')
  })

  it('membership が別の collection を参照すると INVALID_CUSTOM_PROJECT を投げる', () => {
    const seed = createCustomProject(baseInput)
    const membership = seed.memberships[0]
    assert.isDefined(membership)
    expect(() =>
      createNormalizedCustomProject({
        collection: seed.collection,
        collectionCategories: seed.collectionCategories,
        memberships: [{ ...membership, collectionId: 'other-collection' }],
      }),
    ).toThrow('CustomProject の membership が別の collection を参照しています')
  })

  it('category が別の collection を参照すると INVALID_CUSTOM_PROJECT を投げる', () => {
    const seed = createCustomProject(baseInput)
    const category = seed.collectionCategories[0]
    assert.isDefined(category)
    expect(() =>
      createNormalizedCustomProject({
        collection: seed.collection,
        collectionCategories: [
          { ...category, collectionId: 'other-collection' },
        ],
        memberships: seed.memberships,
      }),
    ).toThrow('CustomProject の category が別の collection を参照しています')
  })

  it('projectKeywords を内容ごとコピーして保持する', () => {
    const seed = createCustomProject(baseInput)
    const definition = seed.collection.definition
    assert.equal(definition.type, 'custom')
    const collection = {
      ...seed.collection,
      definition: {
        ...definition,
        projectKeywords: {
          domainKeywords: ['example.com'],
          titleKeywords: ['Research'],
          urlKeywords: ['docs'],
        },
      },
    }
    const project = createNormalizedCustomProject({
      collection,
      collectionCategories: seed.collectionCategories,
      memberships: seed.memberships,
    })
    const normalized = project.collection.definition
    assert.equal(normalized.type, 'custom')
    expect(normalized.projectKeywords).toStrictEqual(
      collection.definition.projectKeywords,
    )
    expect(normalized.projectKeywords.domainKeywords).not.toBe(
      collection.definition.projectKeywords.domainKeywords,
    )
    expect(normalized.projectKeywords.titleKeywords).not.toBe(
      collection.definition.projectKeywords.titleKeywords,
    )
    expect(normalized.projectKeywords.urlKeywords).not.toBe(
      collection.definition.projectKeywords.urlKeywords,
    )
  })

  // 機械可読な error code も契約として固定する。
  it('不変条件違反の error code は INVALID_CUSTOM_PROJECT', () => {
    const seed = createCustomProject(baseInput)
    const membership = seed.memberships[0]
    const category = seed.collectionCategories[0]
    assert.isDefined(membership)
    assert.isDefined(category)
    const collectCode = (operation: () => unknown): string | undefined => {
      try {
        operation()
      } catch (error) {
        return (error as SavedTabsDomainError).code
      }
      return undefined
    }
    const base = {
      collection: seed.collection,
      collectionCategories: seed.collectionCategories,
      memberships: seed.memberships,
    }
    expect(
      collectCode(() =>
        createNormalizedCustomProject({
          ...base,
          memberships: 'x' as unknown as PersistenceV2CollectionMembership[],
        }),
      ),
    ).toBe('INVALID_CUSTOM_PROJECT')
    expect(
      collectCode(() =>
        createNormalizedCustomProject({
          ...base,
          memberships: [{ ...membership, collectionId: 'other' }],
        }),
      ),
    ).toBe('INVALID_CUSTOM_PROJECT')
    expect(
      collectCode(() =>
        createNormalizedCustomProject({
          ...base,
          memberships: [membership, membership],
        }),
      ),
    ).toBe('INVALID_CUSTOM_PROJECT')
    expect(
      collectCode(() =>
        createNormalizedCustomProject({
          ...base,
          collectionCategories: [{ ...category, collectionId: 'other' }],
        }),
      ),
    ).toBe('INVALID_CUSTOM_PROJECT')
    expect(
      collectCode(() =>
        createNormalizedCustomProject({
          ...base,
          collectionCategories: [category, category],
        }),
      ),
    ).toBe('INVALID_CUSTOM_PROJECT')
  })

  it('collectionCategories の keywords をリテラルの内容で保持する', () => {
    const seed = createCustomProject(baseInput)
    const category = seed.collectionCategories[0]
    assert.isDefined(category)
    const project = createNormalizedCustomProject({
      collection: seed.collection,
      collectionCategories: [{ ...category, keywords: ['docs', 'api'] }],
      memberships: seed.memberships,
    })
    expect(project.collectionCategories[0]?.keywords).toStrictEqual([
      'docs',
      'api',
    ])
  })

  it('groupId が定義済みなら collection に保持する', () => {
    const seed = createCustomProject(baseInput)
    const project = createNormalizedCustomProject({
      collection: { ...seed.collection, groupId: 'group-1' },
      collectionCategories: seed.collectionCategories,
      memberships: seed.memberships,
    })
    expect(project.collection.groupId).toBe('group-1')
  })

  it('customProjectCategoryNames は sortOrder 順の名前だけを返す', () => {
    const seed = createCustomProject(baseInput)
    const reversed = seed.collectionCategories.toReversed()
    const project = createNormalizedCustomProject({
      collection: seed.collection,
      collectionCategories: reversed,
      memberships: seed.memberships,
    })
    expect(customProjectCategoryNames(project)).toStrictEqual([
      'Research',
      'Notes',
    ])
  })
})
