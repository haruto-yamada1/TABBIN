import { describe, expect, it, vi } from 'vitest'

import {
  toSavedTabsCustomProjectDto,
  toSavedTabsParentCategoryDto,
  toSavedTabsTabGroupDto,
  toSavedTabsUrlRecordDto,
} from '@/contexts/saved-tabs/application/mappers/SavedTabsPresentationMapper'
import { createParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import { createUrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import type { CustomProjectRepository } from '@/contexts/saved-tabs/domain/repositories/CustomProjectRepository'
import type { ParentCategoryRepository } from '@/contexts/saved-tabs/domain/repositories/ParentCategoryRepository'
import type { TabGroupRepository } from '@/contexts/saved-tabs/domain/repositories/TabGroupRepository'
import type { UrlRecordRepository } from '@/contexts/saved-tabs/domain/repositories/UrlRecordRepository'
import { createCustomProjectId } from '@/contexts/saved-tabs/domain/value-objects/CustomProjectId'
import {
  createCustomProject,
  createTabGroup,
} from '@/contexts/saved-tabs/testing/createCurrentCollectionFixtures'

import type { RestoreOpenedUrlsSnapshotUseCaseDeps } from './RestoreOpenedUrlsSnapshotUseCase'
import { createRestoreOpenedUrlsSnapshotUseCase } from './RestoreOpenedUrlsSnapshotUseCase'

type Repositories = RestoreOpenedUrlsSnapshotUseCaseDeps & {
  tabGroups: ReturnType<typeof createTabGroup>[]
  urlRecords: ReturnType<typeof createUrlRecord>[]
  customProjects: ReturnType<typeof createCustomProject>[]
  customProjectOrder: ReturnType<typeof createCustomProjectId>[]
  parentCategories: ReturnType<typeof createParentCategory>[]
}

const createInMemoryRepositories = (
  initial: {
    tabGroups?: ReturnType<typeof createTabGroup>[]
    urlRecords?: ReturnType<typeof createUrlRecord>[]
    customProjects?: ReturnType<typeof createCustomProject>[]
    customProjectOrder?: ReturnType<typeof createCustomProjectId>[]
    parentCategories?: ReturnType<typeof createParentCategory>[]
  } = {},
): Repositories => {
  const tabGroups: ReturnType<typeof createTabGroup>[] = [
    ...(initial.tabGroups ?? []),
  ]
  const urlRecords: ReturnType<typeof createUrlRecord>[] = [
    ...(initial.urlRecords ?? []),
  ]
  const customProjects: ReturnType<typeof createCustomProject>[] = [
    ...(initial.customProjects ?? []),
  ]
  const customProjectOrder: ReturnType<typeof createCustomProjectId>[] = [
    ...(initial.customProjectOrder ?? []),
  ]
  const parentCategories: ReturnType<typeof createParentCategory>[] = [
    ...(initial.parentCategories ?? []),
  ]
  const tabGroupRepository: TabGroupRepository = {
    findAll: async () => [...tabGroups],

    findById: async (id) => tabGroups.find((group) => group.id === id) ?? null,
    findRawDomainById: vi.fn(async () => null),
    findRawTabGroupById: vi.fn(async () => null),

    removeByIds: async (ids) => {
      const idSet = new Set(ids.map((id) => id))
      const next = tabGroups.filter((group) => !idSet.has(group.id))
      tabGroups.splice(0, tabGroups.length, ...next)
    },

    saveAll: async (groups) => {
      tabGroups.splice(0, tabGroups.length, ...groups)
    },
  }
  const urlRecordRepository: UrlRecordRepository = {
    findAll: async () => [...urlRecords],

    findById: async (id) =>
      urlRecords.find((record) => record.id === id) ?? null,

    removeByIds: async (ids) => {
      const idSet = new Set(ids.map((id) => id))
      const next = urlRecords.filter((record) => !idSet.has(record.id))
      urlRecords.splice(0, urlRecords.length, ...next)
    },

    saveAll: async (records) => {
      urlRecords.splice(0, urlRecords.length, ...records)
    },
  }
  const customProjectRepository: CustomProjectRepository = {
    findAll: async () => [...customProjects],

    findById: async (id) =>
      customProjects.find((project) => project.id === id) ?? null,

    removeByIds: async (ids) => {
      const idSet = new Set(ids.map((id) => id))
      const next = customProjects.filter((project) => !idSet.has(project.id))
      customProjects.splice(0, customProjects.length, ...next)
    },

    saveAll: async (projects) => {
      customProjects.splice(0, customProjects.length, ...projects)
    },

    findOrder: async () => [...customProjectOrder],

    saveOrder: async (order) => {
      customProjectOrder.splice(0, customProjectOrder.length, ...order)
    },
  }
  const parentCategoryRepository: ParentCategoryRepository = {
    findAll: async () => [...parentCategories],

    findById: async (id) =>
      parentCategories.find((category) => category.id === id) ?? null,

    removeByIds: async (ids) => {
      const idSet = new Set(ids.map((id) => id))
      const next = parentCategories.filter(
        (category) => !idSet.has(category.id),
      )
      parentCategories.splice(0, parentCategories.length, ...next)
    },

    saveAll: async (categories) => {
      parentCategories.splice(0, parentCategories.length, ...categories)
    },
  }
  return {
    customProjectOrder,
    customProjectRepository,
    customProjects,
    parentCategories,
    parentCategoryRepository,
    tabGroupRepository,
    tabGroups,
    urlRecordRepository,
    urlRecords,
  }
}

describe('RestoreOpenedUrlsSnapshotUseCase', () => {
  it('snapshot の savedTabs / urlRecords / customProjects / parentCategories を復元する', async () => {
    const target = createTabGroup({
      domain: 'example.com',
      id: 'group-1',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const url = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const project = createCustomProject({
      categories: ['research'],
      createdAt: 1,
      id: 'project-1',
      name: 'Project',
      updatedAt: 1,
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const category = createParentCategory({
      collections: ['group-1'].map((id, index) => ({
        id,
        domain: ['example.com'][index] ?? id,
      })),
      id: 'cat-1',
      name: 'Docs',
    })
    const repos = createInMemoryRepositories()
    const useCase = createRestoreOpenedUrlsSnapshotUseCase(repos)

    const result = await useCase({
      snapshot: {
        customProjects: [toSavedTabsCustomProjectDto(project)],
        parentCategories: [toSavedTabsParentCategoryDto(category)],
        savedTabs: [toSavedTabsTabGroupDto(target)],
        urlRecords: [toSavedTabsUrlRecordDto(url)],
      },
    })

    expect(result.restoredTabGroups).toStrictEqual([
      toSavedTabsTabGroupDto(target),
    ])
    expect(result.restoredUrlRecords).toStrictEqual([
      toSavedTabsUrlRecordDto(url),
    ])
    expect(result.restoredCustomProjects).toStrictEqual([
      toSavedTabsCustomProjectDto(project),
    ])
    expect(result.restoredParentCategories).toStrictEqual([
      toSavedTabsParentCategoryDto(category),
    ])
    expect(repos.tabGroups).toStrictEqual([target])
    expect(repos.urlRecords).toStrictEqual([url])
    expect(repos.customProjects).toStrictEqual([project])
    expect(repos.parentCategories).toStrictEqual([category])
  })

  it('既存データに snapshot と同じ ID が無ければマージ追加する', async () => {
    const existing = createTabGroup({
      domain: 'other.com',
      id: 'group-existing',
      memberships: [].map((urlId) => ({ urlId })),
    })
    const restored = createTabGroup({
      domain: 'example.com',
      id: 'group-restored',
      memberships: [].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({ tabGroups: [existing] })
    const useCase = createRestoreOpenedUrlsSnapshotUseCase(repos)

    const result = await useCase({
      snapshot: { savedTabs: [toSavedTabsTabGroupDto(restored)] },
    })

    // 画面用の配列は全件、件数は今回の復元対象だけ。
    expect(result.restoredTabGroups).toHaveLength(2)
    expect(result.restoredTabGroupCount).toBe(1)
    expect(repos.tabGroups.map((group) => group.id)).toStrictEqual([
      existing.id,
      restored.id,
    ])
  })

  it('既存データに snapshot と同じ ID があれば、いまの内容を残す (#1273)', async () => {
    const existing = createTabGroup({
      domain: 'old.example.com',
      id: 'group-1',
      memberships: [].map((urlId) => ({ urlId })),
    })
    const restored = createTabGroup({
      domain: 'new.example.com',
      id: 'group-1',
      memberships: [].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({ tabGroups: [existing] })
    const useCase = createRestoreOpenedUrlsSnapshotUseCase(repos)

    await useCase({
      snapshot: { savedTabs: [toSavedTabsTabGroupDto(restored)] },
    })

    expect(repos.tabGroups).toStrictEqual([existing])
  })

  it('既存 urlRecords / customProjects に snapshot と重複 ID があれば、いまの内容を残す (#1273)', async () => {
    const existingUrl = createUrlRecord({
      id: 'url-existing',
      savedAt: 1,
      title: 'EX',
      url: 'https://example.com/existing',
    })
    const restoredUrl = createUrlRecord({
      id: 'url-existing',
      savedAt: 2,
      title: 'NEW',
      url: 'https://example.com/new',
    })
    const existingProject = createCustomProject({
      categories: ['a'],
      createdAt: 1,
      id: 'project-existing',
      name: 'Old',
      updatedAt: 1,
      memberships: ['url-existing'].map((urlId) => ({ urlId })),
    })
    const restoredProject = createCustomProject({
      categories: ['b'],
      createdAt: 2,
      id: 'project-existing',
      name: 'New',
      updatedAt: 2,
      memberships: ['url-existing'].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({
      customProjects: [existingProject],
      urlRecords: [existingUrl],
    })
    const useCase = createRestoreOpenedUrlsSnapshotUseCase(repos)

    await useCase({
      snapshot: {
        customProjects: [toSavedTabsCustomProjectDto(restoredProject)],
        urlRecords: [toSavedTabsUrlRecordDto(restoredUrl)],
      },
    })

    expect(repos.urlRecords).toStrictEqual([existingUrl])
    expect(repos.customProjects).toStrictEqual([existingProject])
  })

  it('snapshot が空のときは何もせず DTO にも空配列を返す', async () => {
    const repos = createInMemoryRepositories()
    const useCase = createRestoreOpenedUrlsSnapshotUseCase(repos)

    const result = await useCase({ snapshot: {} })

    expect(result.restoredTabGroupCount).toBe(0)
    expect(result.restoredTabGroups).toStrictEqual([])
    expect(result.restoredUrlRecords).toStrictEqual([])
    expect(result.restoredCustomProjects).toStrictEqual([])
    expect(result.restoredParentCategories).toStrictEqual([])
    expect(result.restoredCustomProjectOrder).toBeUndefined()
    expect(repos.tabGroups).toStrictEqual([])
    expect(repos.customProjectOrder).toStrictEqual([])
  })

  it('customProjectOrder はいまの順序を保ち、無いプロジェクトだけを末尾へ足す (#1273)', async () => {
    const repos = createInMemoryRepositories({
      customProjectOrder: [
        createCustomProjectId('project-old'),
        createCustomProjectId('project-stale'),
      ],
    })
    const useCase = createRestoreOpenedUrlsSnapshotUseCase(repos)

    const result = await useCase({
      snapshot: {
        customProjectOrder: ['project-new', 'project-old', 'project-new', ''],
      },
    })

    const expected = ['project-old', 'project-stale', 'project-new']
    expect(result.restoredCustomProjectOrder).toStrictEqual(expected)
    expect(repos.customProjectOrder).toStrictEqual(expected)
  })

  it('snapshot に customProjectOrder が無いとき repository には書き戻さない', async () => {
    const initial = [createCustomProjectId('project-keep')]
    const repos = createInMemoryRepositories({ customProjectOrder: initial })
    const useCase = createRestoreOpenedUrlsSnapshotUseCase(repos)

    const result = await useCase({ snapshot: {} })

    expect(result.restoredCustomProjectOrder).toBeUndefined()
    expect(repos.customProjectOrder).toStrictEqual(initial)
  })

  it('空membershipのcurrent snapshotをentityとして復元する', async () => {
    const repos = createInMemoryRepositories()
    const useCase = createRestoreOpenedUrlsSnapshotUseCase(repos)

    const result = await useCase({
      snapshot: {
        savedTabs: [
          createTabGroup({
            domain: 'legacy-tabs.com',
            id: 'group-legacy',
          }),
        ],
        customProjects: [
          createCustomProject({
            id: 'project-legacy',
            name: 'Legacy Project',
            categories: [],
            createdAt: 1,
            updatedAt: 1,
          }),
        ],
      },
    })

    expect(result.restoredTabGroups).toHaveLength(1)
    expect(result.restoredCustomProjects).toHaveLength(1)
    expect(repos.tabGroups).toHaveLength(1)
    expect(repos.tabGroups[0]).toMatchObject({
      id: 'group-legacy',
      memberships: [],
    })
    expect(repos.customProjects).toHaveLength(1)
    expect(repos.customProjects[0]).toMatchObject({
      id: 'project-legacy',
      name: 'Legacy Project',
      memberships: [],
    })
  })
})
