import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ChevronRight, X } from 'lucide-react'
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { signalUrlDrag } from '@/contexts/saved-tabs/application/use-cases/RunSavedTabsActionUseCase'
import { useSavedTabsUseCases } from '@/contexts/saved-tabs/presentation/controllers/SavedTabsUseCasesContext'
import { useUrlReorderAvailable } from '@/contexts/saved-tabs/presentation/controllers/UrlReorderAvailabilityContext'
import { useOpenSavedTab } from '@/contexts/saved-tabs/presentation/controllers/useOpenSavedTab'
import { getProjectUrlSortableId } from '@/contexts/saved-tabs/presentation/lib/custom-project-dnd'
import type {
  SavedTabsCustomProjectDto as CustomProject,
  SavedTabsUserSettingsDto as UserSettingsDto,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { toSafeSavedUrlHref } from '@/lib/url-filter'

import {
  getCategoryDisplayName,
  getCategoryLevel,
} from './projectUrlItemHelpers'
import { useSavedTabSelectionItem } from './selection/SavedTabsSelectionProvider'
import { DeleteUrlConfirmDialog } from './shared/DeleteUrlConfirmDialog'
import { isManagedLinkActivation } from './shared/linkActivation'
import { SavedTabDragHandleIcon } from './shared/SavedTabDragHandleIcon'
import { SavedUrlFavoriteButton } from './shared/SavedUrlFavoriteButton'

const MAX_URL_PREVIEW_LENGTH = 30

const resolveUrlRowIndentClass = (
  isInUncategorizedArea: boolean,
  isInSubcategory: boolean,
): string => {
  if (isInUncategorizedArea && !isInSubcategory) {
    return ''
  }
  if (isInSubcategory) {
    return 'pl-2'
  }
  return 'pl-1'
}

// グローバルのドロップ状態を追跡（ウィンドウ内でのドロップか外部へのドロップかを判定するため）
let isGlobalInternalDrop = false
if (typeof window !== 'undefined') {
  window.addEventListener('drop', () => {
    isGlobalInternalDrop = true
  })
}

type ProjectUrlItemProps = {
  item: NonNullable<CustomProject['urls']>[0]
  projectId: string
  handleOpenUrl: (url: string) => void
  handleDeleteUrl: (projectId: string, url: string) => void
  handleSetCategory?: (
    projectId: string,
    url: string,
    category?: string,
  ) => void | Promise<void>
  availableCategories?: string[]
  // 追加: 未分類エリア内にあるかどうかのフラグ
  isInUncategorizedArea?: boolean
  // 追加: 親要素のタイプ情報
  parentType?: string
  settings: UserSettingsDto
}

const ProjectUrlContent = ({ item }: Pick<ProjectUrlItemProps, 'item'>) => (
  <>
    {/* サブカテゴリ付きのURLの場合はChevronRightを表示 */}
    {item.category?.includes('/') && (
      <ChevronRight size={14} className='mr-1 inline-block text-primary' />
    )}
    <span className='min-w-0 flex-1 truncate' data-testid='project-url-title'>
      {item.title || item.url}
    </span>
    {/* カテゴリ階層の視覚的な表示をシンプル化 */}
    {item.category?.includes('/') && (
      <Badge
        variant='outline'
        className='ml-1 max-w-[40%] min-w-0 px-1.5 text-xs sm:ml-2 sm:max-w-32'
      >
        <span className='min-w-0 truncate'>
          {getCategoryDisplayName(item.category)}
        </span>
      </Badge>
    )}
  </>
)

type ProjectUrlActivationProps = Pick<ProjectUrlItemProps, 'item'> & {
  isPractice: boolean
  isSelectionMode: boolean
  onClick: (event: React.MouseEvent<HTMLElement>) => void
  onDragStart: (event: React.DragEvent<HTMLElement>) => void
  onDragEnd: (event: React.DragEvent<HTMLElement>) => void
}

type ProjectUrlClickOptions = {
  handleOpenUrl: ProjectUrlItemProps['handleOpenUrl']
  isPractice: boolean
  itemUrl: string
  selection: ReturnType<typeof useSavedTabSelectionItem>
}

const useProjectUrlClick = ({
  handleOpenUrl,
  isPractice,
  itemUrl,
  selection,
}: ProjectUrlClickOptions) =>
  useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      if (selection.handleSelectionClick(event)) {
        return
      }
      if (!isPractice && !isManagedLinkActivation(event)) {
        return
      }

      event.preventDefault()
      handleOpenUrl(itemUrl)
    },
    [selection, isPractice, handleOpenUrl, itemUrl],
  )

