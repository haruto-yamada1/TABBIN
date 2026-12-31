import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SavedTabsTabGroupDto as TabGroup } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDto'
import { createParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import type { ParentCategoryRepository } from '@/contexts/saved-tabs/domain/repositories/ParentCategoryRepository'
import { createTabGroup } from '@/contexts/saved-tabs/testing/createCurrentCollectionFixtures'

import { createReorderDomainsInCategoryUseCase } from './ReorderDomainsInCategoryUseCase'
import type { ReorderDomainsInCategoryUseCaseDeps } from './ReorderDomainsInCategoryUseCase'

const createInMemoryRepository = (
  initial: ReturnType<typeof createParentCategory>[] = [],
): ParentCategoryRepository => {
  let store: ReturnType<typeof createParentCategory>[] = [...initial]
  return {
    findAll: async () => store.map((category) => ({ ...category })),
    findById: async (id) =>
      store.find((category) => category.id === id) ?? null,
    removeByIds: async (ids) => {
      const idSet = new Set(ids)
      store = store.filter((category) => !idSet.has(category.id))
    },
    saveAll: async (categories) => {
      store = categories.map((category) => ({ ...category }))
    },
  }
}

const createDeps = (
  repo: ParentCategoryRepository,
): ReorderDomainsInCategoryUseCaseDeps => ({
  parentCategoryRepository: repo,
})

const buildTabGroup = (id: string, domain = `${id}.example.com`): TabGroup =>
  createTabGroup({ domain, id })

describe('createReorderDomainsInCategoryUseCase', () => {
  let repo: ParentCategoryRepository

  beforeEach(() => {
    repo = createInMemoryRepository([
      createParentCategory({
        collections: ['tab-1', 'tab-2', 'tab-3'].map((id, index) => ({
          id,
          domain: ['example.com', 'docs.com', 'extra.com'][index] ?? id,
        })),
        id: 'cat-docs',
        name: 'Docs',
      }),
    ])
  })

  it('新しい domainIds 順で categories.collections.map(({ id }) => id) を更新して saveAll する', async () => {
    const useCase = createReorderDomainsInCategoryUseCase(createDeps(repo))
    const saveAllSpy = vi.spyOn(repo, 'saveAll')
    const result = await useCase({
      categoryId: 'cat-docs',
      updatedDomains: [
        buildTabGroup('tab-3', 'extra.com'),
        buildTabGroup('tab-1', 'example.com'),
        buildTabGroup('tab-2', 'docs.com'),
      ],
    })
    const docs = result.find((c) => c.id === 'cat-docs')
    expect(docs?.collections.map(({ id }) => id)).toStrictEqual([
      'tab-3',
      'tab-1',
      'tab-2',
    ])
    expect(saveAllSpy).toHaveBeenCalledTimes(1)
  })

  it('updatedDomains が空でも、カテゴリの既存ドメインを外さない (#1267)', async () => {
    const useCase = createReorderDomainsInCategoryUseCase(createDeps(repo))
    const saveAllSpy = vi.spyOn(repo, 'saveAll')
    const result = await useCase({
      categoryId: 'cat-docs',
      updatedDomains: [],
    })
    const docs = result.find((c) => c.id === 'cat-docs')
    expect(docs?.collections.map(({ id }) => id)).toStrictEqual([
      'tab-1',
      'tab-2',
      'tab-3',
    ])
    expect(saveAllSpy).toHaveBeenCalledTimes(1)
  })

  it('domainNames 経由の表示エントリを domains へ昇格させる (Codex レビュー対応 / issue #525)', async () => {
    // 旧 `handleUpdateDomainsOrder` は `updatedDomains.map((d) => d.id)`
    // をそのまま保存していたため、 `domainNames` 経由でのみ表示されて
    // いたエントリも並び替え時に explicit な `domains` へ昇格していた。
    // 新実装も同じ挙動を保つ。渡されなかった既存ドメインは元の位置に残す
    // (#1267)。
    const useCase = createReorderDomainsInCategoryUseCase(createDeps(repo))
    const result = await useCase({
      categoryId: 'cat-docs',
      updatedDomains: [
        buildTabGroup('tab-extra', 'new.com'),
        buildTabGroup('tab-1', 'example.com'),
      ],
    })
    const docs = result.find((c) => c.id === 'cat-docs')
    expect(docs?.collections.map(({ id }) => id)).toStrictEqual([
      'tab-extra',
      'tab-2',
      'tab-3',
      'tab-1',
    ])
  })

  it('対象カテゴリが見つからない場合は no-op として現在値を返す', async () => {
    const useCase = createReorderDomainsInCategoryUseCase(createDeps(repo))
    const result = await useCase({
      categoryId: 'cat-missing',
      updatedDomains: [buildTabGroup('tab-1')],
    })
    const docs = result.find((c) => c.id === 'cat-docs')
    expect(docs?.collections.map(({ id }) => id)).toStrictEqual([
      'tab-1',
      'tab-2',
      'tab-3',
    ])
  })

  it('渡されなかったドメインを、ドメイン名も位置も変えずに残す (#1267)', async () => {
    const useCase = createReorderDomainsInCategoryUseCase(createDeps(repo))
    const result = await useCase({
      categoryId: 'cat-docs',
      updatedDomains: [
        buildTabGroup('tab-3', 'extra.com'),
        buildTabGroup('tab-1', 'example.com'),
      ],
    })
    const docs = result.find((c) => c.id === 'cat-docs')
    expect(docs?.collections.map(({ domain }) => domain)).toStrictEqual([
      'extra.com',
      'docs.com',
      'example.com',
    ])
  })
})
