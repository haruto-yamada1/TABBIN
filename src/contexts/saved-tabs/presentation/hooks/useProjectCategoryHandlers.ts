import { useCallback } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { toast } from 'sonner'

import { mergeVisibleOrder } from '@/contexts/saved-tabs/application/mappers/SavedTabsPresentationMapper'
import type { CategoryRenameRejection } from '@/contexts/saved-tabs/application/use-cases/RenameCustomProjectCategoryUseCase'
import type { SavedTabsCustomProjectDto as CustomProject } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

import { toRawStorageCustomProject } from './projectManagementDefaults'
import type { ProjectManagementRefs } from './useProjectManagementRefs'

const categoryRenameRejectionKeys = {
  duplicate: 'savedTabs.subCategory.duplicateName',
  tooLong: 'savedTabs.projectCategory.maxLength',
} as const satisfies Record<CategoryRenameRejection, string>

type ProjectCategoryHandlerDeps = {
  refs: ProjectManagementRefs
  setCustomProjects: Dispatch<SetStateAction<CustomProject[]>>
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
}

type CustomProjectUrl = NonNullable<CustomProject['urls']>[number]
type ResolvedCustomProjectUrl = CustomProjectUrl & { readonly id: string }

/**
 * 渡された URL の順番をプロジェクトへ反映する。
 *
 * 検索中は一部の URL だけが渡る。隠れている URL は元の位置に残し、
 * 渡された URL を全件とみなして `urls` へ入れない (#1316)。
 */
const reorderProjectUrls = (
  project: CustomProject,
  urls: readonly ResolvedCustomProjectUrl[],
): CustomProject => {
  const { urls: _currentUrls, ...projectWithoutUrls } = project
  const urlIds = urls.map(({ id }) => id)
  const visibleUrlIds = new Set(urlIds)
  const memberships =
    project.memberships &&
    mergeVisibleOrder(
      project.memberships.map((membership) => ({
        id: membership.urlId,
        membership,
      })),
      urlIds,
    ).map(({ membership }) => membership)
  const coversAllUrls = (memberships ?? []).every(({ urlId }) =>
    visibleUrlIds.has(urlId),
  )
  return {
    ...projectWithoutUrls,
    ...(memberships ? { memberships } : {}),
    ...(coversAllUrls ? { urls: [...urls] } : {}),
    updatedAt: Math.max(Date.now(), project.updatedAt),
  }
}

const renameUrlCategory = (
  item: CustomProjectUrl,
  oldCategoryName: string,
  newCategoryName: string,
): CustomProjectUrl => {
  const nextCategory =
    item.category === oldCategoryName ? newCategoryName : item.category
  const { category: _category, ...itemWithoutCategory } = item
  return {
    ...itemWithoutCategory,
    ...(nextCategory !== undefined ? { category: nextCategory } : {}),
  }
}

const renameProjectCategory = (
  project: CustomProject,
  projectId: string,
  oldCategoryName: string,
  newCategoryName: string,
): CustomProject => {
  if (project.id !== projectId) {
    return project
  }
  const categoryOrder = project.categoryOrder?.map((category) =>
    category === oldCategoryName ? newCategoryName : category,
  )
  const urls = project.urls?.map((item) =>
    renameUrlCategory(item, oldCategoryName, newCategoryName),
  )
  return {
    ...project,
    categories: project.categories.map((category) =>
      category === oldCategoryName ? newCategoryName : category,
    ),
    ...(categoryOrder !== undefined ? { categoryOrder } : {}),
    ...(urls !== undefined ? { urls } : {}),
  }
}

const renameProjectCategoryState = (
  projects: CustomProject[],
  projectId: string,
  oldCategoryName: string,
  newCategoryName: string,
): CustomProject[] =>
  projects.map((project) =>
    renameProjectCategory(project, projectId, oldCategoryName, newCategoryName),
  )

