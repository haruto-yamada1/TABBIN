import { describe, expect, it, vi } from 'vitest'

import { createTabGroup } from '@/contexts/saved-tabs/testing/createCurrentCollectionFixtures'

import { createAddCategoryKeywordUseCase } from './AddCategoryKeywordUseCase'

const setup = (subCategories = ['Docs', 'Other']) => {
  const setCategoryKeywords = vi.fn(async () => {})
  const group = createTabGroup({
    categoryKeywords: [{ categoryName: 'Docs', keywords: ['Alpha', 'beta'] }],
    id: 'site',
    subCategories,
  })
  const addCategoryKeyword = createAddCategoryKeywordUseCase({
    setCategoryKeywordsPort: { setCategoryKeywords },
    tabGroupRepository: { findAll: async () => [group] },
  })
  return { addCategoryKeyword, setCategoryKeywords }
}

describe('AddCategoryKeywordUseCase', () => {
  it('保存済みのキーワードを残して末尾に足す', async () => {
    const { addCategoryKeyword, setCategoryKeywords } = setup()

    await addCategoryKeyword({
      categoryName: 'Docs',
      keyword: 'gamma',
      tabGroupId: 'site',
    })

    expect(setCategoryKeywords).toHaveBeenCalledExactlyOnceWith(
      'site',
      'Docs',
      ['Alpha', 'beta', 'gamma'],
    )
  })

  it('大文字・小文字だけが違うキーワードは重ねて保存しない', async () => {
    const { addCategoryKeyword, setCategoryKeywords } = setup()

    await addCategoryKeyword({
      categoryName: 'Docs',
      keyword: 'ALPHA',
      tabGroupId: 'site',
    })

    expect(setCategoryKeywords).not.toHaveBeenCalled()
  })

  it.each([
    ['サイトが無い', { categoryName: 'Docs', tabGroupId: 'missing' }],
    ['子カテゴリが無い', { categoryName: 'Renamed', tabGroupId: 'site' }],
  ])('%s場合は、何も作らずに失敗する', async (_name, target) => {
    const { addCategoryKeyword, setCategoryKeywords } = setup()

    await expect(
      addCategoryKeyword({ ...target, keyword: 'gamma' }),
    ).rejects.toThrow('Category target no longer exists')

    expect(setCategoryKeywords).not.toHaveBeenCalled()
  })

  it('同じ名前の子カテゴリが複数ある場合は、片方を失わないよう保存しない', async () => {
    const { addCategoryKeyword, setCategoryKeywords } = setup(['Docs', 'Docs'])

    await expect(
      addCategoryKeyword({
        categoryName: 'Docs',
        keyword: 'gamma',
        tabGroupId: 'site',
      }),
    ).rejects.toThrow('Existing category conflicts')

    expect(setCategoryKeywords).not.toHaveBeenCalled()
  })
})
