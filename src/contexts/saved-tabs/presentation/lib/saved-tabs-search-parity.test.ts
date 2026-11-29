import { describe, expect, it } from 'vitest'

import {
  buildPresentationCategoryLookup,
  organizeTabGroupsWithCategories,
} from '@/contexts/saved-tabs/application/services/SavedTabsCategorizationService'
import { createTabGroup } from '@/contexts/saved-tabs/testing/createCurrentCollectionFixtures'

import { createCustomProjectSearch } from './custom-project-search'

const collectionName = '開発資料'
const domain = 'reference.example'
const urls = [
  {
    category: '後で読む',
    id: 'guide',
    savedAt: 1,
    title: '日本語 React Guide',
    url: 'https://reference.example/docs?topic=C%2B%2B#intro',
  },
  {
    id: 'exact',
    savedAt: 2,
    title: 'React',
    url: 'https://reference.example/react',
  },
  {
    id: 'copy',
    savedAt: 3,
    title: 'React notes',
    url: 'https://reference.example/react',
  },
  {
    id: 'other',
    savedAt: 4,
    title: 'Separate article',
    url: 'https://reference.example/other',
  },
]

const group = {
  ...createTabGroup({ domain, id: 'group' }),
  resolvedUrls: urls.map(({ category, ...url }) => ({
    ...url,
    ...(category ? { subCategory: category } : {}),
  })),
}
const lookup = buildPresentationCategoryLookup([
  {
    id: 'parent',
    name: collectionName,
    collections: [{ domain, id: group.id }],
  },
])
const project = {
  id: 'project',
  name: collectionName,
  categories: ['後で読む'],
  createdAt: 1,
  updatedAt: 1,
  urls,
}
const searchCustom = createCustomProjectSearch(
  [project],
  async () => new Map([[project.id, urls]]),
)

describe('Saved Tabs search in Domain and Custom', () => {
  it.each([
    { query: '  rEaCt ', ids: ['guide', 'exact', 'copy'] },
    { query: '日本語', ids: ['guide'] },
    { query: '後で読む', ids: ['guide'] },
    { query: '?topic=c%2b%2b#', ids: ['guide'] },
    { query: 'react guide', ids: ['guide'] },
    { query: 'guide react', ids: [] },
    { query: 'recat', ids: [] },
    { query: '#', ids: ['guide'] },
    { query: 'reference.example', ids: ['guide', 'exact', 'copy', 'other'] },
    { query: '発資', ids: ['guide', 'exact', 'copy', 'other'] },
    { query: '  ', ids: ['guide', 'exact', 'copy', 'other'] },
  ])('returns $ids for "$query" in display order', async ({ query, ids }) => {
    const { categorized } = organizeTabGroupsWithCategories({
      categoryLookup: lookup,
      enableCategories: true,
      searchQuery: query,
      tabGroupsWithUrls: [group],
    })
    const customProjects = await searchCustom(query)

    expect(
      categorized.parent?.[0]?.resolvedUrls?.map(({ id }) => id) ?? [],
    ).toEqual(ids)
    expect(customProjects[0]?.urls?.map(({ id }) => id) ?? []).toEqual(ids)
  })
})
