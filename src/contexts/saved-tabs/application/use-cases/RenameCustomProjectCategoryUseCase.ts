import type { RenameCustomProjectCategoryCommand } from '@/contexts/saved-tabs/application/commands/RenameCustomProjectCategoryCommand'
import type { CustomProjectsCommandService } from '@/contexts/saved-tabs/application/ports/CustomProjectsCommandService'
import type { CustomProjectRepository } from '@/contexts/saved-tabs/domain/repositories/CustomProjectRepository'
import {
  createCategoryName,
  MAX_CATEGORY_NAME_LENGTH,
} from '@/contexts/saved-tabs/domain/value-objects/CategoryName'
import { createCustomProjectId } from '@/contexts/saved-tabs/domain/value-objects/CustomProjectId'

/** 利用者が別の名前を入れれば解決する、変更しなかった理由。 */
export type CategoryRenameRejection = 'duplicate' | 'tooLong'

/**
 * `RenameCustomProjectCategoryUseCase` が依存する port。
 */
export type RenameCustomProjectCategoryUseCaseDeps = {
  readonly customProjectRepository: Pick<CustomProjectRepository, 'findById'>
  readonly customProjectsCommandService: CustomProjectsCommandService
}

/**
 * `RenameCustomProjectCategoryUseCase` の関数型。
 *
 * 長すぎる名前と、同じプロジェクト内で重複する名前は保存せず、理由を返す。
 */
export type RenameCustomProjectCategoryUseCase = (
  command: RenameCustomProjectCategoryCommand,
) => Promise<CategoryRenameRejection | undefined>

/**
 * `RenameCustomProjectCategoryUseCase` を生成する (issue #539)。
 *
 * 旧 `useProjectManagement.handleRenameCategory` 内の
 * `customProjectsCommandService.renameCategoryInProject(...)` 直叩きを
 * application use-case へ移設したもの。名前を検査してから、`categories` /
 * `categoryOrder` / `urlMetadata.category` を port 実装側で
 * 一括 rename する。変更元のカテゴリがなければ何もしない。
 *
 * @example
 * ```ts
 * const renameCustomProjectCategory = createRenameCustomProjectCategoryUseCase({
 *   customProjectRepository,
 *   customProjectsCommandService,
 * })
 * await renameCustomProjectCategory({
 *   newCategoryName: 'Later',
 *   oldCategoryName: 'Inbox',
 *   projectId: 'project-1',
 * })
 * ```
 */
export const createRenameCustomProjectCategoryUseCase = (
  deps: RenameCustomProjectCategoryUseCaseDeps,
): RenameCustomProjectCategoryUseCase => {
  return async (command) => {
    if (command.newCategoryName.trim().length > MAX_CATEGORY_NAME_LENGTH) {
      return 'tooLong'
    }
    const newName = createCategoryName(command.newCategoryName)
    const project = await deps.customProjectRepository.findById(
      createCustomProjectId(command.projectId),
    )
    const categories = project?.collectionCategories ?? []
    const target = categories.find(
      ({ name }) => name === command.oldCategoryName,
    )
    if (!target) {
      return undefined
    }
    if (
      categories.some(({ id, name }) => id !== target.id && name === newName)
    ) {
      return 'duplicate'
    }
    await deps.customProjectsCommandService.renameCategoryInProject(
      command.projectId,
      command.oldCategoryName,
      newName,
    )
    return undefined
  }
}
