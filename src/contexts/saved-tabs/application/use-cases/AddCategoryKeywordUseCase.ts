import type { SetCategoryKeywordsPort } from '@/contexts/saved-tabs/application/ports/SetCategoryKeywordsPort'
import type { TabGroupRepository } from '@/contexts/saved-tabs/domain/repositories/TabGroupRepository'

export type AddCategoryKeywordCommand = {
  readonly tabGroupId: string
  readonly categoryName: string
  readonly keyword: string
}

type AddCategoryKeywordUseCaseDeps = {
  readonly setCategoryKeywordsPort: SetCategoryKeywordsPort
  readonly tabGroupRepository: Pick<TabGroupRepository, 'findAll'>
}

export type AddCategoryKeywordUseCase = (
  command: AddCategoryKeywordCommand,
) => Promise<void>

/**
 * 子カテゴリのキーワードを1件だけ足す use-case (issue #1348)。
 *
 * 画面が持つ一覧は、改名の直後や別の画面での変更後に古くなる。一覧を
 * 受け取って置き換えると保存済みのキーワードが消えるため、足す1件だけを
 * 受け取り、同じ session で読んだ保存データに加える。
 */
export const createAddCategoryKeywordUseCase =
  (deps: AddCategoryKeywordUseCaseDeps): AddCategoryKeywordUseCase =>
  async ({ categoryName, keyword, tabGroupId }) => {
    const group = (await deps.tabGroupRepository.findAll()).find(
      ({ id }) => id === tabGroupId,
    )
    const categories = group?.collectionCategories ?? []
    const category = categories.find(({ name }) => name === categoryName)
    if (!category) {
      // 改名・削除された名前で保存すると、古い名前の子カテゴリができてしまう。
      throw new Error('Category target no longer exists')
    }
    if (
      new Set(categories.map(({ name }) => name)).size !== categories.length
    ) {
      // 名前だけでは保存先を決められず、同名のもう一方を失うおそれがある。
      throw new Error('Existing category conflicts with the editable view')
    }
    const normalized = keyword.toLowerCase()
    if (
      category.keywords.some((current) => current.toLowerCase() === normalized)
    ) {
      return
    }
    await deps.setCategoryKeywordsPort.setCategoryKeywords(
      tabGroupId,
      categoryName,
      [...category.keywords, keyword],
    )
  }