type ProjectUrlHandleProps = {
  attributes: ReturnType<typeof useSortable>['attributes']
  listeners: ReturnType<typeof useSortable>['listeners']
  setActivatorNodeRef: ReturnType<typeof useSortable>['setActivatorNodeRef']
  isOpen: boolean
  openStateDescriptionId: string
  selection: ReturnType<typeof useSavedTabSelectionItem>
  title: string
}

const ProjectUrlHandle = ({
  attributes,
  listeners,
  setActivatorNodeRef,
  isOpen,
  openStateDescriptionId,
  selection,
  title,
}: ProjectUrlHandleProps) => {
  const { t } = useI18n()
  if (selection.checkbox) {
    return (
      <div className='z-10 flex w-8 shrink-0 items-center justify-center sm:w-10'>
        {selection.checkbox}
      </div>
    )
  }
  return (
    <div
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-description={isOpen ? t('savedTabs.url.openNow') : undefined}
      aria-describedby={
        isOpen
          ? `${attributes['aria-describedby']} ${openStateDescriptionId}`.trim()
          : attributes['aria-describedby']
      }
      aria-label={t('savedTabs.url.dragHandleAria', undefined, {
        name: title,
      })}
      className='flex w-8 shrink-0 cursor-grab items-center justify-center active:cursor-grabbing sm:w-10'
      data-testid='project-url-drag-handle'
    >
      <SavedTabDragHandleIcon
        isOpen={isOpen}
        descriptionId={openStateDescriptionId}
      />
    </div>
  )
}

const ProjectUrlActivation = ({
  item,
  isPractice,
  isSelectionMode,
  onClick,
  onDragStart,
  onDragEnd,
}: ProjectUrlActivationProps) => {
  const safeHref = toSafeSavedUrlHref(item.url)
  if (!safeHref) {
    return (
      <span className='flex min-w-0 flex-1 items-center gap-1 overflow-hidden px-1 text-left text-foreground sm:px-2'>
        <ProjectUrlContent item={item} />
      </span>
    )
  }
  if (isPractice) {
    return (
      <Button
        type='button'
        variant='ghost'
        size='sm'
        onClick={onClick}
        className='flex min-w-0 flex-1 items-center gap-1 overflow-hidden px-1 text-left text-foreground hover:text-foreground hover:underline sm:px-2'
      >
        <ProjectUrlContent item={item} />
      </Button>
    )
  }
  return (
    <Button
      asChild
      variant='ghost'
      size='sm'
      draggable={!isSelectionMode}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className='flex min-w-0 flex-1 items-center gap-1 overflow-hidden px-1 text-left text-foreground hover:text-foreground hover:underline sm:px-2'
    >
      <a
        href={safeHref}
        target='_blank'
        rel='noopener noreferrer'
        onClick={onClick}
      >
        <ProjectUrlContent item={item} />
      </a>
    </Button>
  )
}

