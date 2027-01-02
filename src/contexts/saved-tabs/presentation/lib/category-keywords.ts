import type { SavedTabsCategoryCapability } from '@/contexts/saved-tabs/application/SavedTabsUseCases'

/**
 * 足したキーワード1件の保存を処理する関数。
 *
 * `@/lib/storage/tabs.setCategoryKeywords` 直叩きを置換し、
 * use-case 経由で副作用を委譲する（issue #501）。画面の一覧は古いことが
 * あるため、一覧ではなく足した1件だけを渡す（issue #1348）。
 *
 * @param useCases - SavedTabs の use-case バンドル
 * @param groupId - 対象 TabGroup ID
 * @param categoryName - カテゴリ名
 * @param keyword - 足すキーワード
 * @throws {unknown} 保存できなかった場合。呼び出し元が画面の表示を戻して知らせる
 */
export const handleSaveKeyword = async (
  useCases: Pick<SavedTabsCategoryCapability, 'addCategoryKeyword'>,
  groupId: string,
  categoryName: string,
  keyword: string,
) => {
  try {
    await useCases.addCategoryKeyword({
      tabGroupId: groupId,
      categoryName,
      keyword,
    })
    console.log('カテゴリキーワードを保存しました:', {
      categoryName,
      groupId,
      keyword,
    })
  } catch (error) {
    console.error('カテゴリキーワード保存エラー:', error)
    throw error
  }
}
