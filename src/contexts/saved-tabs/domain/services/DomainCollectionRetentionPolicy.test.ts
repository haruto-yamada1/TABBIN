import { describe, expect, it } from 'vitest'

import type {
  PersistenceV2Collection,
  PersistenceV2CollectionCategory,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { createTabGroup } from '@/contexts/saved-tabs/domain/entities/TabGroup'
import type { TabGroup } from '@/contexts/saved-tabs/domain/entities/TabGroup'

import {
  replaceTabGroupMemberships,
  retainDomainCollections,
} from './DomainCollectionRetentionPolicy'

const collection: TabGroup['collection'] = {
  createdAt: 1,
  definition: { domain: 'site.example', type: 'domain' },
  id: 'site',
  name: 'site.example',
  sortOrder: 0,
  updatedAt: 1,
}
const category: PersistenceV2CollectionCategory = {
  collectionId: 'site',
  createdAt: 1,
  id: 'docs',
  keywords: [],
  name: 'Docs',
  sortOrder: 0,
  updatedAt: 1,
}
const membership = {
  addedAt: 1,
  collectionId: 'site',
  sortOrder: 0,
  updatedAt: 1,
  urlId: 'url-1',
}

const cases: readonly {
  readonly categories: readonly PersistenceV2CollectionCategory[]
  readonly name: string
  readonly retained: boolean
  readonly settings: Partial<PersistenceV2Collection>
}[] = [
  { categories: [], name: '設定なし', retained: false, settings: {} },
  {
    categories: [category],
    name: '子カテゴリあり',
    retained: true,
    settings: {},
  },
  {
    categories: [],
    name: '親カテゴリに所属',
    retained: true,
    settings: { groupId: 'work' },
  },
  {
    categories: [],
    name: '未分類の位置が先頭',
    retained: true,
    settings: { uncategorizedCategoryPosition: 0 },
  },
]

describe('DomainCollectionRetentionPolicy', () => {
  it.each(cases)(
    'URL が0件のサイトを残すかは、どちらの入口でも同じ: $name',
    ({ categories, retained, settings }) => {
      const site = {
        ...collection,
        ...settings,
        definition: collection.definition,
      }
      const group = createTabGroup({
        collection: site,
        collectionCategories: categories,
        memberships: [membership],
      })

      expect(replaceTabGroupMemberships(group, [])).toEqual(
        retained ? [{ ...group, memberships: [] }] : [],
      )
      expect(
        retainDomainCollections(
          { categories, collections: [site], memberships: [] },
          new Set(['site']),
        ),
      ).toEqual(retained ? [site] : [])
    },
  )

  it('URL が残るサイト、今回の操作と無関係なサイト、プロジェクトは設定がなくても残す', () => {
    const withUrl = collection
    const unrelated = { ...collection, id: 'unrelated' }
    const project: PersistenceV2Collection = {
      ...collection,
      definition: {
        projectKeywords: {
          domainKeywords: [],
          titleKeywords: [],
          urlKeywords: [],
        },
        type: 'custom',
      },
      id: 'project',
    }
    const collections = [withUrl, unrelated, project]

    expect(
      retainDomainCollections(
        { categories: [], collections, memberships: [membership] },
        new Set(['site', 'project']),
      ),
    ).toEqual(collections)
  })
})
