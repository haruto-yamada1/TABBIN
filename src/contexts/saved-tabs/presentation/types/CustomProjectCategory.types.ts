// Filepath: contexts/saved-tabs/presentation/types/CustomProjectCategory.types.ts
import type {
  SavedTabsCustomProjectDto as CustomProject,
  SavedTabsUserSettingsDto as UserSettingsDto,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

/** 名前を変更する。使えない名前なら保存せず、入力欄に表示する理由を返す。 */
export type RenameCategoryHandler = (
  projectId: string,
  oldCategoryName: string,
  newCategoryName: string,
) => Promise<string | undefined>

export type CustomProjectCategoryProps = {
  projectId: string
  category: string
  urls: CustomProject['urls']
  handleOpenUrl: (url: string) => void
  handleDeleteUrl: (projectId: string, url: string) => void
  handleDeleteUrlsFromProject?: (projectId: string, urls: string[]) => void
  handleDeleteCategory?: (projectId: string, category: string) => void
  handleSetUrlCategory: (
    projectId: string,
    url: string,
    category?: string,
  ) => void | Promise<void>
  handleAddCategory: (projectId: string, category: string) => void
  settings: UserSettingsDto
  handleOpenAllUrls?: (urls: { url: string; title: string }[]) => void
  dragData?: { type: string }
  isHighlighted?: boolean
  isDraggingCategory?: boolean
  draggedCategoryName?: string | null
  isCategoryReorder?: boolean
  handleRenameCategory?: RenameCategoryHandler
}
