import { describe, expect, it, vi } from 'vitest'

import type { TabGroupRepository } from '@/contexts/saved-tabs/domain/repositories/TabGroupRepository'
import { createTabGroup } from '@/contexts/saved-tabs/testing/createCurrentCollectionFixtures'

import type { ReorderTabGroupsUseCaseDeps } from './ReorderTabGroupsUseCase'
import { createReorderTabGroupsUseCase } from './ReorderTabGroupsUseCase'

type TabGroup = ReturnType<typeof createTabGroup>

type Repositories = ReorderTabGroupsUseCaseDeps & {
  tabGroups: ReturnType<typeof createTabGroup>[]
  saveAllSpy: ReturnType<typeof vi.fn>
}

const createInMemoryRepositories = (
  initial: {
    tabGroups?: ReturnType<typeof createTabGroup>[]
  } = {},
): Repositories => {
  const tabGroups: ReturnType<typeof createTabGroup>[] = [
    ...(initial.tabGroups ?? []),
  ]
  const saveAllSpy = vi.fn(
    async (groups: readonly ReturnType<typeof createTabGroup>[]) => {
      tabGroups.splice(0, tabGroups.length, ...groups)
    },
  )
  const tabGroupRepository: TabGroupRepository = {
    findAll: async () => [...tabGroups],

    findById: async (id) => tabGroups.find((group) => group.id === id) ?? null,
    findRawDomainById: vi.fn(async () => null),
    findRawTabGroupById: vi.fn(async () => null),

    removeByIds: async () => undefined,
    saveAll: saveAllSpy,
  }
  return {
    saveAllSpy,
    tabGroupRepository,
    tabGroups,
  }
}

describe('ReorderTabGroupsUseCase', () => {
  it('指定された順序で TabGroup を repository へ保存する', async () => {
    const first = createTabGroup({
      domain: 'first.com',
      id: 'group-1',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const second = createTabGroup({
      domain: 'second.com',
      id: 'group-2',
      memberships: ['url-2'].map((urlId) => ({ urlId })),
    })
    const third = createTabGroup({
      domain: 'third.com',
      id: 'group-3',
      memberships: ['url-3'].map((urlId) => ({ urlId })),
    })
    const repositories = createInMemoryRepositories({
      tabGroups: [first, second, third],
    })
    const useCase = createReorderTabGroupsUseCase(repositories)

    await useCase({
      tabGroupIds: ['group-3', 'group-1', 'group-2'],
    })

    expect(repositories.saveAllSpy).toHaveBeenCalledTimes(1)
    expect(repositories.saveAllSpy).toHaveBeenCalledWith([
      third,
      { ...first, collection: { ...first.collection, sortOrder: 1 } },
      { ...second, collection: { ...second.collection, sortOrder: 2 } },
    ])
    expect(repositories.tabGroups.map((group) => group.id)).toStrictEqual([
      'group-3',
      'group-1',
      'group-2',
    ])
  })

  it('渡されなかった TabGroup は内容も位置も残し、保存済みの一覧にない ID は追加しない', async () => {
    const [first, hidden, third] = ['first', 'hidden', 'third'].map(
      (name, sortOrder) => {
        const group = createTabGroup({
          domain: `${name}.com`,
          id: name,
          memberships: [{ urlId: `${name}-url` }],
        })
        return { ...group, collection: { ...group.collection, sortOrder } }
      },
    ) as [TabGroup, TabGroup, TabGroup]
    const repositories = createInMemoryRepositories({
      tabGroups: [first, hidden, third],
    })
    const useCase = createReorderTabGroupsUseCase(repositories)

    await useCase({ tabGroupIds: ['third', 'deleted-elsewhere', 'first'] })

    expect(repositories.tabGroups).toStrictEqual([
      { ...third, collection: { ...third.collection, sortOrder: 0 } },
      hidden,
      { ...first, collection: { ...first.collection, sortOrder: 2 } },
    ])
  })

  it('空の並び順を渡されても、保存済みの TabGroup を削除しない', async () => {
    const group = createTabGroup({
      domain: 'a.com',
      id: 'group-1',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const repositories = createInMemoryRepositories({ tabGroups: [group] })
    const useCase = createReorderTabGroupsUseCase(repositories)

    await useCase({ tabGroupIds: [] })

    expect(repositories.tabGroups).toStrictEqual([group])
  })

  it('URL が空の TabGroup も残したまま並べ替える', async () => {
    const [empty, other] = ['group-empty', 'group-other'].map((id) =>
      createTabGroup({ domain: `${id}.com`, id }),
    ) as [TabGroup, TabGroup]
    const repositories = createInMemoryRepositories({
      tabGroups: [empty, other],
    })
    const useCase = createReorderTabGroupsUseCase(repositories)

    await useCase({ tabGroupIds: ['group-other', 'group-empty'] })

    expect(
      repositories.tabGroups.map(({ id, memberships }) => ({
        id,
        memberships,
      })),
    ).toStrictEqual([
      { id: 'group-other', memberships: [] },
      { id: 'group-empty', memberships: [] },
    ])
  })
})