const useProjectCategoryHandlers = ({
  refs,
  setCustomProjects,
  t,
}: ProjectCategoryHandlerDeps) => {
  const handleAddCategory = useCallback(
    async (projectId: string, categoryName: string): Promise<void> => {
      try {
        await refs.addCategoryToCustomProjectUseCaseRef.current({
          categoryName,
          projectId,
        })
        setCustomProjects((prev) =>
          prev.map((p) => {
            if (p.id !== projectId) {
              return p
            }
            if (p.categories.includes(categoryName)) {
              return p
            }

            const updatedCategories = [...p.categories, categoryName]
            const baseCategoryOrder = p.categoryOrder ?? p.categories
            return {
              ...p,
              categories: updatedCategories,
              categoryOrder: baseCategoryOrder.includes(categoryName)
                ? baseCategoryOrder
                : [...baseCategoryOrder, categoryName],
              updatedAt: Math.max(Date.now(), p.updatedAt),
            }
          }),
        )
        toast.success(
          t('savedTabs.projectCategory.added', undefined, {
            name: categoryName,
          }),
        )
      } catch (error) {
        console.error('カテゴリ追加エラー:', error)
        toast.error(t('savedTabs.subCategory.createError'))
      }
    },
    [refs.addCategoryToCustomProjectUseCaseRef, setCustomProjects, t],
  )

  const handleDeleteProjectCategory = useCallback(
    async (projectId: string, categoryName: string): Promise<void> => {
      try {
        await refs.removeCategoryFromCustomProjectUseCaseRef.current({
          categoryName,
          projectId,
        })
        const updatedRaws = await refs.getCustomProjectRawsQueryRef.current()
        setCustomProjects(updatedRaws.map(toRawStorageCustomProject))
        toast.success(
          t('savedTabs.projectCategory.deleted', undefined, {
            name: categoryName,
          }),
        )
      } catch (error) {
        console.error('カテゴリ削除エラー:', error)
        toast.error(t('savedTabs.subCategory.deleteError'))
      }
    },
    [
      refs.removeCategoryFromCustomProjectUseCaseRef,
      refs.getCustomProjectRawsQueryRef,
      setCustomProjects,
      t,
    ],
  )

  const handleSetUrlCategory = useCallback(
    async (
      projectId: string,
      url: string,
      category?: string,
    ): Promise<void> => {
      try {
        await refs.setCustomProjectUrlCategoryUseCaseRef.current({
          ...(category !== undefined ? { category } : {}),
          projectId,
          url,
        })
        const updatedRaws = await refs.getCustomProjectRawsQueryRef.current()
        setCustomProjects(updatedRaws.map(toRawStorageCustomProject))
      } catch (error) {
        console.error('URL分類エラー:', error)
        toast.error(t('savedTabs.tab.moveError'))
        throw error
      }
    },
    [
      refs.setCustomProjectUrlCategoryUseCaseRef,
      refs.getCustomProjectRawsQueryRef,
      setCustomProjects,
      t,
    ],
  )

  const handleUpdateCategoryOrder = useCallback(
    async (projectId: string, newOrder: string[]): Promise<void> => {
      try {
        console.log(`カテゴリ順序を更新: ${projectId}`, newOrder)
        await refs.updateCustomProjectCategoryOrderUseCaseRef.current({
          newOrder,
          projectId,
        })
        setCustomProjects((prev) =>
          prev.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  categoryOrder: newOrder,
                  updatedAt: Math.max(Date.now(), p.updatedAt),
                }
              : p,
          ),
        )
      } catch (error) {
        console.error('カテゴリ順序更新エラー:', error)
        toast.error(t('savedTabs.projectCategory.orderUpdateError'))
        throw error
      }
    },
    [refs.updateCustomProjectCategoryOrderUseCaseRef, setCustomProjects, t],
  )

  const handleReorderUrls = useCallback(
    async (projectId: string, urls: CustomProject['urls']): Promise<void> => {
      try {
        const resolvedUrls = (urls ?? []).flatMap((url) =>
          url.id
            ? [
                {
                  ...url,
                  id: url.id,
                  savedAt: url.savedAt ?? 0,
                },
              ]
            : [],
        )
        await refs.reorderCustomProjectUrlsUseCaseRef.current({
          projectId,
          urls: resolvedUrls,
        })
        setCustomProjects((prev) =>
          prev.map((project) =>
            project.id === projectId
              ? reorderProjectUrls(project, resolvedUrls)
              : project,
          ),
        )
      } catch (error) {
        console.error('URL順序更新エラー:', error)
        toast.error(t('savedTabs.tab.orderUpdateError'))
        throw error
      }
    },
    [refs.reorderCustomProjectUrlsUseCaseRef, setCustomProjects, t],
  )

  const handleReorderProjects = useCallback(
    async (newOrder: string[]): Promise<void> => {
      try {
        console.log('プロジェクト順序を更新:', newOrder)
        await refs.saveCustomProjectOrderUseCaseRef.current({ newOrder })
        setCustomProjects((prev) => mergeVisibleOrder(prev, newOrder))
        toast.success(t('savedTabs.projects.orderUpdated'))
      } catch (error) {
        console.error('プロジェクト順序更新エラー:', error)
        toast.error(t('savedTabs.projects.orderUpdateError'))
      }
    },
    [refs.saveCustomProjectOrderUseCaseRef, setCustomProjects, t],
  )

  const handleRenameCategory = useCallback(
    async (
      projectId: string,
      oldCategoryName: string,
      newCategoryName: string,
    ): Promise<string | undefined> => {
      try {
        const rejection =
          await refs.renameCustomProjectCategoryUseCaseRef.current({
            newCategoryName,
            oldCategoryName,
            projectId,
          })
        if (rejection) {
          // 入力欄の外を押すとダイアログも閉じるため、閉じた後も理由を残す。
          const reason = t(categoryRenameRejectionKeys[rejection])
          toast.error(reason)
          return reason
        }
        setCustomProjects((projects) =>
          renameProjectCategoryState(
            projects,
            projectId,
            oldCategoryName,
            newCategoryName,
          ),
        )
        toast.success(t('savedTabs.projectCategory.renamed'))
      } catch (error) {
        console.error('カテゴリ名の変更エラー:', error)
        toast.error(t('savedTabs.subCategory.renameError'))
      }
      return undefined
    },
    [refs.renameCustomProjectCategoryUseCaseRef, setCustomProjects, t],
  )

  return {
    handleAddCategory,
    handleDeleteProjectCategory,
    handleRenameCategory,
    handleReorderProjects,
    handleReorderUrls,
    handleSetUrlCategory,
    handleUpdateCategoryOrder,
  }
}

export { useProjectCategoryHandlers }
