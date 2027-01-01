import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/createSavedTabsUseCases'

import { handleSaveKeyword } from './category-keywords'

const createMockUseCases = (): SavedTabsUseCases => {
  const addCategoryKeyword = vi.fn().mockResolvedValue(undefined)
  return {
    addCategoryKeyword,
  } as unknown as SavedTabsUseCases
}

describe('handleSaveKeyword関数', () => {
  let useCases: SavedTabsUseCases

  beforeEach(() => {
    useCases = createMockUseCases()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('カテゴリキーワードを保存して成功ログを出力する', async () => {
    await expect(
      handleSaveKeyword(useCases, 'group-1', 'Docs', 'guide'),
    ).resolves.toBeUndefined()

    expect(useCases.addCategoryKeyword).toHaveBeenCalledWith({
      tabGroupId: 'group-1',
      categoryName: 'Docs',
      keyword: 'guide',
    })
    expect(console.log).toHaveBeenCalledWith(
      'カテゴリキーワードを保存しました:',
      {
        categoryName: 'Docs',
        groupId: 'group-1',
        keyword: 'guide',
      },
    )
  })

  it('ストレージエラーをログ出力し、呼び出し元へ伝える', async () => {
    const error = new Error('save failed')
    vi.mocked(useCases.addCategoryKeyword).mockRejectedValueOnce(error)

    await expect(
      handleSaveKeyword(useCases, 'group-1', 'Docs', 'guide'),
    ).rejects.toBe(error)

    expect(console.error).toHaveBeenCalledWith(
      'カテゴリキーワード保存エラー:',
      error,
    )
  })
})
