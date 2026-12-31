import type { ReorderDomainsInCategoryCommand } from '@/contexts/saved-tabs/application/commands/ReorderDomainsInCategoryCommand'
import type { SavedTabsParentCategoryDto } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDto'
import { toSavedTabsParentCategoryDto } from '@/contexts/saved-tabs/application/mappers/SavedTabsPresentationMapper'
import { tabGroupDomainName } from '@/contexts/saved-tabs/domain/entities/TabGroup'
import type { ParentCategoryRepository } from '@/contexts/saved-tabs/domain/repositories/ParentCategoryRepository'
import { reorderDomainsInCategory } from '@/contexts/saved-tabs/domain/services/CategoryDomainOrderingService'
import { mergeVisibleOrder } from '@/contexts/saved-tabs/domain/services/VisibleOrderMerger'
import {
  createDomainName,
  normalizeDomainString,
} from '@/contexts/saved-tabs/domain/value-objects/DomainName'
import { createTabGroupId } from '@/contexts/saved-tabs/domain/value-objects/TabGroupId'

/**
 * `ReorderDomainsInCategoryUseCase` が依存する repository 群。
 */
export type ReorderDomainsInCategoryUseCaseDeps = {
  readonly parentCategoryRepository: ParentCategoryRepository
}

/**
 * `ReorderDomainsInCategoryUseCase` の関数型。
 *
 * 成功時は更新後の application DTO を返す。`categoryId` が
 * `categories` 中に存在しない場合は no-op として現在値を返す（旧
 * `useCategoryManagement.handleUpdateDomainsOrder` の挙動と一致）。
 */
export type ReorderDomainsInCategoryUseCase = (
  command: ReorderDomainsInCategoryCommand,
) => Promise<readonly SavedTabsParentCategoryDto[]>

/**
 * `ReorderDomainsInCategoryUseCase` を生成する。
 *
 * 責務 (issue #525):
 * 1. UI 側の `TabGroup[]` の順番を、保存済みの対象カテゴリの並びに反映する。
 *    検索中や別の画面での保存後は一部のドメインしか渡されないため、
 *    渡されなかったドメインも元の位置に残す (#1267)。
 * 2. domain `CategoryDomainOrderingService.reorderDomainsInCategory` で
 *    対象カテゴリの `domains` 順序を組み替える。
 * 3. `parentCategoryRepository.saveAll` で全カテゴリを書き戻す。
 * 4. 更新後のカテゴリを application DTO に変換して返す。
 *
 * 旧
 * `src/contexts/saved-tabs/presentation/hooks/useCategoryManagement.ts`
 * の `handleUpdateDomainsOrder` 内の
 * - 対象カテゴリ検索
 * - `domains` の組み替え
 * - `reorderParentCategoriesUseCase` 直叩き
 *
 * を 1 つの application use-case に統合する。
 */
export const createReorderDomainsInCategoryUseCase = (
  deps: ReorderDomainsInCategoryUseCaseDeps,
): ReorderDomainsInCategoryUseCase => {
  return async (command) => {
    const allCategories = await deps.parentCategoryRepository.findAll()
    const currentCollections =
      allCategories.find(({ id }) => id === command.categoryId)?.collections ??
      []
    const currentIds = new Set<string>(currentCollections.map(({ id }) => id))
    // ドメイン名だけでこのカテゴリに表示されていた項目は、従来どおり
    // 並び替えの確定時に明示的な所属へ加える (issue #525)。
    const newCollections = command.updatedDomains
      .filter(({ id }) => !currentIds.has(id))
      .map((group) => ({
        domain: createDomainName(
          normalizeDomainString(tabGroupDomainName(group)),
        ),
        id: createTabGroupId(group.id),
      }))
    const collections = mergeVisibleOrder(
      [...currentCollections, ...newCollections],
      command.updatedDomains.map(({ id }) => id),
    )
    const { updatedCategories } = reorderDomainsInCategory({
      categories: allCategories,
      categoryId: command.categoryId,
      collections,
    })
    await deps.parentCategoryRepository.saveAll(updatedCategories)
    return updatedCategories.map(toSavedTabsParentCategoryDto)
  }
}