// eslint-disable-next-line eslint/complexity
const ProjectUrlItemComponent = ({
  item,
  projectId,
  handleOpenUrl,
  handleDeleteUrl,
  isInUncategorizedArea = false,
  parentType,
  settings,
}: ProjectUrlItemProps) => {
  const { t } = useI18n()
  // 実際のURLを保存（元のURL）
  const originalUrl = item.url
  const isOpen = useOpenSavedTab(originalUrl)
  const openStateDescriptionId = useId()

  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false)
  const isDraggingRef = useRef(false)
  const dragSnapshotRef = useRef<{
    readonly dragId: string
    readonly groupId: string
    readonly url: string
    readonly urlRecordId?: string
  } | null>(null)
  const windowBlurredDuringDragRef = useRef(false)
  // 外部ウィンドウへの D&D 通知に使う `MessagingPort` (issue #531)。
  // `SavedTabsPage` 配下では `SavedTabsUseCasesProvider` が
  // `useCases.deps.messagingPort` を提供するため、`useSavedTabsUseCases()`
  // から取り出してそのまま使う。Provider 外 (Storybook / 一部テスト) では
  // `null` になるので、その場合は通知を no-op とする。
  const savedTabsUseCases = useSavedTabsUseCases()
  const messagingPort = savedTabsUseCases?.deps.messagingPort
  const isPractice = savedTabsUseCases?.interactionMode === 'practice'
  const selection = useSavedTabSelectionItem({
    groupId: projectId,
    url: originalUrl,
    title: item.title || originalUrl,
  })
  const canReorderUrls = useUrlReorderAvailable() && !selection.isSelectionMode

  // ドラッグアンドドロップの設定を強化
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    disabled: !canReorderUrls,
    data: {
      isFavorite: item.isFavorite ?? false,
      type: 'url',
      name: item.title || originalUrl,
      url: originalUrl,
      projectId,
      title: item.title || originalUrl.substring(0, MAX_URL_PREVIEW_LENGTH), // タイトルがない場合はURLの一部を使用
      isUncategorized: !item.category,
      category: item.category,
      notes: item.notes, // メタデータを保存
      isCategory: false, // URLであることを明示
      // カテゴリ操作に関する情報を追加
      canMoveToUncategorized: true,
      originalCategory: item.category,
      hasCategory: Boolean(item.category), // カテゴリ有無の明示的なフラグ
      // 親コンテナ情報を追加
      parent: parentType
        ? { type: parentType, id: `${parentType}-${projectId}` }
        : undefined,
      isInUncategorizedArea, // 未分類エリア内にあるかの情報を追加
    },
    id: getProjectUrlSortableId(projectId, originalUrl),
  })

  const style = useMemo(
    () => ({
      transform: CSS.Transform.toString(transform),
      transition,
    }),
    [transform, transition],
  )

  const handleExternalDrop = useCallback(() => {
    const drag = dragSnapshotRef.current
    if (!messagingPort || !drag) {
      return
    }
    void signalUrlDrag(messagingPort, 'drop', drag)
  }, [messagingPort])

  const handleWindowBlur = useCallback(() => {
    if (isDraggingRef.current) {
      windowBlurredDuringDragRef.current = true
    }
  }, [])

  const handleDragStart = useCallback(
    (e: React.DragEvent<HTMLElement>) => {
      isDraggingRef.current = true
      windowBlurredDuringDragRef.current = false
      isGlobalInternalDrop = false

      e.dataTransfer.setData('text/plain', originalUrl)
      e.dataTransfer.setData('text/uri-list', originalUrl)
      window.addEventListener('blur', handleWindowBlur)

      if (messagingPort) {
        const drag = {
          dragId: crypto.randomUUID(),
          groupId: projectId,
          url: originalUrl,
          ...(item.id !== undefined ? { urlRecordId: item.id } : {}),
        }
        dragSnapshotRef.current = drag
        void signalUrlDrag(messagingPort, 'start', drag)
      }
    },
    [originalUrl, item.id, messagingPort, projectId, handleWindowBlur],
  )

  const handleDragEnd = useCallback(
    (e: React.DragEvent<HTMLElement>) => {
      window.removeEventListener('blur', handleWindowBlur)
      const shouldHandleAsExternalDrop =
        !isGlobalInternalDrop &&
        isDraggingRef.current &&
        (e.dataTransfer.dropEffect === 'copy' ||
          (windowBlurredDuringDragRef.current &&
            e.dataTransfer.dropEffect === 'link'))

      if (shouldHandleAsExternalDrop) {
        handleExternalDrop()
      }

      isDraggingRef.current = false
      dragSnapshotRef.current = null
      windowBlurredDuringDragRef.current = false
    },
    [handleWindowBlur, handleExternalDrop],
  )

  useEffect(
    () => () => {
      window.removeEventListener('blur', handleWindowBlur)
      isDraggingRef.current = false
      dragSnapshotRef.current = null
      windowBlurredDuringDragRef.current = false
    },
    [handleWindowBlur],
  )

  // カテゴリの階層情報
  const categoryLevel = getCategoryLevel(item.category)
  const isInSubcategory = categoryLevel > 0

  const handleUrlClick = useProjectUrlClick({
    handleOpenUrl,
    isPractice,
    itemUrl: item.url,
    selection,
  })

  const handleDeleteButtonClick = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (settings.confirmDeleteEach) {
        setIsDeleteConfirmOpen(true)
      } else {
        handleDeleteUrl(projectId, item.url)
      }
    },
    [settings.confirmDeleteEach, handleDeleteUrl, projectId, item.url],
  )

  const handleConfirmDelete = useCallback(() => {
    handleDeleteUrl(projectId, item.url)
  }, [handleDeleteUrl, projectId, item.url])

  const liIndentClass = resolveUrlRowIndentClass(
    isInUncategorizedArea,
    isInSubcategory,
  )

  return (
    <>
      <li
        ref={setNodeRef}
        style={style}
        className={`group relative flex min-w-0 items-center overflow-hidden border-b border-border pb-1 last:border-b-0 ${isDragging ? 'bg-secondary/50 opacity-50' : ''} ${selection.isSelected ? 'bg-accent' : ''} ${liIndentClass} `}
        data-testid='project-url-item'
        data-url={originalUrl}
        data-project-id={projectId}
        data-category={item.category}
        data-has-category={Boolean(item.category)}
        data-category-level={categoryLevel}
        data-parent-type={parentType ?? ''}
        data-in-uncategorized={isInUncategorizedArea ? 'true' : 'false'}
      >
        <ProjectUrlHandle
          attributes={attributes}
          listeners={listeners}
          setActivatorNodeRef={setActivatorNodeRef}
          isOpen={isOpen}
          openStateDescriptionId={openStateDescriptionId}
          selection={selection}
          title={item.title || originalUrl}
        />
        <SavedUrlFavoriteButton
          url={originalUrl}
          title={item.title}
          isFavorite={item.isFavorite ?? false}
          disabled={selection.isSelectionMode}
          className='ml-1 w-8 sm:ml-2 sm:w-10'
        />
        {/* タイトル＋バッジ部 */}
        <div className='flex min-w-0 flex-1 items-center'>
          <ProjectUrlActivation
            item={item}
            isPractice={isPractice}
            isSelectionMode={selection.isSelectionMode}
            onClick={handleUrlClick}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          />
        </div>
        {/* ボタン群 */}
        <div
          className={`flex shrink-0 items-center gap-1 transition-opacity duration-200 ${
            selection.isSelectionMode
              ? 'invisible opacity-0'
              : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
          }`}
          data-testid='project-url-action-bar'
        >
          <Button
            variant='ghost'
            size='sm'
            onClick={handleDeleteButtonClick}
            disabled={selection.isSelectionMode}
            className='size-8 cursor-pointer p-0'
            title={t('savedTabs.url.deleteAria')}
            aria-label={t('savedTabs.url.deleteAriaWithName', undefined, {
              name: item.title.trim() || originalUrl,
            })}
          >
            <X size={14} />
          </Button>
        </div>
      </li>

      <DeleteUrlConfirmDialog
        isOpen={isDeleteConfirmOpen}
        onOpenChange={setIsDeleteConfirmOpen}
        onConfirm={handleConfirmDelete}
      />
    </>
  )
}

const ProjectUrlItem = memo(ProjectUrlItemComponent)
ProjectUrlItem.displayName = 'ProjectUrlItem'

export type { ProjectUrlItemProps }
export { ProjectUrlItem }
