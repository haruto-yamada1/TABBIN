import { expect, it, vi } from 'vitest'

import { createGetProjectSearchUrlsUseCase } from '@/contexts/saved-tabs/application/use-cases/GetProjectUrlsUseCase'
import { createUrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import { createCustomProjectSearch } from '@/contexts/saved-tabs/presentation/lib/custom-project-search'
import { toCustomProjectFromViewModel } from '@/contexts/saved-tabs/presentation/mappers/SavedTabsCompatibilityViewModelMapper'
import type { SavedTabsCustomProjectDto as CustomProject } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

it('matches the assigned category on URL-only compatibility projects', async () => {
  const urls = [
    { id: 'first', url: 'https://example.com/a', title: 'First', savedAt: 1 },
    {
      id: 'second',
      url: 'https://example.com/b',
      title: 'Second',
      savedAt: 1,
    },
  ]
  const project: CustomProject = {
    id: 'archive',
    name: 'Archive',
    categories: [],
    categoryOrder: ['Later'],
    createdAt: 1,
    updatedAt: 1,
    urls: urls.map((url) =>
      url.id === 'second' ? { ...url, category: 'Later' } : url,
    ),
  }
  const read = createGetProjectSearchUrlsUseCase({
    findAll: async () => urls.map(createUrlRecord),
    findById: vi.fn(),
    removeByIds: vi.fn(),
    saveAll: vi.fn(),
  })
  const search = createCustomProjectSearch([project], async (projects) =>
    read(projects.map(toCustomProjectFromViewModel)),
  )

  expect(await search('later')).toEqual([
    {
      ...project,
      urls: [{ ...urls[1], category: 'Later' }],
    },
  ])
})
