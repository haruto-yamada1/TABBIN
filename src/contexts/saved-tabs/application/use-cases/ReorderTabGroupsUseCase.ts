import type { ReorderTabGroupsCommand } from '@/contexts/saved-tabs/application/commands/ReorderTabGroupsCommand'
import type { TabGroupRepository } from '@/contexts/saved-tabs/domain/repositories/TabGroupRepository'
import { mergeVisibleOrder } from '@/contexts/saved-tabs/domain/services/VisibleOrderMerger'

/**
 * `ReorderTabGroupsUseCase` が依存する repository 群。
 *
 * テスト時は in-memory mock を注入する。`chrome.storage.local` への
 * 依存を排除した unit test を書けるように、interface のみを公開する。
 */
export type ReorderTabGroupsUseCaseDeps = {
  readonly tabGroupRepository: TabGroupRepository
}

/**
 * `ReorderTabGroupsUseCase` の関数型。
 *
 * presentation / controller hook 側は `use-case` を直接 import せず、
 * composition 層で生成した関数を受け取って呼び出す形を推奨。
 */
export type ReorderTabGroupsUseCase = (
  command: ReorderTabGroupsCommand,
) => Promise<void>

/**
 * `ReorderTabGroupsUseCase` を生成する。
 *
 * 責務:
 * 1. 保存済みの全 `TabGroup` を読み直し、渡された ID の順番だけを反映する。
 *    渡されなかった `TabGroup` は内容も位置も残し、保存済みの一覧にない ID は
 *    無視する。
 * 2. 並び順を振り直した全件を `TabGroupRepository.saveAll` で書き戻す。
 *
 * `saveAll` は一覧にないドメインを削除するため、画面から受け取った一覧を
 * そのまま渡してはならない (#1267)。
 */
export const createReorderTabGroupsUseCase = (
  deps: ReorderTabGroupsUseCaseDeps,
): ReorderTabGroupsUseCase => {
  return async ({ tabGroupIds }) => {
    const tabGroups = await deps.tabGroupRepository.findAll()
    await deps.tabGroupRepository.saveAll(
      mergeVisibleOrder(tabGroups, tabGroupIds).map((group, sortOrder) => ({
        ...group,
        collection: { ...group.collection, sortOrder },
      })),
    )
  }
}
